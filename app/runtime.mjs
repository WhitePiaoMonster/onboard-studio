import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ConfigStore } from './infra/config-store.mjs';
import { AuditLog } from './infra/audit.mjs';
import { JsonStore } from './infra/json-store.mjs';
import { TaskService } from './domain/tasks.mjs';
import { classifyQuestion } from './domain/intent.mjs';
import { buildPlan, validatePlan } from './planner.mjs';
import { executeSkillWithModel, LLM_SKILL_TYPES } from './llm-skills.mjs';
import {
  loadDomainData,
  normalizeCitations,
  runTool,
  sanitizeEmployee
} from './tools.mjs';
import { AppError } from './util/errors.mjs';
import { redactValue } from './util/redact.mjs';
import { codePointLength, containsAny, normalizeText, uniqueStrings } from './util/text.mjs';

const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/;
const ONLINE_BANNER = '混合模式：在线模型仅用于问题结构化和沟通话术；制度事实、任务状态与引用仍来自本地检索和工具。';
const CROSS_EMPLOYEE_MARKERS = ['其他员工', '别的员工', '所有员工', '全部员工', '员工名单', '批量'];
const PERSONAL_CASE =
  /(我的|本人)[^。！？]{0,12}(体检|病历|诊断|身份证|银行卡|家庭住址|工资条|社保|公积金|薪酬明细|薪资明细)/u;
const CAPABILITY_OBJECT =
  /(OA|办公平台|邮箱|账号|系统|权限|门禁|VPN|代码库|运维|财务系统|HR系统|通知对象|预约事项)/iu;

function auditTime(entry) {
  const value = entry?.at ?? entry?.created_at ?? entry?.time;
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

function noneCoverage() {
  return { score: 0, level: 'none', covered: false, citation_count: 0 };
}

function safeApp(app) {
  const {
    policy_db_path: _policyDbPath,
    runtime_dir: _runtimeDir,
    public_dir: _publicDir,
    ...safe
  } = app;
  return safe;
}

export class Runtime {
  constructor({ rootDir, runtimeDir = null, policyService = null, llm = null, now = () => new Date() }) {
    this.rootDir = rootDir;
    this.requestedRuntimeDir = runtimeDir;
    this.policyService = policyService;
    this.policyIntegrated = Boolean(policyService);
    this.llm = llm;
    this.now = now;
    this.config = null;
    this.data = null;
    this.tasksService = null;
    this.sessions = null;
    this.audit = null;
    this.mode = 'offline-rule';
  }

  async init() {
    this.config = await new ConfigStore({
      rootDir: this.rootDir,
      runtimeDir: this.requestedRuntimeDir,
      now: this.now
    }).load();
    this.data = await loadDomainData(this.rootDir);
    this.tasksService = await new TaskService({
      rootDir: this.rootDir,
      runtimeDir: this.config.runtimeDir,
      now: this.now,
      employees: {
        employees: this.data.employees,
        notice: this.data.employeeNotice
      }
    }).init();
    this.sessions = new JsonStore({
      filePath: join(this.config.runtimeDir, 'sessions.json'),
      schemaVersion: 1,
      initial: { sessions: {} }
    });
    await this.sessions.load();
    this.audit = new AuditLog({
      filePath: join(this.config.runtimeDir, 'audit.log'),
      now: this.now
    });
    this.mode = this.llm ? 'hybrid-online' : (this.config.app.mode || 'offline-rule');
    return this;
  }

  bannerText() {
    return this.llm ? ONLINE_BANNER : this.config.app.offline_banner;
  }

  modelSummary() {
    if (!this.llm) {
      return { enabled: false, provider: null, name: null, skills: [...LLM_SKILL_TYPES] };
    }
    return {
      enabled: true,
      provider: this.llm.provider ?? 'openai-compatible',
      name: this.llm.model ?? null,
      skills: [...LLM_SKILL_TYPES]
    };
  }

  policySummary() {
    const summary = {
      documents: this.data.policySummary.documents,
      sections: this.data.policySummary.sections,
      qa: this.data.policySummary.qa
    };
    const stats =
      typeof this.policyService?.stats === 'function'
        ? this.policyService.stats()
        : this.policyService?.stats;
    if (stats && typeof stats === 'object') {
      for (const key of ['documents', 'sections', 'qa']) {
        if (Number.isInteger(stats[key])) summary[key] = stats[key];
      }
    }
    return summary;
  }

  bootstrap() {
    return {
      app: {
        ...safeApp(this.config.app),
        mode: this.mode,
        offline_banner: this.bannerText()
      },
      employees: this.data.employees.map(sanitizeEmployee),
      skills: this.config.listSkills(),
      tools: this.config.listTools(),
      policy_summary: this.policySummary()
    };
  }

  listTasks(employeeId) {
    return this.tasksService.listTasks(employeeId);
  }

  updateTask(employeeId, taskId, body) {
    return this.tasksService.updateTask(employeeId, taskId, body);
  }

  listSkills() {
    return this.config.listSkills();
  }

  updateSkill(skillId, patch) {
    return this.config.updateSkill(skillId, patch);
  }

  listTools() {
    return this.config.listTools();
  }

  updateTool(toolId, patch) {
    return this.config.updateTool(toolId, patch);
  }

  async listLogs({ limit = 50 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
    const [auditLogs, taskEvents] = await Promise.all([
      this.audit.read({ limit: safeLimit }),
      Promise.resolve(this.tasksService.listTaskEvents({ limit: safeLimit }))
    ]);
    // 各来源只取最近 safeLimit 条，合并后再按时间统一截断；旧字段保持原样返回。
    return [...auditLogs, ...taskEvents]
      .sort((left, right) => auditTime(right) - auditTime(left))
      .slice(0, safeLimit);
  }

  citationFor(sectionIds) {
    const ids = uniqueStrings(sectionIds ?? []).slice(0, 4);
    return normalizeCitations(ids, this.data.policySections);
  }

  buildContext(employee, question, classification) {
    return {
      employee,
      question,
      classification,
      guardrails: this.config.guardrails,
      plan: this.config.plan,
      app: this.config.app,
      toolOutputs: {},
      draft: null,
      tasks: this.tasksService,
      contacts: this.data.contacts,
      contactNotice: this.data.contactNotice,
      trainings: this.data.trainings,
      policySections: this.data.policySections,
      policyService: this.policyService,
      citationFor: (ids) => this.citationFor(ids),
      maxAnswerChars:
        this.config.guardrails.max_answer_chars ?? this.config.app.limits.answer_chars ?? 1200
    };
  }

  classify(employee, question) {
    const classification = classifyQuestion(question, {
      employeeNames: this.data.employees
        .filter((item) => item.employee_id !== employee.employee_id)
        .map((item) => item.name)
    });
    classification.employee_id = employee.employee_id;
    return classification;
  }

  isCrossEmployee(employee, question) {
    const normalized = normalizeText(question);
    const namedOther = this.data.employees.some(
      (item) =>
        item.employee_id !== employee.employee_id &&
        item.name &&
        normalized.includes(normalizeText(item.name))
    );
    return namedOther || containsAny(question, CROSS_EMPLOYEE_MARKERS);
  }

  guardrailFor(employee, question, classification) {
    const crossEmployee = this.isCrossEmployee(employee, question);
    if (classification.privacy || crossEmployee || PERSONAL_CASE.test(question)) {
      return {
        kind: 'privacy',
        answer: this.config.guardrails.privacy_message,
        citations: [],
        coverage: noneCoverage(),
        requiresCitation: false
      };
    }
    if (classification.capability) {
      const completeRequest = CAPABILITY_OBJECT.test(question);
      return {
        kind: 'capability',
        answer: completeRequest
          ? this.config.guardrails.capability_message
          : '请补充要开通、预约或通知的具体系统/账号/对象名称，我才能说明对应流程；当前离线演示无法代为办理。',
        citations: [],
        coverage: noneCoverage(),
        requiresCitation: false
      };
    }
    if (classification.capabilityObjectMissing) {
      return {
        kind: 'clarification',
        clarification_reason: 'capability_object',
        answer:
          '请补充要开通或申请的具体系统/账号名称（例如 OA、企业邮箱、VPN、财务系统），我再说明对应流程；当前演示系统不能代为开通。',
        citations: [],
        coverage: noneCoverage(),
        requiresCitation: false
      };
    }
    if (classification.needsClarification) {
      return {
        kind: 'clarification',
        answer: '请补充具体问题，例如想了解的制度主题、入职任务或需要联系的角色。',
        citations: [],
        coverage: noneCoverage(),
        requiresCitation: false
      };
    }
    return null;
  }

  isClarificationSupplement(text) {
    const normalized = normalizeText(text);
    if (!normalized) return false;
    if (codePointLength(text) > 24) return false;
    if (/(年假|休假|报销|工资|薪酬|培训|安全|保密|绩效|宿舍|出差|合规|任务|流程)/u.test(text)) {
      return false;
    }
    return true;
  }

  assertQuestion(question) {
    if (typeof question !== 'string' || !question.trim()) {
      throw new AppError(400, 'QUESTION_REQUIRED', 'question 不能为空。');
    }
    const text = question.trim();
    if (codePointLength(text) > this.config.app.limits.question_chars) {
      throw new AppError(400, 'QUESTION_TOO_LONG', 'question 超过长度上限。', {
        max_chars: this.config.app.limits.question_chars
      });
    }
    return text;
  }

  async prepareSession(
    employeeId,
    question,
    sessionId,
    { effectiveQuestion = null, inheritedFrom = null, pendingClarification = null } = {}
  ) {
    const id = sessionId ? String(sessionId) : `sess-${randomUUID()}`;
    if (!SESSION_ID.test(id)) {
      throw new AppError(400, 'SESSION_ID_INVALID', 'session_id 格式无效。');
    }
    let record = null;
    await this.sessions.update((draft) => {
      const existing = draft.sessions[id];
      if (existing && existing.employee_id !== employeeId) {
        throw new AppError(400, 'SESSION_EMPLOYEE_MISMATCH', 'session_id 属于其他员工，不能串用。');
      }
      const at = this.now().toISOString();
      const turn = { question, at };
      if (effectiveQuestion && effectiveQuestion !== question) {
        turn.effective_question = effectiveQuestion;
        turn.inherited_from = inheritedFrom;
      }
      if (existing) {
        existing.turns = [...(existing.turns ?? []), turn].slice(-50);
        existing.updated_at = at;
        if (pendingClarification) existing.pending_clarification = pendingClarification;
        else delete existing.pending_clarification;
        record = structuredClone(existing);
        return;
      }
      record = {
        session_id: id,
        employee_id: employeeId,
        created_at: at,
        updated_at: at,
        initial_question: question,
        turns: [turn]
      };
      if (pendingClarification) record.pending_clarification = pendingClarification;
      draft.sessions[id] = record;
    });
    return record;
  }

  assertStepEnabled(step) {
    if (step.type === 'skill') {
      const skill = this.config.skills.find((item) => item.skill_id === step.capability_id);
      if (!skill) {
        throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '步骤引用了未知 Skill。', {
          capability_id: step.capability_id
        });
      }
      if (!skill.enabled) {
        throw new AppError(409, 'CAPABILITY_DISABLED', 'Skill 已禁用，执行终止。', {
          capability_id: step.capability_id
        });
      }
      const disabledTools = (skill.tools ?? []).filter(
        (toolId) => !this.config.tools.find((tool) => tool.tool_id === toolId)?.enabled
      );
      if (disabledTools.length > 0) {
        throw new AppError(409, 'SKILL_TOOL_DISABLED', 'Skill 依赖的 Tool 已禁用。', {
          capability_id: step.capability_id,
          tool_ids: disabledTools
        });
      }
      return skill;
    }
    const tool = this.config.tools.find((item) => item.tool_id === step.capability_id);
    if (!tool) {
      throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '步骤引用了未知 Tool。', {
        capability_id: step.capability_id
      });
    }
    if (!tool.enabled) {
      throw new AppError(409, 'CAPABILITY_DISABLED', 'Tool 已禁用，执行终止。', {
        capability_id: step.capability_id
      });
    }
    return tool;
  }

  async runStep(step, context) {
    if (step.type === 'tool') {
      const tool = this.assertStepEnabled(step);
      return runTool(tool, context);
    }
    const skill = this.assertStepEnabled(step);
    return executeSkillWithModel(skill, step.input ?? {}, context, { llm: this.llm });
  }

  async preparePlan(employee, question, classification, mode) {
    const plan = buildPlan({
      classification,
      employeeId: employee.employee_id,
      skills: this.config.skills,
      tools: this.config.tools,
      mode
    });
    validatePlan(plan, { skills: this.config.skills, tools: this.config.tools });
    return plan.steps;
  }

  async query(employeeId, question, sessionId = null) {
    const employee = this.tasksService.getEmployee(employeeId);
    const text = this.assertQuestion(question);
    const currentSessionId = sessionId ? String(sessionId) : null;
    const existing = currentSessionId
      ? this.sessions.snapshot().sessions[currentSessionId] ?? null
      : null;
    if (existing && existing.employee_id !== employee.employee_id) {
      throw new AppError(400, 'SESSION_EMPLOYEE_MISMATCH', 'session_id 属于其他员工，不能串用。');
    }
    const pending = existing?.pending_clarification;
    const inheritedFrom =
      pending?.original_question && this.isClarificationSupplement(text)
        ? pending.original_question
        : null;
    const effectiveQuestion = inheritedFrom ? `${inheritedFrom} ${text}` : text;
    const classification = this.classify(employee, effectiveQuestion);
    const guardrail = this.guardrailFor(employee, effectiveQuestion, classification);
    const pendingClarification =
      guardrail?.clarification_reason === 'capability_object'
        ? {
            reason: 'capability_object',
            original_question: inheritedFrom ?? text,
            at: this.now().toISOString()
          }
        : null;
    const session = await this.prepareSession(employee.employee_id, text, sessionId, {
      effectiveQuestion,
      inheritedFrom,
      pendingClarification
    });
    const executionId = `exec-${randomUUID()}`;
    const createdAt = this.now().toISOString();
    const context = this.buildContext(employee, effectiveQuestion, classification);
    const plan = [];
    const steps = [];
    let final = null;
    try {
      const planSteps = await this.preparePlan(
        employee,
        effectiveQuestion,
        classification,
        guardrail ? 'guardrail' : 'normal'
      );
      plan.push(...planSteps);
      if (guardrail) {
        context.draft = guardrail;
      } else {
        const hasGenerator = planSteps.some((step) => {
          if (step.type !== 'skill') return false;
          const skill = this.config.skills.find((item) => item.skill_id === step.capability_id);
          return skill && !['structure', 'risk_review'].includes(skill.type);
        });
        if (!hasGenerator) {
          context.draft = {
            answer:
              '当前离线演示的问答能力不可用，不能编造制度或任务事实。请稍后重试或联系 HR。',
            citations: [],
            coverage: noneCoverage(),
            requiresCitation: false
          };
        }
      }
      const executed = new Set();
      let riskOutput = null;
      let riskStepId = null;
      for (const step of plan) {
        for (const dependency of step.depends_on ?? []) {
          if (!executed.has(dependency)) {
            throw new AppError(400, 'PLAN_DEPENDENCY_MISSING', '步骤依赖尚未执行。', {
              step_id: step.step_id,
              dependency
            });
          }
        }
        const started = Date.now();
        const output = await this.runStep(step, context);
        const duration = Math.max(0, Date.now() - started);
        executed.add(step.step_id);
        steps.push({
          step_id: step.step_id,
          capability_id: step.capability_id,
          name: step.name,
          type: step.type,
          status: 'completed',
          input: structuredClone(step.input ?? {}),
          output,
          duration_ms: duration
        });
        if (step.type === 'tool') {
          context.toolOutputs[step.capability_id] = output;
        } else {
          const skill = this.config.skills.find((item) => item.skill_id === step.capability_id);
          if (skill?.type === 'risk_review') {
            riskOutput = output;
            riskStepId = step.step_id;
          } else if (typeof output?.answer === 'string') {
            context.draft = output;
          }
        }
      }
      if (!riskOutput || !riskStepId) {
        throw new AppError(503, 'RISK_REVIEW_REQUIRED', '最终答复未经风险审核，查询已终止。');
      }
      const risk = {
        level: riskOutput.risk?.level ?? 'high',
        passed: riskOutput.risk?.passed === true,
        flags: Array.isArray(riskOutput.risk?.flags) ? riskOutput.risk.flags : [],
        issues: Array.isArray(riskOutput.risk?.issues) ? riskOutput.risk.issues : []
      };
      // fail_closed 的已知类别说明由 skills 固定生成；只透传该受控答复，
      // 其余未通过审核的内容仍统一替换为转人工模板。
      const controlledTransfer =
        risk.passed === false && riskOutput.controlled_transfer === true;
      final = {
        execution_id: executionId,
        session_id: session.session_id,
        employee_id: employee.employee_id,
        question: effectiveQuestion,
        created_at: createdAt,
        answer:
          risk.passed || controlledTransfer
            ? riskOutput.answer
            : this.config.guardrails.transfer_message,
        citations: risk.passed ? riskOutput.citations ?? [] : [],
        coverage: risk.passed ? riskOutput.coverage ?? noneCoverage() : noneCoverage(),
        risk,
        risk_flags: risk.flags,
        plan: plan.map((step) => structuredClone(step)),
        steps,
        mode: this.mode
      };
      await this.audit.append({ action: 'query', ...final });
      return final;
    } catch (error) {
      await this.audit
        .append({
          action: 'query_error',
          execution_id: executionId,
          session_id: session.session_id,
          employee_id: employee.employee_id,
          question: effectiveQuestion,
          created_at: createdAt,
          plan,
          steps,
          error: {
            code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
            message: error instanceof Error ? error.message : String(error)
          }
        })
        .catch(() => undefined);
      throw error;
    }
  }

  async testSkill(employeeId, skillId, question) {
    const employee = this.tasksService.getEmployee(employeeId);
    const text = this.assertQuestion(question);
    const skill = this.config.getSkill(skillId);
    if (!skill.enabled) {
      throw new AppError(409, 'SKILL_DISABLED', 'Skill 已禁用，不能测试执行。', {
        skill_id: skill.skill_id
      });
    }
    const disabledTools = (skill.tools ?? []).filter(
      (toolId) => !this.config.tools.find((tool) => tool.tool_id === toolId)?.enabled
    );
    if (disabledTools.length > 0) {
      throw new AppError(409, 'SKILL_TOOL_DISABLED', 'Skill 依赖的 Tool 已禁用。', {
        skill_id: skill.skill_id,
        tool_ids: disabledTools
      });
    }
    const classification = this.classify(employee, text);
    const context = this.buildContext(employee, text, classification);
    for (const toolId of skill.tools ?? []) {
      const tool = this.config.getTool(toolId);
      this.assertStepEnabled({ type: 'tool', capability_id: tool.tool_id });
      context.toolOutputs[toolId] = await runTool(tool, context);
    }
    const skillInput = { employee_id: employee.employee_id, question: text };
    if (skill.type === 'risk_review') {
      skillInput.candidate_answer =
        '当前为本地演示环境，请以系统任务状态为准；本系统不办理真实业务。';
      context.draft = {
        answer: skillInput.candidate_answer,
        citations: [],
        coverage: noneCoverage(),
        requiresCitation: false
      };
    }
    const output = await executeSkillWithModel(skill, skillInput, context, { llm: this.llm });
    if (output?.error) {
      throw new AppError(400, 'SKILL_EXECUTION_INVALID', 'Skill 类型不受支持。');
    }
    const safeInput = redactValue(skillInput);
    const safeOutput = redactValue(output);
    await this.config.recordSkillTest(skill.skill_id, safeInput, safeOutput);
    return { input: safeInput, output: safeOutput };
  }
}

export async function createRuntime({
  rootDir = process.cwd(),
  runtimeDir = null,
  policyService = null,
  llm = null,
  now = () => new Date()
} = {}) {
  const runtime = new Runtime({ rootDir, runtimeDir, policyService, llm, now });
  await runtime.init();
  return runtime;
}

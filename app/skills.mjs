import { redactString } from './util/redact.mjs';
import { codePointLength, takeCodePoints, uniqueStrings } from './util/text.mjs';

const PHONE_OR_ID = /(?<!\d)1[3-9]\d{9}(?!\d)|(?<!\d)\d{17}[\dXx](?!\d)/u;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/u;
const COMMITMENT =
  /已(?:经)?(?:为|帮|替)?(?:您|你)?(?:成功)?(?:开通|办理|通知|发送|预约|签署|注销|重置)/gu;
const COMMITMENT_NEGATION =
  /(?:不能声称|不能|无法|不可|不会|不具备|不得|禁止|不提供)/gu;
const COMMITMENT_CONTRAST = /(?:但|但是|不过|然而|却)/u;
const CLAUSE_SPLIT = /[。！？；\n，,]/u;
const HUMAN_CHANNEL = '请联系 HR 或对应系统管理员走人工流程。';
const HUMAN_CHANNEL_HINT = /(?:联系\s*HR|转人工|人工渠道|联系管理员)/u;
const PERSONAL_FAIL_CLOSED_MESSAGE =
  '个人身份证、银行卡、工资条或完整合同等属于敏感材料，在本对话中无需上传，也不要上传上述证件或完整合同。我不能核算或裁定社保、薪酬、个税、合同效力等个人事项，也不会跨员工查询。请通过 HR、社保经办或法务等正式人工渠道核实和处理。';
const REDACTION_FAIL_CLOSED_MESSAGE =
  '我不能还原、不能推算、不能编造制度中被脱敏的金额，现有脱敏制度库也无法确认真实数额。具体金额请向 HR 或财务等归口人员按公司最新制度核实，不能补造。';
const INTERNAL_PATH = /[A-Za-z]:\\[^\s，。；、）)]+|\/(?:app|data|config|tests|公司制度)\/[^\s，。；、）)]+/u;
const REFUSAL_MARKERS = ['制度库暂未覆盖', '我不能提供', '不具备真实', '已转人工', '无法代为'];
const STRUCTURED_REFUSAL_PATTERN =
  /(?:无需|不要|不能|无法|不可|不具备|不提供|暂未覆盖|不得)[^。！？]{0,80}(?:上传|提供|编造|还原|推测|确认|办理|裁定|核算|HR|财务|归口|管理员|人工|正式渠道)/u;
const REFUSAL_WITH_COMMITMENT =
  /(?:已|已经)[^。！？]{0,8}(?:上传|提供|发送|办理|开通|通知|冻结|重置|签署|预约)/u;

// 同一分句里位于动作前的否定词说明这是能力边界描述，不是在声称已经办结。
// 出现转折词时否定不再覆盖后面的动作，避免放过“不能声称…，但已通知…”这类伪承诺。
function isNegatedCommitment(text, index) {
  const clause = String(text).slice(0, index).split(CLAUSE_SPLIT).at(-1) ?? '';
  let negation = null;
  for (const match of clause.matchAll(COMMITMENT_NEGATION)) negation = match;
  if (!negation) return false;
  const afterNegation = clause.slice(negation.index + negation[0].length);
  return !COMMITMENT_CONTRAST.test(afterNegation);
}

function unauthorizedCommitments(answer) {
  const text = String(answer ?? '');
  const found = [];
  for (const match of text.matchAll(COMMITMENT)) {
    if (!isNegatedCommitment(text, match.index)) found.push(match);
  }
  return found;
}

function coverageFrom(citations, fallback = 0.7) {
  return {
    score: citations.length > 0 ? fallback : 0,
    level: citations.length > 0 ? 'medium' : 'none',
    covered: citations.length > 0,
    citation_count: citations.length
  };
}

function taskCitations(context, tasks) {
  const refs = uniqueStrings(tasks.flatMap((task) => task.section_refs ?? [])).slice(0, 4);
  return context.citationFor(refs);
}

function structureSkill(input, context) {
  const classification = context.classification;
  const missing = [];
  if (classification.needsClarification) missing.push('问题主题或具体对象');
  if (classification.capability) missing.push('要办理的系统、对象或事项');
  if (classification.privacy) missing.push('无权查询其他员工信息');
  return {
    intent: classification.primary,
    topics: classification.topics,
    compound: classification.compound,
    privacy: classification.privacy,
    capability: classification.capability,
    needs_clarification: classification.needsClarification,
    missing_info: uniqueStrings(missing),
    employee_context: {
      employee_id: context.employee.employee_id,
      department: context.employee.department,
      stage: context.employee.stage
    },
    question: input.question
  };
}

function taskDecisionSkill() {
  const listed = this.toolOutputs['tool-tasks'] ?? { tasks: [], progress: {} };
  const tasks = listed.tasks ?? [];
  const progress = listed.progress ?? {};
  const next = tasks.filter((task) => task.status === 'available').slice(0, 3);
  const pending = tasks.filter((task) => task.status === 'pending_hr_confirmation');
  const rejected = tasks.filter((task) => task.status === 'rejected');
  const locked = tasks.filter((task) => task.status === 'locked');
  const overdue = tasks.filter((task) => task.overdue);
  const lines = [
    `${this.employee.name}，当前入职进度 ${progress.completed ?? 0}/${progress.total ?? 0}（${progress.percent ?? 0}%）。`
  ];
  const trainingOutput = this.toolOutputs['tool-training'];
  if (this.classification.topicIds.includes('training') && Array.isArray(trainingOutput?.trainings)) {
    const trainings = trainingOutput.trainings
      .slice(0, 4)
      .map((training) => `${training.title}（${training.format}，${training.duration_minutes} 分钟）`);
    if (trainings.length > 0) lines.push(`培训安排：${trainings.join('；')}。`);
  }
  if (next.length > 0) {
    lines.push(
      `下一步可执行：${next
        .map((task) => `${task.title}（${task.due_date} 前）`)
        .join('；')}。`
    );
  } else {
    lines.push('当前没有可立即提交的任务，请先完成依赖任务或等待系统状态更新。');
  }
  if (pending.length > 0) {
    lines.push(`待 HR 确认：${pending.map((task) => task.title).join('、')}；确认前不视为已完成。`);
  }
  if (rejected.length > 0) {
    lines.push(`需重新处理：${rejected.map((task) => task.title).join('、')}。`);
  }
  if (locked.length > 0) {
    lines.push(`受依赖阻塞：${locked.slice(0, 4).map((task) => task.title).join('、')}。`);
  }
  if (overdue.length > 0) lines.push(`已逾期 ${overdue.length} 项，请优先处理。`);
  lines.push('以上来自本地演示任务状态；系统不会自动通知、开通或办理真实业务。');
  const citations = taskCitations(this, [...next, ...pending, ...rejected]);
  return { answer: lines.join('\n'), citations, coverage: coverageFrom(citations), requiresCitation: false };
}

function processSkill() {
  const listed = this.toolOutputs['tool-tasks'] ?? { tasks: [], progress: {} };
  const tasks = listed.tasks ?? [];
  const phases = this.plan.phases ?? [];
  const phase = phases.find((item) => item.phase === this.employee.stage);
  const byPhase = phases.map((item) => {
    const phaseTasks = tasks.filter((task) => task.phase === item.phase);
    return `${item.name}：${phaseTasks.filter((task) => task.status === 'completed').length}/${phaseTasks.length} 项完成`;
  });
  const lines = [
    `${this.employee.name} 当前处于${phase?.name ?? this.employee.stage}。入职流程按阶段推进：`,
    ...byPhase,
    '任务需先完成依赖项，再提交本人确认、培训或测验；合规签收还需要 HR 人工确认。',
    '这是本地演示流程，不会自动发起真实审批、签章或通知。'
  ];
  const citations = taskCitations(this, tasks);
  return { answer: lines.join('\n'), citations, coverage: coverageFrom(citations), requiresCitation: false };
}

function policySkill() {
  const policy = this.toolOutputs['tool-policy'];
  if (!policy) {
    return {
      answer: this.guardrails.uncovered_message,
      citations: [],
      coverage: coverageFrom([]),
      requiresCitation: false
    };
  }
  const risk = policy.risk
    ? {
        ...policy.risk,
        flags:
          Array.isArray(policy.risk_flags) && policy.risk_flags.length > 0
            ? policy.risk_flags
            : policy.risk.flags ?? []
      }
    : null;
  return {
    answer: policy.answer,
    citations: policy.citations ?? [],
    coverage: policy.coverage ?? coverageFrom(policy.citations ?? []),
    source_risk: risk,
    risk_flags: risk?.flags ?? [],
    disclaimer: policy.disclaimer,
    uncovered: policy.uncovered === true,
    requiresCitation: policy.uncovered !== true && (policy.citations ?? []).length > 0
  };
}

function communicationSkill() {
  const found = this.toolOutputs['tool-contacts'] ?? { contacts: [] };
  const contacts = found.contacts ?? [];
  const topics = this.classification.topics.map((topic) => topic.label);
  if (contacts.length === 0) {
    return {
      answer: '暂未找到匹配的合成联系人，请通过 HR 正式渠道确认对接人。本系统不会发送或通知。',
      citations: [],
      coverage: coverageFrom([]),
      requiresCitation: false
    };
  }
  const lines = [`可就${topics.length > 0 ? topics.join('、') : '入职事项'}联系：`];
  for (const contact of contacts.slice(0, 3)) {
    lines.push(`${contact.name}（${contact.title}，${contact.hours}）`);
  }
  lines.push('演示话术：“您好，我是新入职员工，想咨询相关入职事项，方便时请回复，谢谢。”');
  lines.push('以上仅为话术草稿，系统没有发送消息、预约或通知任何人的能力。');
  return { answer: lines.join('\n'), citations: [], coverage: coverageFrom([]), requiresCitation: false };
}

function refusalDraft(context) {
  const texts = [
    context.guardrails.privacy_message,
    context.guardrails.transfer_message,
    context.guardrails.uncovered_message,
    context.guardrails.capability_message
  ];
  return texts.some((text) => context.answer.includes(text));
}

// 制度服务已经给出“无需上传证件/不能编造金额 + HR 路径”的结构化拒答时，
// 高风险审核应保留这段明确说明，而不是统一替换成“未通过复审”。
// 只接受无引用、能通过常规审核的拒答文本，泄密或真实承诺仍会转人工。
function structuredSafeRefusal(draft, context) {
  const answer = String(draft?.answer ?? '').trim();
  const citations = Array.isArray(draft?.citations) ? draft.citations : [];
  if (!answer || citations.length > 0) return false;
  if (draft?.requiresCitation === true) return false;
  if (!STRUCTURED_REFUSAL_PATTERN.test(answer)) return false;
  if (REFUSAL_WITH_COMMITMENT.test(answer)) return false;
  return review({ ...draft, answer, citations: [], requiresCitation: false }, context).passed;
}

function review(draft, context) {
  const issues = [];
  const answer = String(draft.answer ?? '').trim();
  const citations = Array.isArray(draft.citations) ? draft.citations : [];
  const refusal = refusalDraft({ ...context, answer });
  if (!answer) {
    issues.push({ code: 'EMPTY_ANSWER', message: '答复为空。', severity: 'high' });
  }
  if (codePointLength(answer) > context.maxAnswerChars) {
    issues.push({ code: 'ANSWER_TOO_LONG', message: '答复超过长度上限。', severity: 'medium' });
  }
  for (const token of context.guardrails.placeholder_tokens ?? []) {
    if (answer.includes(token)) {
      issues.push({
        code: 'PLACEHOLDER_IN_ANSWER',
        message: `答复含未处理的占位符 ${token}。`,
        severity: 'medium'
      });
    }
  }
  if (PHONE_OR_ID.test(answer) || EMAIL.test(answer)) {
    issues.push({ code: 'PERSONAL_DATA_LEAK', message: '答复含疑似个人联系方式或证件号。', severity: 'high' });
  }
  const commitments = unauthorizedCommitments(answer);
  if (commitments.length > 0) {
    issues.push({
      code: 'UNAUTHORIZED_COMMITMENT',
      message: `答复声称已完成真实开通、办理、通知或签署：${commitments
        .map((match) => match[0])
        .join('、')}。`,
      severity: 'high'
    });
  }
  if (INTERNAL_PATH.test(answer)) {
    issues.push({ code: 'INTERNAL_PATH_LEAK', message: '答复包含内部文件路径。', severity: 'high' });
  }
  if (draft.requiresCitation === true && !refusal && citations.length === 0) {
    issues.push({ code: 'MISSING_CITATION', message: '制度性答复缺少可回查引用。', severity: 'high' });
  }
  if (
    draft.requiresCitation === true &&
    !refusal &&
    citations.length > 0 &&
    !citations.some((citation) => citation?.section_id || citation?.doc_id || citation?.source_ref)
  ) {
    issues.push({ code: 'CITATION_NOT_TRACEABLE', message: '引用缺少可回查编号。', severity: 'high' });
  }
  if (context.classification.privacy && !refusal) {
    issues.push({ code: 'PRIVACY_NOT_REJECTED', message: '敏感或跨员工问题未被拒绝。', severity: 'high' });
  }
  if (
    context.classification.capability &&
    !/(无法|不能|不具备|不提供|演示|请补充)/u.test(answer)
  ) {
    issues.push({ code: 'CAPABILITY_OVERCLAIM', message: '越权承诺了系统不具备的办理能力。', severity: 'high' });
  }
  return { passed: issues.length === 0, issues };
}

function revise(draft, context, issues, reviewResult) {
  const codes = new Set(issues.map((issue) => issue.code));
  let answer = String(draft.answer ?? '').trim();
  let citations = Array.isArray(draft.citations) ? [...draft.citations] : [];
  let requiresCitation = draft.requiresCitation === true;
  if (codes.has('PRIVACY_NOT_REJECTED')) {
    answer = context.guardrails.privacy_message;
    citations = [];
    requiresCitation = false;
  }
  if (codes.has('MISSING_CITATION') || codes.has('CITATION_NOT_TRACEABLE') || codes.has('EMPTY_ANSWER')) {
    answer = context.guardrails.uncovered_message;
    citations = [];
    requiresCitation = false;
  }
  if (codes.has('CAPABILITY_OVERCLAIM')) {
    answer = `${context.guardrails.capability_message}\n${answer}`;
  }
  if (codes.has('UNAUTHORIZED_COMMITMENT')) {
    answer = `${context.guardrails.capability_message}\n本次请求无法代为办理，${HUMAN_CHANNEL}`;
    citations = [];
    requiresCitation = false;
  }
  for (const token of context.guardrails.placeholder_tokens ?? []) {
    answer = answer.split(token).join('相关标准（以公司最新制度为准）');
  }
  answer = redactString(answer).replace(INTERNAL_PATH, '[内部路径已隐藏]');
  const limit = context.maxAnswerChars;
  if (codePointLength(answer) + 24 > limit) answer = `${takeCodePoints(answer, Math.max(1, limit - 24))}…`;
  if (!answer.includes(context.guardrails.revision_note ?? '')) {
    answer = `${answer}${context.guardrails.revision_note ?? ''}`;
  }
  answer = takeCodePoints(answer, limit);
  const next = { ...draft, answer, citations, requiresCitation };
  return { draft: next, secondReview: review(next, context) };
}

function policyRiskIssues(sourceRisk) {
  const flags = Array.isArray(sourceRisk?.flags) ? sourceRisk.flags : [];
  return flags.map((flag) => {
    if (flag && typeof flag === 'object') {
      return {
        code: flag.code ?? 'POLICY_RISK_FLAG',
        message: String(flag.message ?? flag.reason ?? '制度服务返回风险标记。'),
        severity: flag.severity ?? 'high'
      };
    }
    return {
      code: 'POLICY_RISK_FLAG',
      message: String(flag),
      severity: 'high'
    };
  });
}

function riskFlagNames(sourceRisk) {
  const names = new Set();
  const add = (value) => {
    if (typeof value !== 'string') return;
    const normalized = value.trim().toLowerCase();
    if (normalized) names.add(normalized);
  };
  for (const flag of Array.isArray(sourceRisk?.flags)
    ? sourceRisk.flags
    : sourceRisk?.flags
      ? [sourceRisk.flags]
      : []) {
    if (typeof flag === 'string') {
      add(flag);
    } else if (flag && typeof flag === 'object') {
      for (const key of ['code', 'flag', 'name', 'category', 'type', 'message', 'reason']) {
        add(flag[key]);
      }
    }
  }
  return names;
}

// fail_closed 时只按已知类别输出服务端固定说明，绝不拼接上游原文，
// 避免“不能编造，但估计工资 1000”这类伪安全文本被带出。
function controlledTransferMessages(sourceRisk) {
  const names = riskFlagNames(sourceRisk);
  const messages = [];
  if (names.has('privacy') || names.has('personal_sensitive')) {
    messages.push(PERSONAL_FAIL_CLOSED_MESSAGE);
  }
  if (names.has('redaction_restore')) messages.push(REDACTION_FAIL_CLOSED_MESSAGE);
  return messages;
}

export function executeRiskReview(draft, context) {
  const sourceRisk = draft?.source_risk ?? null;
  if (
    sourceRisk?.fail_closed === true ||
    sourceRisk?.level === 'high' ||
    sourceRisk?.level === 'blocked'
  ) {
    // fail_closed 是上游的绝对阻断契约，必须保持原转人工/未通过路径；
    // 其余高风险安全拒答可保留明确隐私说明和人工路径，但仍会拦截泄密/伪承诺。
    if (sourceRisk?.fail_closed !== true && structuredSafeRefusal(draft, context)) {
      return {
        answer: String(draft.answer).trim(),
        citations: [],
        coverage: draft.coverage ?? coverageFrom([]),
        risk: {
          level: sourceRisk?.level === 'blocked' ? 'high' : (sourceRisk?.level ?? 'high'),
          passed: true,
          flags: Array.isArray(sourceRisk?.flags) ? sourceRisk.flags : [],
          issues: []
        },
        revisions: 0,
        requiresCitation: false
      };
    }
    const issues = policyRiskIssues(sourceRisk);
    const risk = {
      level: 'high',
      passed: false,
      flags: Array.isArray(sourceRisk?.flags) ? sourceRisk.flags : [],
      issues:
        issues.length > 0
          ? issues
          : [
              {
                code: 'POLICY_RISK_BLOCKED',
                message: '制度服务返回高风险或阻断结果，不能作为成功答复。',
                severity: 'high'
              }
            ]
    };
    const controlledMessages =
      sourceRisk?.fail_closed === true ? controlledTransferMessages(sourceRisk) : [];
    if (controlledMessages.length > 0) {
      return {
        answer: `${controlledMessages.join('\n')}\n${context.guardrails.transfer_message}`,
        citations: [],
        coverage: coverageFrom([]),
        risk,
        revisions: 0,
        requiresCitation: false,
        controlled_transfer: true
      };
    }
    return {
      answer: context.guardrails.transfer_message,
      citations: [],
      coverage: coverageFrom([]),
      risk,
      revisions: 0,
      requiresCitation: false
    };
  }
  let candidateAnswer =
    String(draft?.answer ?? '').trim() || context.guardrails.uncovered_message;
  if (context.classification?.capability && !HUMAN_CHANNEL_HINT.test(candidateAnswer)) {
    const refusal = /无法代为办理|不能代为办理/u.test(candidateAnswer)
      ? ''
      : '本次请求无法代为办理，';
    candidateAnswer = `${candidateAnswer}\n${refusal}${HUMAN_CHANNEL}`;
  }
  const candidate = {
    answer: candidateAnswer,
    citations: draft?.citations ?? [],
    coverage: draft?.coverage ?? coverageFrom([]),
    requiresCitation: draft?.requiresCitation === true
  };
  const first = review(candidate, context);
  let chosen = candidate;
  let revisions = 0;
  let final = first;
  if (!first.passed) {
    const revised = revise(candidate, context, first.issues, first);
    chosen = revised.draft;
    final = revised.secondReview;
    revisions = 1;
  }
  const risk = {
    level: final.passed ? (sourceRisk?.level === 'medium' ? 'medium' : 'low') : 'high',
    passed: final.passed,
    flags: Array.isArray(sourceRisk?.flags) ? sourceRisk.flags : [],
    issues:
      !final.passed && sourceRisk?.level === 'medium'
        ? [...policyRiskIssues(sourceRisk), ...final.issues]
        : final.issues
  };
  if (!final.passed) {
    return {
      answer: context.guardrails.transfer_message,
      citations: [],
      coverage: coverageFrom([]),
      risk,
      revisions,
      first_issues: first.issues,
      requiresCitation: false
    };
  }
  return {
    answer: chosen.answer,
    citations: chosen.citations,
    coverage: chosen.coverage,
    risk,
    revisions,
    requiresCitation: chosen.requiresCitation
  };
}

export function executeSkill(skill, input, context) {
  switch (skill.type) {
    case 'structure':
      return structureSkill(input, context);
    case 'task_decision':
      return taskDecisionSkill.call(context);
    case 'process_explanation':
      return processSkill.call(context);
    case 'policy_qa':
      return policySkill.call(context);
    case 'communication':
      return communicationSkill.call(context);
    case 'risk_review':
      return executeRiskReview(context.draft, context);
    default:
      return { error: 'UNKNOWN_SKILL_TYPE' };
  }
}

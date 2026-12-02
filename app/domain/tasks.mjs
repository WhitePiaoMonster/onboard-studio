import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { JsonStore, readJsonFile } from '../infra/json-store.mjs';
import { AppError } from '../util/errors.mjs';
import { redactValue } from '../util/redact.mjs';
import { codePointLength, toIsoDate } from '../util/text.mjs';

const TASK_TYPES = new Set(['read', 'sign', 'training', 'quiz', 'confirm']);
const MAX_SIGNED_NAME_LENGTH = 80;
const SHANGHAI_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function fail(status, code, message, details = null) {
  return new AppError(status, code, message, details);
}

export function shanghaiDateOnly(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw fail(500, 'CLOCK_INVALID', '系统时间无效。');
  const parts = Object.fromEntries(
    SHANGHAI_DATE.formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDateDays(dateOnly, days) {
  const [year, month, day] = String(dateOnly).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return toIsoDate(date);
}

function assertTemplate(task, ids) {
  if (!task || typeof task !== 'object' || typeof task.task_id !== 'string') {
    throw fail(500, 'TASK_DATA_INVALID', '任务模板格式无效。');
  }
  if (!TASK_TYPES.has(task.type)) {
    throw fail(500, 'TASK_DATA_INVALID', '任务类型不在白名单内。', { task_id: task.task_id });
  }
  if (!Number.isInteger(task.due_day) || task.due_day < 1) {
    throw fail(500, 'TASK_DATA_INVALID', '任务 due_day 无效。', { task_id: task.task_id });
  }
  if (!task.scope || typeof task.scope !== 'object') {
    throw fail(500, 'TASK_DATA_INVALID', '任务 scope 无效。', { task_id: task.task_id });
  }
  if (!Array.isArray(task.depends_on)) {
    throw fail(500, 'TASK_DATA_INVALID', '任务 depends_on 无效。', { task_id: task.task_id });
  }
  const conditional = task.conditional_depends_on ?? [];
  if (!Array.isArray(conditional)) {
    throw fail(500, 'TASK_DATA_INVALID', '任务 conditional_depends_on 无效。', {
      task_id: task.task_id
    });
  }
  for (const dependency of [...task.depends_on, ...conditional]) {
    if (!ids.has(dependency)) {
      throw fail(500, 'TASK_DEPENDENCY_INVALID', '任务引用了不存在的依赖。', {
        task_id: task.task_id,
        dependency
      });
    }
  }
  if (task.type === 'quiz') {
    const questions = task.quiz?.questions;
    if (!Array.isArray(questions) || questions.length === 0) {
      throw fail(500, 'TASK_DATA_INVALID', '测验任务缺少题目。', { task_id: task.task_id });
    }
    for (const question of questions) {
      if (!Number.isInteger(question.answer_index) || !Array.isArray(question.options)) {
        throw fail(500, 'TASK_DATA_INVALID', '测验答案字段无效。', { task_id: task.task_id });
      }
      if (question.answer_index < 0 || question.answer_index >= question.options.length) {
        throw fail(500, 'TASK_DATA_INVALID', '测验答案索引越界。', { task_id: task.task_id });
      }
    }
  }
}

function assertAcyclic(tasks) {
  const visiting = new Set();
  const visited = new Set();
  const byId = new Map(tasks.map((task) => [task.task_id, task]));
  const visit = (taskId, path) => {
    if (visited.has(taskId)) return;
    if (visiting.has(taskId)) {
      throw fail(500, 'TASK_DEPENDENCY_CYCLE', '任务依赖存在环。', { path: [...path, taskId] });
    }
    visiting.add(taskId);
    const task = byId.get(taskId);
    for (const dependency of [...task.depends_on, ...(task.conditional_depends_on ?? [])]) {
      visit(dependency, [...path, taskId]);
    }
    visiting.delete(taskId);
    visited.add(taskId);
  };
  for (const task of tasks) visit(task.task_id, []);
}

function scopeMatches(scope, employee) {
  if (scope.all === true) return true;
  if (Array.isArray(scope.departments) && scope.departments.includes(employee.department)) return true;
  if (Array.isArray(scope.roles) && scope.roles.includes(employee.role)) return true;
  return false;
}

function answerIndex(value, question) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim().toUpperCase();
    if (/^[A-Z]$/.test(trimmed)) return trimmed.charCodeAt(0) - 65;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    const byText = question.options.findIndex((option) => String(option) === value);
    if (byText >= 0) return byText;
  }
  if (value && typeof value === 'object') {
    if (Number.isInteger(value.answer_index)) return value.answer_index;
    if (Number.isInteger(value.index)) return value.index;
  }
  return null;
}

export class TaskService {
  constructor({ rootDir, runtimeDir, now = () => new Date(), employees = null }) {
    this.rootDir = rootDir;
    this.runtimeDir = runtimeDir;
    this.now = now;
    this.seedEmployees = employees;
    this.employees = [];
    this.employeeMap = new Map();
    this.templates = [];
    this.templateMap = new Map();
    this.store = null;
  }

  async init() {
    const employeeFile =
      this.seedEmployees ?? (await readJsonFile(join(this.rootDir, 'data', 'employees.json'), null));
    const taskFile = await readJsonFile(join(this.rootDir, 'data', 'onboarding-tasks.json'), null);
    if (!employeeFile || !Array.isArray(employeeFile.employees) || !taskFile) {
      throw fail(500, 'DATA_MISSING', '缺少员工或任务数据。');
    }
    this.employees = employeeFile.employees;
    this.employeeMap = new Map(this.employees.map((employee) => [employee.employee_id, employee]));
    if (!Array.isArray(taskFile.tasks)) {
      throw fail(500, 'TASK_DATA_INVALID', '任务模板必须是数组。');
    }
    this.templates = taskFile.tasks;
    const ids = new Set();
    for (const task of this.templates) {
      if (ids.has(task.task_id)) {
        throw fail(500, 'TASK_DATA_INVALID', '任务 id 重复。', { task_id: task.task_id });
      }
      ids.add(task.task_id);
    }
    for (const task of this.templates) assertTemplate(task, ids);
    assertAcyclic(this.templates);
    this.templateMap = new Map(this.templates.map((task) => [task.task_id, task]));
    this.store = new JsonStore({
      filePath: join(this.runtimeDir, 'tasks-state.json'),
      schemaVersion: 1,
      initial: { tasks: {}, task_events: [] }
    });
    await this.store.load();
    // 兼容旧 schema 1 状态：没有 task_events 字段时按空审计恢复，不阻塞旧运行目录。
    if (!Array.isArray(this.store.data.task_events)) this.store.data.task_events = [];
    return this;
  }

  getEmployee(employeeId) {
    if (typeof employeeId !== 'string' || !employeeId.trim()) {
      throw fail(400, 'EMPLOYEE_REQUIRED', '缺少 employee_id。');
    }
    const employee = this.employeeMap.get(employeeId.trim());
    if (!employee) {
      throw fail(404, 'EMPLOYEE_NOT_FOUND', '员工不存在。', { employee_id: employeeId });
    }
    return employee;
  }

  visibleTemplates(employee) {
    return this.templates.filter((task) => scopeMatches(task.scope, employee));
  }

  stateFor(snapshot, employeeId) {
    return snapshot.tasks?.[employeeId] ?? {};
  }

  dependenciesComplete(template, visibleIds, states) {
    const blocked = [];
    for (const dependency of template.depends_on) {
      if (!visibleIds.has(dependency)) {
        blocked.push(dependency);
        continue;
      }
      if (states[dependency]?.status !== 'completed') blocked.push(dependency);
    }
    for (const dependency of template.conditional_depends_on ?? []) {
      if (!visibleIds.has(dependency)) continue;
      if (states[dependency]?.status !== 'completed') blocked.push(dependency);
    }
    return blocked;
  }

  deriveTask(template, state, snapshot, employee, today) {
    const visible = this.visibleTemplates(employee);
    const visibleIds = new Set(visible.map((task) => task.task_id));
    const states = this.stateFor(snapshot, employee.employee_id);
    const blockedBy = this.dependenciesComplete(template, visibleIds, states);
    const rawStatus = state?.status;
    let status;
    if (rawStatus === 'completed') status = 'completed';
    else if (rawStatus === 'pending_hr_confirmation') status = 'pending_hr_confirmation';
    else if (rawStatus === 'rejected') status = 'rejected';
    else if (blockedBy.length === 0) status = 'available';
    else status = 'locked';

    const dueDate = addDateDays(employee.hire_date, template.due_day - 1);
    const illustrative = template.illustrative === true;
    return {
      task_id: template.task_id,
      title: template.title,
      description: template.description,
      phase: template.phase,
      type: template.type,
      expected_output: template.expected_output,
      status,
      locked: status === 'locked',
      blocked_by: blockedBy,
      due_day: template.due_day,
      due_date: dueDate,
      overdue: status !== 'completed' && dueDate < today,
      compliance: template.compliance === true,
      requires_hr_confirmation: template.requires_hr_confirmation === true,
      training_id: template.training_id ?? null,
      policy_refs: illustrative ? [] : [...(template.policy_refs ?? [])],
      section_refs: illustrative ? [] : [...(template.section_refs ?? [])],
      illustrative,
      quiz: template.quiz
        ? {
            pass_score: template.quiz.pass_score ?? 80,
            max_attempts: template.quiz.max_attempts ?? 2,
            attempts: state?.quiz_attempts ?? 0,
            questions: template.quiz.questions.map((question) => ({
              question_id: question.question_id,
              question: question.question,
              options: [...question.options]
            }))
          }
        : null,
      attempts: state?.quiz_attempts ?? 0,
      submitted_at: state?.submitted_at ?? null,
      completed_at: state?.completed_at ?? null,
      hr_confirmed_at: state?.hr_confirmed_at ?? null,
      rejected_at: state?.rejected_at ?? null,
      hr_reason: state?.hr_reason ?? null,
      signed_name: state?.signed_name ?? null,
      signed_at: state?.signed_at ?? null
    };
  }

  progressFor(tasks) {
    const total = tasks.length;
    const completed = tasks.filter((task) => task.status === 'completed').length;
    const pendingHr = tasks.filter((task) => task.status === 'pending_hr_confirmation').length;
    const overdue = tasks.filter((task) => task.overdue).length;
    return {
      completed,
      total,
      percent: total === 0 ? 0 : Math.round((completed / total) * 100),
      pending_hr_confirmation: pendingHr,
      overdue
    };
  }

  async listTasks(employeeId) {
    const employee = this.getEmployee(employeeId);
    const snapshot = this.store.snapshot();
    const today = shanghaiDateOnly(this.now());
    const states = this.stateFor(snapshot, employee.employee_id);
    const templates = this.visibleTemplates(employee);
    const tasks = templates.map((template) =>
      this.deriveTask(template, states[template.task_id], snapshot, employee, today)
    );
    return { tasks, progress: this.progressFor(tasks) };
  }

  listTaskEvents({ limit = 50, employee_id = null, action = null } = {}) {
    const snapshot = this.store.snapshot();
    const events = Array.isArray(snapshot.task_events) ? snapshot.task_events : [];
    const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
    const filtered = events.filter((event) => {
      if (employee_id && event.employee_id !== employee_id) return false;
      if (action && event.action !== action) return false;
      return true;
    });
    return filtered
      .slice(-safeLimit)
      .reverse()
      .map((event) => redactValue(event));
  }

  appendTaskEvent(
    draft,
    {
      traceId,
      employee,
      template,
      action,
      fromStatus,
      toStatus,
      result,
      reason = null,
      actorRole,
      actorId
    }
  ) {
    if (!Array.isArray(draft.task_events)) draft.task_events = [];
    const at = this.now().toISOString();
    draft.task_events.push(
      redactValue({
        event_id: `evt-${randomUUID()}`,
        trace_id: traceId,
        at,
        created_at: at,
        type: 'task',
        action,
        actor_role: actorRole,
        actor_id: actorId,
        employee_id: employee.employee_id,
        task_id: template.task_id,
        from_status: fromStatus,
        to_status: toStatus,
        result,
        reason
      })
    );
  }

  assertAction(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw fail(400, 'INVALID_BODY', '请求体必须是对象。');
    }
    if (!['complete', 'approve', 'reject'].includes(body.action)) {
      throw fail(400, 'ACTION_INVALID', 'action 必须是 complete、approve 或 reject。');
    }
  }

  validateEvidence(template, body) {
    if (['read', 'sign', 'confirm'].includes(template.type) && body.confirmed !== true) {
      throw fail(400, 'CONFIRMATION_REQUIRED', '该任务需要 confirmed:true。', {
        task_id: template.task_id,
        type: template.type
      });
    }
    if (template.type === 'sign') {
      if (typeof body.signed_name !== 'string') {
        throw fail(400, 'SIGNED_NAME_REQUIRED', '签收任务需要 signed_name 字符串（仅演示合成姓名）。', {
          task_id: template.task_id,
          field: 'signed_name'
        });
      }
      const signedName = body.signed_name.trim();
      if (!signedName) {
        throw fail(400, 'SIGNED_NAME_REQUIRED', '演示姓名不能为空或只包含空白。', {
          task_id: template.task_id,
          field: 'signed_name'
        });
      }
      if (codePointLength(signedName) > MAX_SIGNED_NAME_LENGTH) {
        throw fail(400, 'SIGNED_NAME_TOO_LONG', '演示姓名超过长度上限。', {
          task_id: template.task_id,
          field: 'signed_name',
          max_length: MAX_SIGNED_NAME_LENGTH
        });
      }
      return { signedName };
    }
    if (template.type === 'training' && body.attended !== true) {
      throw fail(400, 'ATTENDANCE_REQUIRED', '培训任务需要 attended:true。', {
        task_id: template.task_id
      });
    }
    return null;
  }

  scoreAnswers(template, answers) {
    const questions = template.quiz.questions;
    const normalized = new Map();
    if (Array.isArray(answers)) {
      for (const item of answers) {
        if (item && typeof item === 'object' && item.question_id) {
          normalized.set(item.question_id, answerIndex(item, questions.find((q) => q.question_id === item.question_id)));
        } else {
          const current = questions.find((question) => !normalized.has(question.question_id));
          if (current) normalized.set(current.question_id, answerIndex(item, current));
        }
      }
    } else if (answers && typeof answers === 'object') {
      for (const [questionId, value] of Object.entries(answers)) {
        const question = questions.find((item) => item.question_id === questionId);
        if (question) normalized.set(questionId, answerIndex(value, question));
      }
    } else {
      throw fail(400, 'QUIZ_ANSWERS_REQUIRED', '测验任务需要 answers。', {
        task_id: template.task_id
      });
    }
    const missing = questions.filter((question) => !normalized.has(question.question_id));
    if (missing.length > 0) {
      throw fail(400, 'QUIZ_ANSWERS_INCOMPLETE', '测验答案不完整。', {
        task_id: template.task_id,
        question_ids: missing.map((question) => question.question_id)
      });
    }
    let correct = 0;
    for (const question of questions) {
      if (normalized.get(question.question_id) === question.answer_index) correct += 1;
    }
    const score = Math.round((correct / questions.length) * 100);
    const passScore = template.quiz.pass_score ?? 80;
    return { correct, total: questions.length, score, passed: score >= passScore };
  }

  async updateTask(employeeId, taskId, body) {
    const employee = this.getEmployee(employeeId);
    this.assertAction(body);
    const template = this.templateMap.get(taskId);
    const visible = template && scopeMatches(template.scope, employee);
    if (!template || !visible) {
      throw fail(404, 'TASK_NOT_FOUND', '任务不存在或不在当前员工范围内。', { task_id: taskId });
    }

    const traceId = `trace-${randomUUID()}`;
    if (body.action === 'complete') {
      const snapshot = this.store.snapshot();
      const existing = snapshot.tasks?.[employee.employee_id]?.[template.task_id];
      if (existing?.status === 'completed' || existing?.status === 'pending_hr_confirmation') {
        return this.listTasks(employee.employee_id);
      }
      const evidence = this.validateEvidence(template, body);
      const outcome = await this.completeInStore(employee, template, body, evidence, traceId);
      if (outcome.error) throw outcome.error;
    } else {
      await this.hrActionInStore(employee, template, body, traceId);
    }
    return this.listTasks(employee.employee_id);
  }

  async completeInStore(employee, template, body, evidence, traceId) {
    let result = null;
    await this.store.update((draft) => {
      if (!draft.tasks[employee.employee_id]) draft.tasks[employee.employee_id] = {};
      const states = draft.tasks[employee.employee_id];
      const existing = states[template.task_id];
      if (existing?.status === 'completed' || existing?.status === 'pending_hr_confirmation') {
        result = { idempotent: true };
        return;
      }
      const visible = this.visibleTemplates(employee);
      const visibleIds = new Set(visible.map((task) => task.task_id));
      const blockedBy = this.dependenciesComplete(template, visibleIds, states);
      if (blockedBy.length > 0) {
        result = {
          error: fail(409, 'DEPENDENCY_INCOMPLETE', '依赖任务未完成，不能提交。', {
            task_id: template.task_id,
            blocked_by: blockedBy
          })
        };
        return;
      }

      const nowIso = this.now().toISOString();
      const base = existing ?? {};
      const fromStatus = base.status ?? 'available';
      if (template.type === 'quiz') {
        const attempts = base.quiz_attempts ?? 0;
        const maxAttempts = template.quiz.max_attempts ?? 2;
        if (attempts >= maxAttempts) {
          result = {
            error: fail(409, 'QUIZ_MAX_ATTEMPTS', '测验次数已用完。', {
              task_id: template.task_id,
              max_attempts: maxAttempts
            })
          };
          return;
        }
        const scored = this.scoreAnswers(template, body.answers);
        states[template.task_id] = { ...base, quiz_attempts: attempts + 1, last_score: scored.score };
        if (!scored.passed) {
          // 不及格尝试确实写入了 quiz_attempts/last_score，因此同一原子更新内记录失败事件；
          // 错误仍返回给调用方，事件 result 不会标成成功。
          this.appendTaskEvent(draft, {
            traceId,
            employee,
            template,
            action: 'quiz_attempt',
            fromStatus,
            toStatus: states[template.task_id].status ?? fromStatus,
            result: 'failed',
            reason: `测验得分 ${scored.score}，未达到及格分 ${template.quiz.pass_score ?? 80}。`,
            actorRole: 'employee_demo',
            actorId: employee.employee_id
          });
          result = {
            error: fail(400, 'QUIZ_NOT_PASSED', '测验未达到及格分。', {
              task_id: template.task_id,
              score: scored.score,
              correct: scored.correct,
              total: scored.total,
              pass_score: template.quiz.pass_score ?? 80
            })
          };
          return;
        }
      }

      const needsHr = template.requires_hr_confirmation === true;
      states[template.task_id] = {
        ...base,
        status: needsHr ? 'pending_hr_confirmation' : 'completed',
        submitted_at: nowIso,
        completed_at: needsHr ? null : nowIso,
        last_score: states[template.task_id]?.last_score ?? base.last_score ?? null,
        confirmed: body.confirmed === true,
        attended: body.attended === true,
        quiz_attempts: states[template.task_id]?.quiz_attempts ?? base.quiz_attempts ?? 0,
        hr_reason: null,
        rejected_at: null,
        ...(template.type === 'sign'
          ? { signed_name: evidence?.signedName ?? null, signed_at: nowIso }
          : {})
      };
      this.appendTaskEvent(draft, {
        traceId,
        employee,
        template,
        action: base.status === 'rejected' ? 'resubmit' : 'submit',
        fromStatus,
        toStatus: states[template.task_id].status,
        result: 'success',
        actorRole: 'employee_demo',
        actorId: employee.employee_id
      });
      result = { status: states[template.task_id].status };
    });
    return result ?? {};
  }

  async hrActionInStore(employee, template, body, traceId) {
    let result = null;
    await this.store.update((draft) => {
      const state = draft.tasks?.[employee.employee_id]?.[template.task_id];
      if (!state || state.status !== 'pending_hr_confirmation') {
        result = {
          error: fail(409, 'INVALID_TASK_STATE', '只有待 HR 确认的任务可以审批。', {
            task_id: template.task_id,
            status: state?.status ?? 'not_submitted'
          })
        };
        return;
      }
      const nowIso = this.now().toISOString();
      const fromStatus = state.status;
      if (body.action === 'approve') {
        state.status = 'completed';
        state.hr_confirmed_at = nowIso;
        state.completed_at = nowIso;
        state.hr_reason = null;
        this.appendTaskEvent(draft, {
          traceId,
          employee,
          template,
          action: 'approve',
          fromStatus,
          toStatus: 'completed',
          result: 'success',
          actorRole: 'hr_demo',
          actorId: 'demo-hr'
        });
        return;
      }
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 2) {
        result = {
          error: fail(400, 'REASON_REQUIRED', '驳回必须提供至少 2 个字符的原因。', {
            task_id: template.task_id
          })
        };
        return;
      }
      state.status = 'rejected';
      state.rejected_at = nowIso;
      state.completed_at = null;
      state.hr_reason = redactValue(reason);
      this.appendTaskEvent(draft, {
        traceId,
        employee,
        template,
        action: 'reject',
        fromStatus,
        toStatus: 'rejected',
        result: 'success',
        reason,
        actorRole: 'hr_demo',
        actorId: 'demo-hr'
      });
    });
    if (result?.error) throw result.error;
  }
}

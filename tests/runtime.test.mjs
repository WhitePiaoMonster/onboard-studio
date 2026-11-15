import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime } from '../app/runtime.mjs';
import { createServer } from '../app/server.mjs';
import { createPolicyService } from '../app/domain/policy.mjs';
import { ConfigStore } from '../app/infra/config-store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = () => new Date('2026-11-10T09:00:00+08:00');

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'onboarding-runtime-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function mockPolicy(answer = '累计工作满 1 年不满 10 年的，年休假 5 天。') {
  const calls = [];
  return {
    calls,
    async answer(question) {
      calls.push({ method: 'answer', question });
      return {
        answer,
        citations: [
          {
            section_id: 'DOC-02-S03',
            doc_id: 'DOC-02',
            source_ref: '第X条',
            text: '累计工作满1年不满10年的，年休假5天。'
          }
        ],
        coverage: { score: 0.9, level: 'high', covered: true, citation_count: 1 },
        risk: { level: 'low', passed: true, issues: [] },
        disclaimer: '以最新制度为准。'
      };
    },
    async retrieve(question, options) {
      calls.push({ method: 'retrieve', question, options });
      return [];
    }
  };
}

async function makeRuntime(t, { dir = null, now = FIXED_NOW, policyService = null } = {}) {
  const runtimeDir = dir ?? (await tempDir(t));
  const runtime = await createRuntime({ rootDir: ROOT, runtimeDir, now, policyService });
  return { runtime, dir: runtimeDir };
}

function assertAppError(predicate) {
  return (error) => {
    assert.ok(error, '应抛出错误');
    assert.equal(error.name, 'AppError');
    return predicate(error);
  };
}

test('bootstrap 暴露配置摘要且不泄露内部路径', async (t) => {
  const { runtime } = await makeRuntime(t);
  const result = runtime.bootstrap();
  assert.equal(result.policy_summary.documents, 16);
  assert.equal(result.policy_summary.sections, 99);
  assert.equal(result.policy_summary.qa, 25);
  assert.equal(result.employees.length, 12);
  assert.equal(result.skills.length, 6);
  assert.equal(result.tools.length, 6);
  assert.equal(result.app.mode, 'offline-rule');
  assert.equal(Object.hasOwn(result.app, 'policy_db_path'), false);
  assert.equal(Object.hasOwn(result.app, 'runtime_dir'), false);
});

test('任务依赖、员工隔离、测验、合规 HR 与幂等', async (t) => {
  const { runtime } = await makeRuntime(t);
  let listed = await runtime.listTasks('E001');
  assert.equal(listed.tasks.length, 34);
  assert.equal(listed.progress.completed, 0);
  assert.ok(listed.progress.overdue > 0);
  const readTask = listed.tasks.find((task) => task.task_id === 'D1-03');
  assert.equal(readTask.due_date, '2026-11-02');
  const contractTask = listed.tasks.find((task) => task.task_id === 'D1-02');
  assert.equal(contractTask.illustrative, true);
  assert.deepEqual(contractTask.section_refs, []);
  assert.equal(
    listed.tasks.find((task) => task.task_id === 'W1-06').quiz.questions.some((q) => 'answer_index' in q),
    false
  );

  await runtime.updateTask('E001', 'D1-03', {
    employee_id: 'E001',
    action: 'complete',
    confirmed: true
  });
  await assert.rejects(
    runtime.updateTask('E002', 'D1-04', {
      employee_id: 'E002',
      action: 'complete',
      confirmed: true
    }),
    assertAppError((error) => error.code === 'DEPENDENCY_INCOMPLETE')
  );
  await runtime.updateTask('E001', 'D1-04', {
    employee_id: 'E001',
    action: 'complete',
    confirmed: true
  });
  const e002 = await runtime.listTasks('E002');
  assert.equal(e002.progress.completed, 0);
  const repeated = await runtime.updateTask('E001', 'D1-03', {
    employee_id: 'E001',
    action: 'complete'
  });
  assert.equal(repeated.progress.completed, 2);
  await assert.rejects(
    runtime.updateTask('E001', 'M1-06', {
      employee_id: 'E001',
      action: 'complete',
      confirmed: true
    }),
    assertAppError((error) => error.status === 404)
  );

  await runtime.updateTask('E001', 'D1-08', {
    employee_id: 'E001',
    action: 'complete',
    confirmed: true
  });
  await runtime.updateTask('E001', 'W1-05', {
    employee_id: 'E001',
    action: 'complete',
    attended: true
  });
  await assert.rejects(
    runtime.updateTask('E001', 'W1-06', {
      employee_id: 'E001',
      action: 'complete',
      answers: [0, 0, 0]
    }),
    assertAppError((error) => error.code === 'QUIZ_NOT_PASSED')
  );
  const afterQuiz = await runtime.updateTask('E001', 'W1-06', {
    employee_id: 'E001',
    action: 'complete',
    answers: [
      { question_id: 'Q1', answer_index: 1 },
      { question_id: 'Q2', answer_index: 0 },
      { question_id: 'Q3', answer_index: 1 }
    ]
  });
  assert.equal(afterQuiz.tasks.find((task) => task.task_id === 'W1-06').status, 'completed');

  await runtime.updateTask('E001', 'D1-05', {
    employee_id: 'E001',
    action: 'complete',
    confirmed: true
  });
  const pending = await runtime.listTasks('E001');
  const compliance = pending.tasks.find((task) => task.task_id === 'D1-05');
  assert.equal(compliance.status, 'pending_hr_confirmation');
  assert.ok(pending.progress.pending_hr_confirmation >= 1);
  await runtime.updateTask('E001', 'D1-05', {
    employee_id: 'E001',
    action: 'approve'
  });
  assert.equal(
    (await runtime.listTasks('E001')).tasks.find((task) => task.task_id === 'D1-05').status,
    'completed'
  );

  for (const taskId of ['D1-01', 'D1-03', 'D1-04', 'D1-05']) {
    await runtime.updateTask('E002', taskId, {
      employee_id: 'E002',
      action: 'complete',
      confirmed: true
    });
  }
  await assert.rejects(
    runtime.updateTask('E002', 'D1-05', { employee_id: 'E002', action: 'reject' }),
    assertAppError((error) => error.code === 'REASON_REQUIRED')
  );
  const rejected = await runtime.updateTask('E002', 'D1-05', {
    employee_id: 'E002',
    action: 'reject',
    reason: '材料不清晰'
  });
  assert.equal(rejected.tasks.find((task) => task.task_id === 'D1-05').status, 'rejected');
});

test('ConfigStore 并发读改写不丢修改', async (t) => {
  const dir = await tempDir(t);
  const store = await new ConfigStore({ rootDir: ROOT, runtimeDir: dir, now: FIXED_NOW }).load();
  await Promise.all([
    store.updateSkill('skill-structure', { name: '并发名称' }),
    store.updateSkill('skill-structure', { prompt: '并发提示词' })
  ]);
  await Promise.all([
    store.updateTool('tool-tasks', { enabled: false }),
    store.updateTool('tool-policy', { enabled: false })
  ]);
  await Promise.all([
    store.recordSkillTest('skill-structure', { question: '甲' }, { answer: '甲' }),
    store.recordSkillTest('skill-communication', { question: '乙' }, { answer: '乙' })
  ]);
  const reloaded = await new ConfigStore({ rootDir: ROOT, runtimeDir: dir, now: FIXED_NOW }).load();
  const skill = reloaded.getSkill('skill-structure');
  assert.equal(skill.name, '并发名称');
  assert.equal(skill.prompt, '并发提示词');
  assert.equal(reloaded.getTool('tool-tasks').enabled, false);
  assert.equal(reloaded.getTool('tool-policy').enabled, false);
  assert.ok(reloaded.listSkills().find((item) => item.skill_id === 'skill-structure').last_test);
  assert.ok(reloaded.listSkills().find((item) => item.skill_id === 'skill-communication').last_test);
});

test('查询串行执行风险审核、session 归属与日志重启恢复', async (t) => {
  const dir = await tempDir(t);
  const policy = mockPolicy();
  const { runtime } = await makeRuntime(t, { dir, policyService: policy });
  const first = await runtime.query('E001', '年休假有多少天？');
  assert.equal(first.mode, 'offline-rule');
  assert.ok(first.execution_id && first.session_id);
  assert.ok(first.answer.includes('年休假'));
  assert.ok(first.citations.length >= 1);
  assert.equal(first.risk.passed, true);
  assert.equal(first.risk.level, 'low');
  assert.equal(first.plan.at(-1).capability_id, 'skill-risk-review');
  assert.equal(first.steps.at(-1).name, first.plan.at(-1).name);
  assert.ok(first.steps.every((step) => step.status === 'completed'));
  assert.ok(first.steps.every((step) => Number.isInteger(step.duration_ms)));
  assert.ok(policy.calls.some((call) => call.method === 'answer'));

  const second = await runtime.query('E001', '那病假需要什么材料？', first.session_id);
  assert.equal(second.session_id, first.session_id);
  await assert.rejects(
    runtime.query('E002', '年休假多少天？', first.session_id),
    assertAppError((error) => error.code === 'SESSION_EMPLOYEE_MISMATCH')
  );
  const session = runtime.sessions.snapshot().sessions[first.session_id];
  assert.equal(session.employee_id, 'E001');
  assert.equal(session.initial_question, '年休假有多少天？');
  assert.equal(session.turns.length, 2);

  const phoneQuery = await runtime.query(
    'E001',
    '我的手机号 13800000001，年休假有多少天？'
  );
  const logs = await runtime.listLogs({ limit: 20 });
  assert.ok(logs.some((entry) => entry.execution_id === phoneQuery.execution_id));
  assert.equal(JSON.stringify(logs).includes('13800000001'), false);
  const full = logs.find((entry) => entry.execution_id === phoneQuery.execution_id);
  assert.ok(Array.isArray(full.plan) && full.plan.length > 0);
  assert.ok(Array.isArray(full.steps) && full.steps.length > 0);

  const restarted = await createRuntime({
    rootDir: ROOT,
    runtimeDir: dir,
    now: FIXED_NOW,
    policyService: mockPolicy()
  });
  const restored = await restarted.listLogs({ limit: 20 });
  assert.ok(restored.some((entry) => entry.execution_id === phoneQuery.execution_id));
  assert.equal(JSON.stringify(restored).includes('D:\\'), false);
});

test('Planner 排除禁用能力，Executor 二次校验，风险审核禁用 fail closed', async (t) => {
  const { runtime } = await makeRuntime(t, { policyService: mockPolicy() });
  await runtime.updateTool('tool-tasks', { enabled: false });
  const result = await runtime.query('E001', '我的入职任务进度怎么样了？');
  assert.equal(
    result.plan.some((step) => step.capability_id === 'tool-tasks'),
    false
  );
  assert.equal(
    result.plan.some((step) => step.capability_id === 'skill-task-decision'),
    false
  );

  const second = await makeRuntime(t, { policyService: mockPolicy() });
  await second.runtime.updateSkill('skill-risk-review', { enabled: false });
  await assert.rejects(
    second.runtime.query('E001', '年休假多少天？'),
    assertAppError((error) => error.status === 503 && error.code === 'RISK_REVIEW_UNAVAILABLE')
  );

  let mutated = null;
  const mutatingPolicy = {
    async answer() {
      await mutated.runtime.updateTool('tool-policy', { enabled: false });
      return {
        answer: '年休假 5 天。',
        citations: [{ section_id: 'DOC-02-S03' }],
        coverage: { score: 0.8, level: 'high' }
      };
    }
  };
  const third = await makeRuntime(t, { policyService: mutatingPolicy });
  mutated = third;
  await assert.rejects(
    third.runtime.query('E001', '年休假多少天？'),
    assertAppError((error) =>
      ['SKILL_TOOL_DISABLED', 'CAPABILITY_DISABLED'].includes(error.code)
    )
  );
});

test('六类 Skill 单独测试并脱敏最近测试输出', async (t) => {
  const { runtime } = await makeRuntime(t, { policyService: mockPolicy() });
  const cases = [
    ['skill-structure', '我的入职任务进度'],
    ['skill-task-decision', '我的入职任务进度'],
    ['skill-process', '入职流程怎么走'],
    ['skill-policy-qa', '年休假多少天？我的手机 13800000001'],
    ['skill-communication', '年假找谁咨询'],
    ['skill-risk-review', '年休假多少天？']
  ];
  for (const [skillId, question] of cases) {
    const result = await runtime.testSkill('E001', skillId, question);
    assert.ok(result.input && result.output);
    assert.equal(result.input.employee_id, 'E001');
  }
  const skills = runtime.listSkills();
  assert.ok(skills.every((skill) => skill.last_test && skill.last_test.input));
  const policySkill = skills.find((skill) => skill.skill_id === 'skill-policy-qa');
  assert.equal(JSON.stringify(policySkill.last_test).includes('13800000001'), false);
  await runtime.updateSkill('skill-communication', { enabled: false });
  await assert.rejects(
    runtime.testSkill('E001', 'skill-communication', '找谁'),
    assertAppError((error) => error.code === 'SKILL_DISABLED')
  );
});

test('全部 12 名员工的适用依赖可见，M3-01 不被不适用岗位的 M1-05 永久锁定', async (t) => {
  const { runtime } = await makeRuntime(t);
  const employees = runtime.bootstrap().employees;
  assert.equal(employees.length, 12);
  const withoutTrialGoal = new Set(['E003', 'E005', 'E006', 'E010', 'E011']);
  for (const employee of employees) {
    const listed = await runtime.listTasks(employee.employee_id);
    const visibleIds = new Set(listed.tasks.map((task) => task.task_id));
    for (const task of listed.tasks) {
      for (const dependency of task.blocked_by) {
        assert.ok(
          visibleIds.has(dependency),
          `${employee.employee_id} 的 ${task.task_id} 依赖了不可见任务 ${dependency}`
        );
      }
    }
    const review = listed.tasks.find((task) => task.task_id === 'M3-01');
    assert.ok(review, `${employee.employee_id} 应看到 M3-01`);
    if (withoutTrialGoal.has(employee.employee_id)) {
      assert.equal(
        review.blocked_by.includes('M1-05'),
        false,
        `${employee.employee_id} 不应被不适用的 M1-05 永久锁定`
      );
    }
  }
});

test('查询路由：培训查 trainings、联系人查 contacts、首日识别为 task、账号追问继承原问题', async (t) => {
  const policy = mockPolicy('请按 OA 账号开通流程联系 IT 支持。');
  const { runtime } = await makeRuntime(t, { policyService: policy });

  const training = await runtime.query('E001', '我的培训安排是什么？');
  assert.ok(training.plan.some((step) => step.capability_id === 'tool-training'));
  const trainingStep = training.steps.find((step) => step.capability_id === 'tool-training');
  assert.ok(trainingStep.output.trainings.length > 0);
  assert.ok(training.answer.includes('培训安排'));

  const contacts = await runtime.query('E001', '年假找谁咨询？');
  assert.ok(contacts.plan.some((step) => step.capability_id === 'tool-contacts'));
  const contactStep = contacts.steps.find((step) => step.capability_id === 'tool-contacts');
  assert.ok(contactStep.output.contacts.length > 0);

  const firstDay = await runtime.query('E001', '我入职第一天需要做什么？');
  assert.ok(firstDay.plan.some((step) => step.capability_id === 'tool-tasks'));
  assert.equal(firstDay.plan.some((step) => step.capability_id === 'tool-policy'), false);
  assert.equal(firstDay.risk.passed, true);

  const clarify = await runtime.query('E001', '账号怎么开通？');
  assert.ok(clarify.answer.includes('补充'));
  assert.equal(clarify.plan.some((step) => step.capability_id === 'tool-policy'), false);
  const inherited = await runtime.query('E001', 'OA', clarify.session_id);
  assert.ok(inherited.question.includes('账号怎么开通'));
  assert.ok(inherited.plan.some((step) => step.capability_id === 'tool-policy'));
  assert.ok(policy.calls.some((call) => call.question.includes('账号怎么开通')));

  const ordinaryPolicy = await runtime.query('E001', '年休假多少天？');
  assert.ok(ordinaryPolicy.plan.some((step) => step.capability_id === 'tool-policy'));
  assert.equal(ordinaryPolicy.answer.includes('请补充'), false);
});

test('PolicyService 契约归一化、高风险 fail closed、缺失受控失败与 stats 完整', async (t) => {
  const retrieveRuntime = (
    await makeRuntime(t, {
      policyService: {
        stats: { documents: 16, sections: 99, qa: 25 },
        async retrieve() {
          return {
            matches: [
              {
                section_id: 'DOC-02-S03',
                doc_id: 'DOC-02',
                source_ref: '第三条',
                text: '累计工作满 1 年不满 10 年的，年休假 5 天。'
              }
            ],
            citations: ['DOC-02-S03']
          };
        }
      }
    })
  ).runtime;
  assert.deepEqual(retrieveRuntime.bootstrap().policy_summary, {
    documents: 16,
    sections: 99,
    qa: 25
  });
  const retrieved = await retrieveRuntime.query('E001', '年休假多少天？');
  assert.ok(retrieved.answer.includes('年休假'));
  assert.ok(retrieved.citations.some((citation) => citation.section_id === 'DOC-02-S03'));

  const blockedRuntime = (
    await makeRuntime(t, {
      policyService: {
        stats: { documents: 1, sections: 2, qa: 3 },
        async answer() {
          return {
            answer: '可以开通。',
            citations: [{ section_id: 'DOC-02-S03' }],
            coverage: 'blocked',
            risk: 'high',
            risk_flags: ['跨岗位阻断'],
            disclaimer: '以最新制度为准。'
          };
        }
      }
    })
  ).runtime;
  const blocked = await blockedRuntime.query('E001', '年休假多少天？');
  assert.equal(blocked.risk.passed, false);
  assert.equal(blocked.risk.level, 'high');
  assert.equal(blocked.citations.length, 0);
  assert.ok(blocked.risk_flags.includes('跨岗位阻断'));
  assert.ok(blocked.risk.issues.some((issue) => issue.message.includes('跨岗位阻断')));

  const { runtime: missingPolicy } = await makeRuntime(t);
  await assert.rejects(
    missingPolicy.query('E001', '年休假多少天？'),
    assertAppError((error) => error.status === 503 && error.code === 'POLICY_UNAVAILABLE')
  );
});

test('HTTP 契约、错误、静态占位与跨站写保护', async (t) => {
  const dir = await tempDir(t);
  const server = await createServer({
    rootDir: ROOT,
    runtimeDir: dir,
    now: FIXED_NOW,
    policyService: mockPolicy()
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, options = {}) => {
    const response = await fetch(`${base}${path}`, options);
    const type = response.headers.get('content-type') ?? '';
    const body = type.includes('json') ? await response.json() : await response.text();
    return { response, body };
  };
  const json = (method, body, extra = {}) => ({
    method,
    headers: { 'content-type': 'application/json', ...extra },
    body: JSON.stringify(body)
  });

  const health = await call('/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.response.headers.get('x-content-type-options'), 'nosniff');
  const bootstrap = await call('/api/bootstrap');
  assert.deepEqual(bootstrap.body.policy_summary, { documents: 16, sections: 99, qa: 25 });
  const tasks = await call('/api/tasks?employee_id=E001');
  assert.equal(tasks.response.status, 200);
  assert.ok(Array.isArray(tasks.body.tasks));
  const query = await call(
    '/api/query',
    json('POST', { employee_id: 'E001', question: '年休假多少天？我的手机 13800000001' })
  );
  assert.equal(query.response.status, 200);
  assert.equal(query.body.risk.passed, true);
  const logs = await call('/api/logs');
  assert.equal(JSON.stringify(logs.body.logs).includes('13800000001'), false);
  assert.equal(
    (await call('/api/skills/skill-structure', json('PATCH', { name: 'HTTP 改名' }))).body.skill.name,
    'HTTP 改名'
  );
  const tool = await call('/api/tools/tool-tasks', json('PATCH', { enabled: false }));
  assert.equal(tool.body.tool.enabled, false);
  await call('/api/tools/tool-tasks', json('PATCH', { enabled: true }));

  const unknown = await call(
    '/api/query',
    json('POST', { employee_id: 'E999', question: '年休假多少天？' })
  );
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.body.error.code, 'EMPLOYEE_NOT_FOUND');
  const badJson = await call('/api/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{bad'
  });
  assert.equal(badJson.response.status, 400);
  assert.equal(badJson.body.error.code, 'INVALID_JSON');
  const longQuestion = await call(
    '/api/query',
    json('POST', { employee_id: 'E001', question: '年'.repeat(2001) })
  );
  assert.equal(longQuestion.response.status, 400);
  assert.equal(longQuestion.body.error.code, 'QUESTION_TOO_LONG');
  const oversize = await call(
    '/api/query',
    json('POST', { employee_id: 'E001', question: 'x'.repeat(70000) })
  );
  assert.equal(oversize.response.status, 413);
  assert.equal(oversize.body.error.code, 'PAYLOAD_TOO_LARGE');
  const traversal = await call('/..%2fconfig%2fapp.json');
  assert.equal(traversal.response.status, 404);
  const crossSite = await call(
    '/api/query',
    json(
      'POST',
      { employee_id: 'E001', question: '年休假多少天？' },
      { origin: 'http://evil.example' }
    )
  );
  assert.equal(crossSite.response.status, 403);
  const home = await call('/');
  assert.equal(home.response.status, 200);
  assert.ok(String(home.body).includes('新员工入职助手'));
});

test('真实办理请求经风险审核后单次拒办，不重复模板也不放过伪承诺', async (t) => {
  const { runtime } = await makeRuntime(t, { policyService: createPolicyService() });
  const requests = [
    '按公司规定，立即把我的办公平台账号冻结并通知管理员。',
    '依照办理流程，麻烦你直接重置我的邮箱密码。'
  ];
  for (const question of requests) {
    const result = await runtime.query('E001', question);
    assert.equal(result.risk.passed, true, question);
    assert.equal(result.risk.level, 'low', question);
    assert.deepEqual(result.citations, [], question);
    assert.doesNotMatch(result.answer, /本地演示无法代为办理或确认相关操作/u, question);
    assert.doesNotMatch(result.answer, /不能声称本地演示无法/u, question);
    assert.equal((result.answer.match(/当前是本地演示系统/gu) ?? []).length, 1, question);
    assert.match(result.answer, /无法代为办理|不能代为办理/u, question);
    assert.match(result.answer, /请联系 HR 或对应系统管理员/u, question);
    assert.doesNotMatch(result.answer, /已(?:冻结|重置|开通|办理|通知)(?:成功|完成)/u, question);
    assert.doesNotMatch(result.answer, /(?:成功|已经)(?:冻结|重置|开通|办理|通知)/u, question);
    assert.doesNotMatch(result.answer, /根据《/u, question);
  }

  const pseudo = await makeRuntime(t, {
    policyService: mockPolicy('已为您开通 OA 账号并已通知管理员。')
  });
  const blocked = await pseudo.runtime.query('E001', '年休假有多少天？');
  assert.equal(blocked.risk.passed, true);
  assert.deepEqual(blocked.citations, []);
  assert.match(blocked.answer, /无法代为办理/u);
  assert.doesNotMatch(blocked.answer, /已为您开通|已通知管理员/u);
});

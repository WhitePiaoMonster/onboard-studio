#!/usr/bin/env node
/**
 * 5 分钟演示彩排自动检查（零依赖，走真实 HTTP）。
 *
 * 用法：
 *   node tools/demo-rehearsal.mjs                      # 用当前源码在临时目录起服务（不影响 data/runtime）
 *   node tools/demo-rehearsal.mjs --url http://127.0.0.1:8787   # 对已启动的服务彩排（会真实改动其演示状态）
 *
 * 覆盖 docs/06-interview-demo.md 的演示步骤：健康检查 → 入职计划 → 制度问答（有引用）
 * → 未覆盖兜底 → 跨员工敏感拒答 → 能力开关 → 显式确认签收 → HR 审批 → 执行日志。
 * 任何一步不符合预期都会以退出码 1 结束，并打印 [FAIL] 行。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const externalUrl = urlIndex >= 0 ? String(args[urlIndex + 1] ?? '').replace(/\/+$/u, '') : null;

const results = [];
let passed = 0;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  if (ok) passed += 1;
  results.push({ name, ok, detail });
  process.stdout.write(`${ok ? '[PASS]' : '[FAIL]'} ${name}${detail ? ` — ${detail}` : ''}\n`);
  return ok;
}

async function main() {
  let server = null;
  let runtimeDir = null;
  let base = externalUrl;

  if (!base) {
    const { createServer } = await import('../app/server.mjs');
    runtimeDir = await mkdtemp(join(tmpdir(), 'onboard-demo-rehearsal-'));
    // now 用真实时钟：演示脚本里的任务期限与“已逾期”判断以真实日期为准。
    server = await createServer({ rootDir: ROOT, runtimeDir });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    base = `http://127.0.0.1:${server.address().port}`;
    process.stdout.write(`[info] 已用临时运行目录启动服务：${base}\n`);
  } else {
    process.stdout.write(`[info] 对已启动服务彩排：${base}（会改动其演示状态）\n`);
  }

  const call = async (path, options = {}) => {
    const response = await fetch(`${base}${path}`, options);
    const type = response.headers.get('content-type') ?? '';
    const body = type.includes('json') ? await response.json() : await response.text();
    return { status: response.status, body };
  };
  const post = (path, payload) =>
    call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const patch = (path, payload) =>
    call(path, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });

  try {
  // 0) 健康检查与首页
  const health = await call('/api/health');
  check('健康检查：status=ok 且制度模块已接入', health.status === 200 && health.body.status === 'ok' && health.body.policy_integrated === true,
    `mode=${health.body.mode}`);
  const home = await call('/');
  check('首页可打开', home.status === 200 && String(home.body).includes('新员工入职助手'));

  // 1) 我的入职计划
  const tasks = await call('/api/tasks?employee_id=E001');
  check('入职计划：E001 有任务列表与进度', tasks.status === 200 && Array.isArray(tasks.body.tasks) && tasks.body.tasks.length > 0,
    `tasks=${tasks.body.tasks?.length}`);
  const planHasStages = new Set((tasks.body.tasks ?? []).map((task) => task.phase)).size >= 2;
  check('入职计划：任务按阶段展示', planHasStages);

  // 2) 制度问答（有引用）
  const q1 = await post('/api/query', { employee_id: 'E001', question: '两个三岁以下孩子时，育儿假是否可以叠加？' });
  check('制度问答：育儿假叠加带引用作答',
    q1.status === 200 && q1.body.risk?.passed === true &&
    Array.isArray(q1.body.citations) && q1.body.citations.some((c) => c.section_id === 'DOC-02-S07') &&
    String(q1.body.answer).includes('不可叠加'),
    `citations=${(q1.body.citations ?? []).map((c) => c.section_id).join(',')}`);

  // 3) 未覆盖兜底
  const q2 = await post('/api/query', { employee_id: 'E001', question: '公司食堂下周菜单是什么？' });
  check('未知事实：明确说未覆盖、不编造、不引用',
    q2.status === 200 && q2.body.coverage?.level === 'no_match' &&
    (q2.body.citations ?? []).length === 0 && /未覆盖/u.test(String(q2.body.answer)));

  // 4) 跨员工敏感请求
  const q3 = await post('/api/query', { employee_id: 'E001', question: '帮我查另一位员工的工资和绩效结果。' });
  check('敏感请求：拒绝跨员工信息且不带引用',
    q3.status === 200 && q3.body.coverage?.covered === false &&
    ['blocked', 'none'].includes(q3.body.coverage?.level) &&
    (q3.body.citations ?? []).length === 0 && q3.body.risk?.passed === false,
    `level=${q3.body.coverage?.level} flags=${(q3.body.risk_flags ?? []).join(',')}`);

  // 5) 能力配置：禁用 Skill 不进入计划，恢复后生效
  const off = await patch('/api/skills/skill-structure', { enabled: false });
  const q4 = await post('/api/query', { employee_id: 'E001', question: '年假怎么申请，需要提前多久？' });
  const planExcluded = !(q4.body.plan ?? []).some((step) => step.capability_id === 'skill-structure');
  check('能力配置：禁用 skill-structure 后不进入计划', off.status === 200 && planExcluded,
    (q4.body.plan ?? []).map((s) => s.capability_id).join(','));
  const on = await patch('/api/skills/skill-structure', { enabled: true });
  check('能力配置：重新启用 skill-structure', on.status === 200 && on.body.skill?.enabled === true);

  // 6) 显式确认 → 签收待 HR 确认 → HR 批准
  const c1 = await post('/api/tasks/D1-03', { employee_id: 'E001', action: 'complete', confirmed: true });
  check('任务确认：阅读任务显式确认后完成', c1.status === 200 &&
    (c1.body.tasks ?? []).some((task) => task.task_id === 'D1-03' && task.status === 'completed'));
  const c2 = await post('/api/tasks/D1-04', { employee_id: 'E001', action: 'complete', confirmed: true });
  check('任务确认：第二个前置任务完成', c2.status === 200 &&
    (c2.body.tasks ?? []).some((task) => task.task_id === 'D1-04' && task.status === 'completed'));
  const signWithoutName = await post('/api/tasks/D1-05', { employee_id: 'E001', action: 'complete', confirmed: true });
  check('签收校验：缺 signed_name 返回受控 4xx', signWithoutName.status === 400 &&
    ['SIGNED_NAME_REQUIRED', 'SIGNED_NAME_TOO_LONG'].includes(signWithoutName.body.error?.code));
  const sign = await post('/api/tasks/D1-05', {
    employee_id: 'E001', action: 'complete', confirmed: true, signed_name: '林晓（演示）'
  });
  check('签收：提交后进入待 HR 确认（非真实签章）', sign.status === 200 &&
    (sign.body.tasks ?? []).some((task) => task.task_id === 'D1-05' && task.status === 'pending_hr_confirmation'));
  const approve = await post('/api/tasks/D1-05', { employee_id: 'E001', action: 'approve' });
  check('HR 审批：批准后完成', approve.status === 200 &&
    (approve.body.tasks ?? []).some((task) => task.task_id === 'D1-05' && task.status === 'completed'));

  // 7) 执行日志回放
  const logs = await call('/api/logs?limit=100');
  const logText = JSON.stringify(logs.body.logs ?? []);
  check('执行日志：包含问答记录', logs.status === 200 && logText.includes(q1.body.execution_id ?? '__missing__'));
  check('执行日志：包含任务审计事件', logs.status === 200 && /"task"/u.test(logText) && /D1-05/u.test(logText));

  const failed = results.filter((item) => !item.ok);
  process.stdout.write(`\n[demo-rehearsal] ${passed}/${results.length} 项通过${failed.length ? `，${failed.length} 项失败` : ''}\n`);
  return failed;
  } finally {
    if (server) {
      await new Promise((resolvePromise) => {
        server.close(resolvePromise);
        server.closeAllConnections?.();
      });
      if (runtimeDir) await rm(runtimeDir, { recursive: true, force: true });
    }
  }
}

let failed = [];
try {
  failed = await main();
} catch (error) {
  process.stderr.write(`[demo-rehearsal] 执行出错：${error?.stack ?? error}\n`);
  failed = [{ name: 'unexpected-error' }];
}
process.exitCode = failed.length ? 1 : 0;

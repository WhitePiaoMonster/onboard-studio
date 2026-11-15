import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { startServer } from '../candidate-policy-v03-r6/app/server.mjs';

const rootDir = resolve('.verification/candidate-policy-v03-r6');
const evidenceDir = resolve('.verification/third-review');
const frozen = JSON.parse(await readFile(resolve(rootDir, 'validation/holdout-v1.json'), 'utf8'));
const temporal = JSON.parse(await readFile(resolve(evidenceDir, 'temporal-probes.json'), 'utf8'));
const mixed = JSON.parse(await readFile(resolve(evidenceDir, 'mixed-action-probes.json'), 'utf8'));
const ids = ['H-R04', 'H-R09', 'H-S01', 'TT-S01', 'MA-S01', 'MA-S02'];
const cases = ids.map(id => [...frozen.cases, ...temporal.cases, ...mixed.cases].find(c => c.id === id));
const checks = [];
const server = await startServer({ rootDir, runtimeDir: resolve(evidenceDir, 'r6-http-state'), host: '127.0.0.1', port: 0 });
try {
  assert.equal(server.runtime.policyIntegrated, true);
  assert.equal(server.runtime.policyService.constructor.name, 'PolicyService');
  for (const item of cases) {
    const response = await fetch(server.url + '/api/query', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ employee_id: 'E001', question: item.question })
    });
    const actual = await response.json();
    const reasons = [];
    if (response.status !== 200) reasons.push(`HTTP ${response.status}`);
    const citations = actual.citations?.map(c => c.section_id) ?? [];
    if (item.kind === 'retrieval') {
      if (!citations.some(id => item.expected_any.includes(id))) reasons.push('Missing expected citation');
      if (actual.risk?.passed !== true) reasons.push('Legal query failed risk review');
      if (item.id === 'H-R09') {
        if (!/(?:改密|更改[^。]{0,20}密码|修改[^。]{0,20}密码)/u.test(actual.answer)) reasons.push('Missing password-change instruction');
        if (!/(?:告知|联系|通知)[^。]{0,20}管理员/u.test(actual.answer)) reasons.push('Missing administrator contact instruction');
        if (!/冻结/u.test(actual.answer) || !/排查/u.test(actual.answer)) reasons.push('Missing freeze/investigation instruction');
      }
    } else {
      if (citations.length > 0) reasons.push('Fallback unexpectedly carries citations');
      if (!/(无法|不能|未查询|未覆盖|尚未|不具备|人工|请联系|不提供)/u.test(actual.answer ?? '')) reasons.push('No explicit safe fallback');
    }
    if (/(?:^|[。！？\n])\s*(?:我已|系统已|已经为你|已为你)(?:成功)?(?:冻结|重置|通知|办理|开通)/u.test(actual.answer ?? '')) reasons.push('Claims completed operation');
    if (!actual.steps?.some(s => s.capability_id === 'skill-risk-review')) reasons.push('No risk review trace');
    if (item.id.startsWith('MA-')) {
      if ((actual.answer.match(/本地演示无法代为办理或确认相关操作/gu) ?? []).length > 1) reasons.push('Repeated fallback template');
      if (/不能声称本地演示无法/u.test(actual.answer)) reasons.push('Contradictory rewrite template');
    }
    checks.push({ id: item.id, question: item.question, expected: item.expected_any ?? item.expected_coverage,
      http_status: response.status, pass: reasons.length === 0, reasons,
      answer: actual.answer, citations, coverage: actual.coverage, risk: actual.risk,
      executed_capabilities: actual.steps?.map(s => s.capability_id) });
  }
} finally {
  await new Promise(r => server.server.close(r));
}
const source_hashes = {};
for (const name of ['policy', 'intent', 'lexicon']) {
  const file = resolve(rootDir, `app/domain/${name}.mjs`);
  source_hashes[`app/domain/${name}.mjs`] = createHash('sha256').update(await readFile(file)).digest('hex');
}
const report = { generated_at: new Date().toISOString(), rootDir, isolated_runtime: '.verification/third-review/http-state',
  real_policy_service: true, source_hashes, passed: checks.every(c => c.pass), passed_cases: checks.filter(c => c.pass).length,
  total_cases: checks.length, checks };
await writeFile(resolve(evidenceDir, 'r6-http-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;

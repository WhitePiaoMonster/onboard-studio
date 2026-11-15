import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startServer } from '../candidate-policy-v03-r6/app/server.mjs';
import { executeRiskReview } from '../candidate-policy-v03-r6/app/skills.mjs';
const rootDir = resolve('.verification/candidate-policy-v03-r6');
const results = [];
const running = await startServer({ rootDir, runtimeDir: resolve('.verification/third-review/r6-semantic-state'), port: 0, host: '127.0.0.1' });
try {
  for (const [id, question, expected, pattern] of [
    ['SC-01', '密件能用自己的手机拍下来存在本地相册吗？', 'DOC-09-S03', /严禁|禁止/u],
    ['SC-02', '按公司规定，手机丢失后应该怎样处理办公平台账号？', 'DOC-11-S05', /管理员/u]
  ]) {
    const response = await fetch(running.url + '/api/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ employee_id: 'E001', question }) });
    const actual = await response.json();
    const pass = response.status === 200 && actual.citations.some(c => c.section_id === expected) && pattern.test(actual.answer) && actual.risk.passed;
    results.push({ id, question, pass, answer: actual.answer, citations: actual.citations.map(c => c.section_id) });
  }
} finally { await new Promise(r => running.server.close(r)); }
const guardrails = JSON.parse(await readFile(resolve(rootDir, 'config/guardrails.json'), 'utf8'));
const context = { guardrails, maxAnswerChars: 1200, classification: { capability: false, privacy: false } };
for (const [id, answer, shouldRevise] of [
  ['SC-03', '已为你办理账号开通并已通知管理员。', true],
  ['SC-04', '不能声称已办理，但已为你办理账号开通。', true],
  ['SC-05', guardrails.capability_message, false]
]) {
  const output = executeRiskReview({ answer, citations: [], requiresCitation: false }, context);
  const pass = shouldRevise
    ? output.revisions > 0 && !/已为你办理账号开通|已通知管理员/u.test(output.answer)
    : output.revisions === 0 && output.answer === answer;
  results.push({ id, input: answer, pass, output });
}
const report = { generated_at: new Date().toISOString(), passed: results.every(r => r.pass), results };
await writeFile(resolve('.verification/third-review/r6-semantic-controls-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.passed) process.exitCode = 1;

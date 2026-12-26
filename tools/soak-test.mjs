#!/usr/bin/env node
/**
 * 稳定性复验：连续 N 次运行自动化测试，记录每次的通过/失败与耗时，
 * 用于回应“间歇失败”类问题（见 docs/24-stability-soak.md）。
 *
 * 用法：
 *   node tools/soak-test.mjs            # 默认连续 5 次
 *   node tools/soak-test.mjs 10         # 连续 10 次
 *   node tools/soak-test.mjs 10 --report build/soak/report.json
 *
 * 不引入任何第三方依赖；测试失败不会中断后续轮次，最后以非零退出码报告。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const runsArg = args.find((value) => /^\d+$/u.test(value));
const runs = Math.max(1, Math.min(50, Number(runsArg ?? 5)));
const reportIndex = args.indexOf('--report');
const reportPath =
  reportIndex >= 0 && args[reportIndex + 1]
    ? resolve(ROOT, args[reportIndex + 1])
    : join(ROOT, 'build', 'soak', 'report.json');

const testFiles = readdirSync(join(ROOT, 'tests'))
  .filter((file) => file.endsWith('.test.mjs'))
  .sort()
  .map((file) => join('tests', file));

function parseCount(output, label) {
  const match = output.match(new RegExp(`^# ${label} (\\d+)$`, 'mu'));
  return match ? Number(match[1]) : null;
}

const results = [];
for (let run = 1; run <= runs; run += 1) {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const child = spawnSync(process.execPath, ['--test', ...testFiles], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  const durationMs = Date.now() - started;
  const output = `${child.stdout ?? ''}\n${child.stderr ?? ''}`;
  const tests = parseCount(output, 'tests');
  const pass = parseCount(output, 'pass');
  const fail = parseCount(output, 'fail');
  const ok = child.status === 0 && fail === 0;
  results.push({ run, ok, exit_code: child.status, tests, pass, fail, duration_ms: durationMs, started_at: startedAt });
  process.stdout.write(
    `[soak] run ${run}/${runs}: ${ok ? 'PASS' : 'FAIL'} tests=${tests} pass=${pass} fail=${fail} ${durationMs}ms\n`
  );
}

const summary = {
  generated_at: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  runs,
  passed_runs: results.filter((item) => item.ok).length,
  failed_runs: results.filter((item) => !item.ok).length,
  all_passed: results.every((item) => item.ok),
  results
};

mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
process.stdout.write(
  `[soak] ${summary.passed_runs}/${summary.runs} 轮通过，报告 ${reportPath}\n`
);
if (!summary.all_passed) process.exitCode = 1;

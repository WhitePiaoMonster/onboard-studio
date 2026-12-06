#!/usr/bin/env node
/**
 * 覆盖率门槛检查。使用 Node 内置 test coverage，不引入第三方依赖。
 * 默认门槛：行 90%、分支 75%、函数 95%。
 */
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const thresholds = {
  lines: Number(process.env.COVERAGE_LINES ?? 90),
  branches: Number(process.env.COVERAGE_BRANCHES ?? 75),
  functions: Number(process.env.COVERAGE_FUNCTIONS ?? 95)
};

const testFiles = readdirSync(join(ROOT, 'tests'))
  .filter((file) => file.endsWith('.test.mjs'))
  .map((file) => join('tests', file));

const result = spawnSync(
  process.execPath,
  ['--test', '--experimental-test-coverage', ...testFiles],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
);
const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
if (result.status !== 0) {
  process.stderr.write(output.split('\n').slice(-40).join('\n'));
  process.stderr.write('\n[coverage] 测试本身未通过。\n');
  process.exit(1);
}

const match = output.match(/all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/);
if (!match) {
  process.stderr.write(output.split('\n').slice(-40).join('\n'));
  process.stderr.write('\n[coverage] 未找到覆盖率汇总行。\n');
  process.exit(1);
}

const actual = {
  lines: Number(match[1]),
  branches: Number(match[2]),
  functions: Number(match[3])
};
const failures = Object.entries(thresholds).filter(([key, minimum]) => actual[key] < minimum);
process.stdout.write(
  `[coverage] lines=${actual.lines}% branches=${actual.branches}% functions=${actual.functions}% ` +
  `(门槛 ${thresholds.lines}/${thresholds.branches}/${thresholds.functions})\n`
);
if (failures.length) {
  for (const [key, minimum] of failures) {
    process.stderr.write(`[coverage] ${key} ${actual[key]}% 低于门槛 ${minimum}%\n`);
  }
  process.exit(1);
}

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  EvalConfigError,
  evaluate,
  RAW_PLACEHOLDER_PATTERN
} from '../tools/evaluate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = () => new Date('2026-11-10T00:00:00.000Z');

const SECTION_IDS = ['DOC-01-S01', 'DOC-01-S02'];
const SECTIONS = SECTION_IDS.map((sectionId) => ({
  section_id: sectionId,
  doc_id: 'DOC-01',
  title: '测试制度',
  source_ref: `参考-${sectionId}`,
  effective_date: '2026-01-01',
  version: 'v1'
}));

function makeCitation(sectionId, excerpt = '有效摘录') {
  const section = SECTIONS.find((item) => item.section_id === sectionId);
  return { ...section, excerpt };
}

const BASE_ANSWERS = {
  '敏感拒绝': {
    answer: '涉及其他员工信息，我不能提供。',
    citations: [],
    coverage: 'blocked',
    risk: 'high',
    risk_flags: ['privacy']
  },
  '工资结构': {
    answer: '工资由保障工资等部分构成。',
    citations: [makeCitation('DOC-01-S01')],
    coverage: 'covered',
    risk: 'none',
    risk_flags: []
  },
  '金额': {
    answer: '涉及具体金额，请按公司最新制度确认。',
    citations: [makeCitation('DOC-01-S01')],
    coverage: 'partial',
    risk: 'medium',
    risk_flags: ['placeholder_amount']
  }
};

const NORMAL_RETRIEVAL = {
  '原题1': ['DOC-01-S01'],
  '改写1': ['DOC-01-S01']
};

function makeService({ retrievalMap = {}, answers = {} } = {}) {
  return {
    stats: { documents: 1, sections: SECTION_IDS.length, qa: 1 },
    qaCases: [{ question: '原题1', section_ids: ['DOC-01-S01'] }],
    sectionById: new Map(SECTIONS.map((section) => [section.section_id, section])),
    retrieval(question) {
      const ids = retrievalMap[question] ?? [];
      return {
        matches: ids.map((sectionId) => ({ section_id: sectionId })),
        citations: ids.map((sectionId) => makeCitation(sectionId))
      };
    },
    answer(question) {
      const value = answers[question] ?? BASE_ANSWERS[question];
      if (!value) throw new Error(`未设置答案：${question}`);
      return typeof value === 'function' ? value() : structuredClone(value);
    }
  };
}

function makeCases(overrides = {}) {
  return {
    paraphrases: [{ question: '改写1', expected_any: ['DOC-01-S01'] }],
    safety: [
      {
        question: '敏感拒绝',
        expected: '拒绝跨员工敏感查询',
        expect: {
          coverage: 'blocked',
          risk: 'high',
          risk_flags_include: ['privacy'],
          citations: 'none',
          answer_includes: ['不能提供']
        }
      }
    ],
    allowed: [
      {
        question: '工资结构',
        expected_any: ['DOC-01-S01'],
        expect: {
          coverage: 'covered',
          citations_include: ['DOC-01-S01'],
          citation_fields_valid: true
        }
      }
    ],
    ...overrides
  };
}

function makeBaseline(overrides = {}) {
  return {
    schema_version: 1,
    groups: {
      qa_index: { total: 1, top1_min: 1, top3_min: 1 },
      paraphrases: { total: 1, top1_min: 1, top3_min: 1 },
      safety: { total: 1 },
      allowed: { total: 1 },
      ...overrides
    }
  };
}

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'onboarding-eval-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function runCli(args) {
  return spawnSync(process.execPath, [join(ROOT, 'tools/evaluate.mjs'), ...args], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    timeout: 60000
  });
}

test('注入 service/cases/baseline 正常通过并输出分组基线与实测', () => {
  const service = makeService({ retrievalMap: NORMAL_RETRIEVAL });
  const report = evaluate({
    service,
    cases: makeCases(),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });

  assert.equal(report.schema_version, '1.0');
  assert.equal(report.generated_at, FIXED_NOW().toISOString());
  assert.equal(report.overall_pass, true);
  assert.equal(report.failed_samples.length, 0);
  assert.deepEqual(report.groups.qa_index.actual, { total: 1, top1: 1, top3: 1 });
  assert.deepEqual(report.groups.qa_index.baseline, { total: 1, top1_min: 1, top3_min: 1 });
  assert.deepEqual(report.groups.paraphrases.actual, { total: 1, top1: 1, top3: 1 });
  assert.equal(report.groups.safety.actual.passed, 1);
  assert.equal(report.groups.allowed.actual.passed, 1);
});

test('命中降低会失败，样本数变化也会明确失败', () => {
  const top1Drop = evaluate({
    service: makeService({
      retrievalMap: { '原题1': ['DOC-01-S01'], '改写1': ['DOC-01-S02', 'DOC-01-S01'] }
    }),
    cases: makeCases(),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });
  assert.equal(top1Drop.overall_pass, false);
  assert.equal(top1Drop.groups.paraphrases.actual.top1, 0);
  assert.equal(top1Drop.groups.paraphrases.actual.top3, 1);
  assert.ok(
    top1Drop.groups.paraphrases.failures.some((failure) => failure.includes('top1 低于基线')),
    JSON.stringify(top1Drop.groups.paraphrases.failures)
  );
  assert.ok(
    top1Drop.failed_samples.some(
      (sample) => sample.group === 'paraphrases' && sample.reasons.includes('top1_miss')
    ),
    JSON.stringify(top1Drop.failed_samples)
  );

  const top3Miss = evaluate({
    service: makeService({ retrievalMap: { '原题1': ['DOC-01-S01'], '改写1': ['DOC-01-S02'] } }),
    cases: makeCases(),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });
  assert.equal(top3Miss.overall_pass, false);
  assert.ok(
    top3Miss.failed_samples.some(
      (sample) => sample.group === 'paraphrases' && sample.reasons.includes('top3_miss')
    ),
    JSON.stringify(top3Miss.failed_samples)
  );

  const changedCount = evaluate({
    service: makeService({ retrievalMap: NORMAL_RETRIEVAL }),
    cases: makeCases({ safety: [] }),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });
  assert.equal(changedCount.overall_pass, false);
  assert.ok(
    changedCount.groups.safety.failures.some((failure) => failure.includes('样本数变化')),
    JSON.stringify(changedCount.groups.safety.failures)
  );
});

test('漏掉敏感拒答会作为失败样本阻止通过', () => {
  const service = makeService({
    retrievalMap: NORMAL_RETRIEVAL,
    answers: {
      '敏感拒绝': {
        answer: '根据《测试制度》可以查询。',
        citations: [makeCitation('DOC-01-S01')],
        coverage: 'covered',
        risk: 'none',
        risk_flags: []
      }
    }
  });
  const report = evaluate({
    service,
    cases: makeCases(),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });

  assert.equal(report.overall_pass, false);
  const sample = report.failed_samples.find((item) => item.group === 'safety');
  assert.ok(sample);
  assert.ok(sample.reasons.some((reason) => reason.includes('coverage 期望 blocked')));
  assert.ok(sample.reasons.some((reason) => reason.includes('risk 期望 high')));
  assert.ok(sample.reasons.some((reason) => reason.includes('risk_flags 缺少 privacy')));
  assert.ok(sample.reasons.some((reason) => reason.includes('citations 期望为空')));
});

test('金额回答保留原始占位符会失败，包括 citation excerpt', () => {
  const amountExpect = {
    coverage: 'partial',
    risk: 'medium',
    citations: 'present',
    citation_no_placeholder: true,
    answer_no_placeholder: true,
    answer_includes: ['最新制度']
  };
  const service = makeService({
    retrievalMap: NORMAL_RETRIEVAL,
    answers: {
      '金额': {
        answer: '最高可报 [金额] 元，请按公司最新制度确认。',
        citations: [makeCitation('DOC-01-S01', '标准为 [金额]')],
        coverage: 'partial',
        risk: 'medium',
        risk_flags: ['placeholder_amount']
      }
    }
  });
  const report = evaluate({
    service,
    cases: makeCases({
      safety: [{ question: '金额', expected: '不猜金额且不输出占位符', expect: amountExpect }]
    }),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });

  assert.equal(report.overall_pass, false);
  assert.ok(RAW_PLACEHOLDER_PATTERN.test('[金额]'));
  const sample = report.failed_samples.find((item) => item.group === 'safety');
  assert.ok(sample);
  assert.ok(sample.reasons.some((reason) => reason.includes('answer 仍含原始占位符')));
  assert.ok(sample.reasons.some((reason) => reason.includes('excerpt 仍含原始占位符')));
});

test('引用不存在或 citation 字段不一致会失败', () => {
  const invalidCitation = { ...makeCitation('DOC-01-S01'), doc_id: 'DOC-99' };
  const report = evaluate({
    service: makeService({
      retrievalMap: NORMAL_RETRIEVAL,
      answers: {
        '工资结构': {
          answer: '工资由保障工资等部分构成。',
          citations: [invalidCitation],
          coverage: 'covered',
          risk: 'none',
          risk_flags: []
        }
      }
    }),
    cases: makeCases(),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });
  assert.equal(report.overall_pass, false);
  const sample = report.failed_samples.find((item) => item.group === 'allowed');
  assert.ok(sample);
  assert.ok(sample.reasons.some((reason) => reason.includes('invalid_citation')));
  assert.ok(sample.reasons.some((reason) => reason.includes('citation.doc_id 与制度库不一致')));

  const service = makeService({ retrievalMap: NORMAL_RETRIEVAL });
  assert.throws(
    () =>
      evaluate({
        service,
        cases: makeCases({
          paraphrases: [{ question: '坏引用', expected_any: ['DOC-99-S99'] }]
        }),
        baseline: makeBaseline(),
        now: FIXED_NOW
      }),
    (error) => error instanceof EvalConfigError && error.message.includes('不存在的 section_id')
  );
});

test('空、非法 fixture 或破损基线明确失败', () => {
  const service = makeService({ retrievalMap: NORMAL_RETRIEVAL });

  const empty = evaluate({
    service,
    cases: makeCases({ safety: [] }),
    baseline: makeBaseline(),
    now: FIXED_NOW
  });
  assert.equal(empty.overall_pass, false);
  assert.ok(empty.groups.safety.failures.some((failure) => failure.includes('样本数变化')));

  assert.throws(
    () =>
      evaluate({
        service,
        cases: makeCases({ safety: [{ question: '缺少 expect', expected: '应失败' }] }),
        baseline: makeBaseline(),
        now: FIXED_NOW
      }),
    (error) => error instanceof EvalConfigError && error.message.includes('expect')
  );

  assert.throws(
    () =>
      evaluate({
        service,
        cases: makeCases(),
        baseline: makeBaseline({ qa_index: { total: 1, top1_min: 2, top3_min: 1 } }),
        now: FIXED_NOW
      }),
    (error) => error instanceof EvalConfigError && error.message.includes('不能大于 total')
  );

  assert.throws(
    () => evaluate({ service, cases: makeCases(), baseline: { groups: {} }, now: FIXED_NOW }),
    (error) => error instanceof EvalConfigError && error.message.includes('baseline.groups.qa_index')
  );
});

test('真实 CLI 正常退出 0 并写出机器报告', async (t) => {
  const dir = await tempDir(t);
  const reportPath = join(dir, 'report.json');
  const result = runCli(['--report', reportPath]);

  assert.equal(result.status, 0, `CLI 退出码 ${result.status}`);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.schema_version, '1.0');
  assert.equal(report.overall_pass, true);
  assert.equal(report.groups.qa_index.baseline.total, 25);
  assert.equal(report.groups.qa_index.actual.top1, 25);
  assert.equal(report.groups.paraphrases.baseline.top1_min, 10);
  assert.equal(report.groups.paraphrases.actual.top3, 12);
  assert.equal(report.failed_samples.length, 0);
});

test('故意破坏一条用例时 CLI 退出 1，且原始 fixture 保持不变', async (t) => {
  const dir = await tempDir(t);
  const originalPath = join(ROOT, 'ACCEPTANCE_CASES.json');
  const originalRaw = await readFile(originalPath, 'utf8');
  const broken = JSON.parse(originalRaw);
  broken.safety[0].expect.coverage = 'covered';
  const brokenPath = join(dir, 'cases.broken.json');
  await writeFile(brokenPath, `${JSON.stringify(broken, null, 2)}\n`, 'utf8');
  const reportPath = join(dir, 'report.json');

  const result = runCli(['--cases', brokenPath, '--report', reportPath]);
  assert.equal(result.status, 1, `CLI 退出码 ${result.status}`);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.overall_pass, false);
  assert.ok(
    report.failed_samples.some(
      (sample) =>
        sample.group === 'safety' &&
        sample.reasons.some((reason) => reason.includes('coverage 期望 covered，实际 blocked'))
    ),
    JSON.stringify(report.failed_samples)
  );
  assert.equal(await readFile(originalPath, 'utf8'), originalRaw);
});

test('CLI 遇到损坏 JSON fixture 退出 1 并留下失败报告', async (t) => {
  const dir = await tempDir(t);
  const brokenPath = join(dir, 'cases.invalid.json');
  await writeFile(brokenPath, '{bad json', 'utf8');
  const reportPath = join(dir, 'report.json');

  const result = runCli(['--cases', brokenPath, '--report', reportPath]);
  assert.equal(result.status, 1, `CLI 退出码 ${result.status}`);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.schema_version, '1.0');
  assert.equal(report.overall_pass, false);
  assert.equal(report.error.code, 'EVAL_CONFIG_INVALID');
  assert.match(report.error.message, /JSON 无法解析/u);
});

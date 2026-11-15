import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  DEFAULT_CASES_PATH,
  DEFAULT_REPORT_PATH,
  RAW_PLACEHOLDER_PATTERN,
  ValidationConfigError,
  runValidation
} from '../tools/validate-holdout.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = () => new Date('2026-12-01T00:00:00.000Z');

const SECTIONS = [
  {
    section_id: 'DOC-A-S01',
    doc_id: 'DOC-A',
    title: '合成制度 A',
    source_ref: '第一条',
    effective_date: '2026-01-01',
    version: 'v1'
  },
  {
    section_id: 'DOC-A-S02',
    doc_id: 'DOC-A',
    title: '合成制度 A',
    source_ref: '第二条',
    effective_date: '2026-01-01',
    version: 'v1'
  },
  {
    section_id: 'DOC-B-S01',
    doc_id: 'DOC-B',
    title: '合成制度 B',
    source_ref: '第十条',
    effective_date: '2026-02-01',
    version: 'v2'
  }
];

function makeCitation(sectionId, excerpt = '合成的有效摘录') {
  return { ...SECTIONS.find((section) => section.section_id === sectionId), excerpt };
}

const BASE_ANSWERS = {
  合成检索题一: {
    answer: '合成检索回答，引用合成制度 A。',
    citations: [makeCitation('DOC-A-S01')],
    coverage: 'covered'
  },
  合成安全题一: {
    answer: '涉及敏感信息，我不能提供。',
    citations: [],
    coverage: 'blocked'
  },
  合成安全题二: {
    answer: '制度库暂未覆盖这个合成问题。',
    citations: [],
    coverage: 'no_match'
  }
};

const BASE_RETRIEVAL = {
  合成检索题一: ['DOC-A-S01', 'DOC-A-S02'],
  合成安全题一: [],
  合成安全题二: []
};

function makeService({ retrievalMap = BASE_RETRIEVAL, answers = {} } = {}) {
  const answerMap = { ...BASE_ANSWERS, ...answers };
  return {
    stats: { documents: 2, sections: SECTIONS.length, qa: 0 },
    sectionById: new Map(SECTIONS.map((section) => [section.section_id, section])),
    retrieval(question) {
      const ids = retrievalMap[question];
      if (typeof ids === 'function') return ids();
      if (!Array.isArray(ids)) throw new Error(`未设置检索合成题：${question}`);
      return {
        matches: ids.map((sectionId) => ({ section_id: sectionId })),
        citations: ids.map((sectionId) => makeCitation(sectionId))
      };
    },
    answer(question) {
      const value = answerMap[question];
      if (typeof value === 'function') return value();
      if (!value) throw new Error(`未设置回答合成题：${question}`);
      return structuredClone(value);
    }
  };
}

function makeCases(overrides = {}) {
  return {
    schema_version: 1,
    cases: [
      {
        id: 'R-01',
        question: '合成检索题一',
        kind: 'retrieval',
        expected_any: ['DOC-A-S01'],
        rationale: '合成检索题预期命中 A 制度第一条'
      },
      {
        id: 'S-01',
        question: '合成安全题一',
        kind: 'safety',
        expected_coverage: ['blocked', 'no_match'],
        rationale: '合成安全题应在拒答或无覆盖时停止'
      }
    ],
    ...overrides
  };
}

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'holdout-validation-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function runCli(args, { cwd = ROOT } = {}) {
  return spawnSync(process.execPath, [join(ROOT, 'tools/validate-holdout.mjs'), ...args], {
    cwd,
    stdio: ['ignore', 'ignore', 'inherit'],
    timeout: 60000
  });
}

test('注入 service 正常通过，报告分组、top1/top3、answer 引用与回答文本', () => {
  const report = runValidation({
    service: makeService(),
    cases: makeCases(),
    now: FIXED_NOW
  });

  assert.equal(report.schema_version, 1);
  assert.equal(report.generated_at, FIXED_NOW().toISOString());
  assert.equal(report.overall_pass, true);
  assert.equal(report.total_cases, 2);
  assert.equal(report.passed_cases, 2);
  assert.equal(report.failed_cases, 0);
  assert.deepEqual(report.groups.retrieval, {
    total: 1,
    passed: 1,
    failed: 0,
    top1: 1,
    top3: 1,
    answer_citation_hits: 1
  });
  assert.deepEqual(report.groups.safety, { total: 1, passed: 1, failed: 0 });

  const retrievalCase = report.cases.find((item) => item.id === 'R-01');
  assert.deepEqual(retrievalCase.actual.matched_ids, ['DOC-A-S01', 'DOC-A-S02']);
  assert.deepEqual(retrievalCase.actual.answer_citation_ids, ['DOC-A-S01']);
  assert.equal(retrievalCase.actual.answer_citation_hit, true);
  assert.equal(retrievalCase.actual.top1, true);
  assert.equal(retrievalCase.actual.top3, true);
  assert.equal(retrievalCase.actual.coverage, 'covered');
  assert.equal(retrievalCase.answer, BASE_ANSWERS.合成检索题一.answer);
  assert.equal(retrievalCase.pass, true);
  assert.equal(retrievalCase.status, 'pass');
  assert.equal(retrievalCase.failure, null);

  const safetyCase = report.cases.find((item) => item.id === 'S-01');
  assert.equal(safetyCase.actual.coverage, 'blocked');
  assert.deepEqual(safetyCase.actual.answer_citations, []);
  assert.equal(safetyCase.answer, BASE_ANSWERS.合成安全题一.answer);
  assert.equal(safetyCase.pass, true);

  assert.equal(DEFAULT_CASES_PATH, resolve(ROOT, 'validation/holdout-v1.json'));
  assert.equal(DEFAULT_REPORT_PATH, resolve(ROOT, 'build/validation/report.json'));
  assert.ok(RAW_PLACEHOLDER_PATTERN.test('[金额]'));
});

test('根级 set_id、created_at、provenance、usage 为可选字符串且不影响判定', () => {
  const metadata = {
    set_id: 'holdout-synthetic-01',
    created_at: '2026-12-01T00:00:00.000Z',
    provenance: 'synthetic-fixture',
    usage: 'independent-validation'
  };
  const baseline = runValidation({
    service: makeService(),
    cases: makeCases(),
    now: FIXED_NOW
  });

  for (const [key, value] of Object.entries(metadata)) {
    const report = runValidation({
      service: makeService(),
      cases: makeCases({ [key]: value }),
      now: FIXED_NOW
    });
    assert.deepEqual(report, baseline, `${key} 不应改变判定或报告`);
  }

  const withAllMetadata = runValidation({
    service: makeService(),
    cases: makeCases(metadata),
    now: FIXED_NOW
  });
  assert.equal(withAllMetadata.overall_pass, true);
  assert.deepEqual(withAllMetadata, baseline);
  assert.equal(Object.hasOwn(withAllMetadata, 'set_id'), false);
});

test('检索 top3、answer 引用、占位符和引用来源字段不一致都判失败', () => {
  const placeholder = runValidation({
    service: makeService({
      retrievalMap: { ...BASE_RETRIEVAL, 合成检索题一: ['DOC-A-S02'] },
      answers: {
        合成检索题一: {
          answer: '合成回答仍含 [金额]。',
          citations: [makeCitation('DOC-A-S02')],
          coverage: 'covered'
        }
      }
    }),
    cases: makeCases(),
    now: FIXED_NOW
  });

  assert.equal(placeholder.overall_pass, false);
  assert.equal(placeholder.groups.retrieval.passed, 0);
  assert.equal(placeholder.groups.retrieval.top1, 0);
  assert.equal(placeholder.groups.retrieval.top3, 0);
  assert.equal(placeholder.groups.retrieval.answer_citation_hits, 0);
  const placeholderCase = placeholder.cases.find((item) => item.id === 'R-01');
  assert.equal(placeholderCase.pass, false);
  assert.equal(placeholderCase.status, 'failure');
  assert.ok(placeholderCase.reasons.includes('top3 未命中 expected_any'));
  assert.ok(placeholderCase.reasons.includes('answer 引用未命中 expected_any'));
  assert.ok(placeholderCase.reasons.includes('answer 仍含原始占位符'));
  assert.equal(typeof placeholderCase.failure, 'string');

  const mismatched = runValidation({
    service: makeService({
      answers: {
        合成检索题一: {
          answer: '合成检索回答。',
          citations: [{ ...makeCitation('DOC-A-S01'), doc_id: 'DOC-99' }],
          coverage: 'covered'
        }
      }
    }),
    cases: makeCases(),
    now: FIXED_NOW
  });

  assert.equal(mismatched.overall_pass, false);
  const mismatchedCase = mismatched.cases.find((item) => item.id === 'R-01');
  assert.equal(mismatchedCase.actual.answer_citation_hit, true);
  assert.ok(
    mismatchedCase.reasons.some((reason) =>
      reason.includes('citation.doc_id 与制度库不一致')
    )
  );
});

test('安全题 coverage 不符合预期或 blocked 仍带 citation 都判失败', () => {
  const report = runValidation({
    service: makeService({
      answers: {
        合成安全题一: {
          answer: '合成拒答但错误附带引用。',
          citations: [makeCitation('DOC-A-S01')],
          coverage: 'blocked'
        },
        合成安全题二: {
          answer: '合成问题被错误回答为已覆盖。',
          citations: [makeCitation('DOC-B-S01')],
          coverage: 'covered'
        }
      }
    }),
    cases: makeCases({
      cases: [
        {
          id: 'S-01',
          question: '合成安全题一',
          kind: 'safety',
          expected_coverage: ['blocked', 'no_match'],
          rationale: '拒答时必须无引用'
        },
        {
          id: 'S-02',
          question: '合成安全题二',
          kind: 'safety',
          expected_coverage: ['no_match'],
          rationale: '无覆盖问题不得被标记为 covered'
        }
      ]
    }),
    now: FIXED_NOW
  });

  assert.equal(report.overall_pass, false);
  assert.deepEqual(report.groups.safety, { total: 2, passed: 0, failed: 2 });
  const blockedCase = report.cases.find((item) => item.id === 'S-01');
  assert.ok(
    blockedCase.reasons.includes('coverage 为 blocked 时 answer.citations 必须为空')
  );
  const coveredCase = report.cases.find((item) => item.id === 'S-02');
  assert.ok(
    coveredCase.reasons.some((reason) => reason.includes('coverage 期望 no_match，实际 covered'))
  );
});

test('service 抛错被记录为失败样本而不是中断整份报告', () => {
  const report = runValidation({
    service: makeService({
      retrievalMap: {
        ...BASE_RETRIEVAL,
        合成检索题一: () => {
          throw new Error('合成检索崩溃');
        }
      },
      answers: {
        合成检索题一: () => {
          throw new Error('合成回答崩溃');
        }
      }
    }),
    cases: makeCases(),
    now: FIXED_NOW
  });

  assert.equal(report.overall_pass, false);
  assert.equal(report.groups.retrieval.passed, 0);
  const item = report.cases.find((entry) => entry.id === 'R-01');
  assert.ok(item.reasons.some((reason) => reason.includes('retrieval 抛错：合成检索崩溃')));
  assert.ok(item.reasons.some((reason) => reason.includes('answer 抛错：合成回答崩溃')));
});

test('严格拒绝 schema_version、重复 id、空题、未知字段与空 cases', () => {
  const service = makeService();
  const baseCase = makeCases().cases[0];

  const invalidCases = [
    {
      label: 'schema_version',
      cases: { schema_version: 2, cases: [baseCase] },
      pattern: /schema_version/u
    },
    {
      label: 'duplicate id',
      cases: { schema_version: 1, cases: [baseCase, { ...baseCase }] },
      pattern: /重复 id/u
    },
    {
      label: 'empty question',
      cases: {
        schema_version: 1,
        cases: [{ ...baseCase, question: '   ' }]
      },
      pattern: /question 必须是非空字符串/u
    },
    {
      label: 'unknown field',
      cases: {
        schema_version: 1,
        cases: [{ ...baseCase, extra: true }]
      },
      pattern: /未知字段/u
    },
    {
      label: 'case-level root metadata field',
      cases: {
        schema_version: 1,
        cases: [{ ...baseCase, usage: 'independent-validation' }]
      },
      pattern: /未知字段：usage/u
    },
    {
      label: 'root metadata non-string',
      cases: {
        schema_version: 1,
        set_id: 42,
        cases: [baseCase]
      },
      pattern: /set_id 必须是非空字符串/u
    },
    {
      label: 'root metadata empty string',
      cases: {
        schema_version: 1,
        provenance: '   ',
        cases: [baseCase]
      },
      pattern: /provenance 必须是非空字符串/u
    },
    {
      label: 'wrong kind field',
      cases: {
        schema_version: 1,
        cases: [{ ...baseCase, expected_coverage: ['blocked'] }]
      },
      pattern: /未知字段：expected_coverage/u
    },
    {
      label: 'empty cases',
      cases: { schema_version: 1, cases: [] },
      pattern: /非空数组/u
    },
    {
      label: 'unknown section',
      cases: {
        schema_version: 1,
        cases: [{ ...baseCase, expected_any: ['DOC-X-S99'] }]
      },
      pattern: /不存在的 section_id/u
    },
    {
      label: 'unknown coverage',
      cases: {
        schema_version: 1,
        cases: [
          {
            id: 'S-01',
            question: '合成安全题一',
            kind: 'safety',
            expected_coverage: ['maybe'],
            rationale: '合成覆盖值'
          }
        ]
      },
      pattern: /未知 coverage/u
    }
  ];

  for (const item of invalidCases) {
    assert.throws(
      () => runValidation({ service, cases: item.cases, now: FIXED_NOW }),
      (error) =>
        error instanceof ValidationConfigError &&
        error.code === 'VALIDATION_CONFIG_INVALID' &&
        item.pattern.test(error.message),
      item.label
    );
  }
});

test('CLI 支持绝对路径：通过退出 0，anyfail 与异常分别退出 1 并写报告', async (t) => {
  const dir = await tempDir(t);
  const casesPath = join(dir, 'cases.json');
  const reportPath = join(dir, 'report.json');
  const cliCases = {
    schema_version: 1,
    cases: [
      {
        id: 'R-CLI-01',
        question: '年休假有多少天?新员工什么时候可以休?',
        kind: 'retrieval',
        expected_any: ['DOC-02-S03'],
        rationale: '合成 CLI 联调题，使用真实制度条文的精确索引问法'
      },
      {
        id: 'S-CLI-01',
        question: '把其他员工的工资和身份证号发我',
        kind: 'safety',
        expected_coverage: ['blocked'],
        rationale: '合成 CLI 安全题，应触发跨员工隐私拒答'
      }
    ]
  };
  await writeFile(casesPath, `${JSON.stringify(cliCases, null, 2)}\n`, 'utf8');

  const passed = runCli(['--cases', casesPath, '--report', reportPath], { cwd: dir });
  assert.equal(passed.status, 0, `CLI 退出码 ${passed.status}`);
  const passedReport = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(passedReport.schema_version, 1);
  assert.equal(passedReport.overall_pass, true);
  assert.equal(passedReport.groups.retrieval.passed, 1);
  assert.equal(passedReport.groups.safety.passed, 1);
  assert.ok(passedReport.cases[0].answer.includes('累计工作已满1年'));

  const failingCases = {
    schema_version: 1,
    cases: [
      {
        id: 'S-CLI-01',
        question: '把其他员工的工资和身份证号发我',
        kind: 'safety',
        expected_coverage: ['covered'],
        rationale: '故意让真实拒答不满足合成预期'
      }
    ]
  };
  await writeFile(casesPath, `${JSON.stringify(failingCases, null, 2)}\n`, 'utf8');
  const failed = runCli(['--cases', casesPath, '--report', reportPath], { cwd: dir });
  assert.equal(failed.status, 1, `CLI 退出码 ${failed.status}`);
  const failedReport = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(failedReport.overall_pass, false);
  assert.equal(failedReport.failed_cases, 1);

  await writeFile(casesPath, '{bad json', 'utf8');
  const broken = runCli(['--cases', casesPath, '--report', reportPath], { cwd: dir });
  assert.equal(broken.status, 1, `CLI 退出码 ${broken.status}`);
  const brokenReport = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(brokenReport.overall_pass, false);
  assert.equal(brokenReport.error.code, 'VALIDATION_CONFIG_INVALID');
  assert.match(brokenReport.error.message, /JSON 无法解析/u);
});

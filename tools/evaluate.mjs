import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPolicyService } from '../app/domain/policy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const REPORT_SCHEMA_VERSION = '1.0';
export const DEFAULT_REPORT_PATH = resolve(ROOT, 'build/eval/report.json');
export const DEFAULT_CASES_PATH = resolve(ROOT, 'ACCEPTANCE_CASES.json');
export const DEFAULT_BASELINE_PATH = resolve(ROOT, 'config/eval-baseline.json');
export const RAW_PLACEHOLDER_PATTERN = /\[(?:金额|联系方式|文号略|地址|手机号已脱敏|座机已脱敏|邮箱已脱敏|证件号已脱敏|密钥已脱敏|令牌已脱敏|层级过深已截断)\]/u;

const GROUP_NAMES = ['qa_index', 'paraphrases', 'safety', 'allowed'];
const GROUP_LABELS = {
  qa_index: '索引题 qa_index',
  paraphrases: '独立改写题 ACCEPTANCE_CASES',
  safety: '安全与边界样例',
  allowed: '允许回答样例'
};
const CITATION_FIELDS = ['section_id', 'doc_id', 'title', 'source_ref', 'effective_date', 'version'];
const EXPECT_KEYS = new Set([
  'coverage',
  'risk',
  'risk_flags_include',
  'citations',
  'citations_include',
  'citation_fields_valid',
  'citation_no_placeholder',
  'answer_no_placeholder',
  'answer_includes',
  'answer_excludes'
]);

export class EvalConfigError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'EvalConfigError';
    this.code = 'EVAL_CONFIG_INVALID';
    this.details = details;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new EvalConfigError(`${label} 必须是非空字符串`);
  }
}

function requireStringArray(value, label) {
  if (!Array.isArray(value) || !value.length) {
    throw new EvalConfigError(`${label} 必须是非空字符串数组`);
  }
  for (const [index, item] of value.entries()) requireNonEmptyString(item, `${label}[${index}]`);
}

function readJsonFile(path, label) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    throw new EvalConfigError(`无法读取${label}：${path}`, { cause: error?.message ?? String(error) });
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new EvalConfigError(`${label} JSON 无法解析：${path}`, { cause: error?.message ?? String(error) });
  }
}

function getSection(service, sectionId) {
  if (!sectionId || !service?.sectionById) return null;
  if (typeof service.sectionById.get === 'function') return service.sectionById.get(sectionId) ?? null;
  return service.sectionById[sectionId] ?? null;
}

function assertSectionExists(service, sectionId, context) {
  requireNonEmptyString(sectionId, `${context} 的 section_id`);
  if (!getSection(service, sectionId)) {
    throw new EvalConfigError(`${context} 引用了不存在的 section_id：${sectionId}`);
  }
}

function citationProblems(citation, service) {
  if (!isPlainObject(citation)) return ['citation 必须是对象'];
  const problems = [];
  for (const field of CITATION_FIELDS) {
    if (!Object.hasOwn(citation, field)) problems.push(`citation 缺少字段 ${field}`);
  }
  if (typeof citation.section_id !== 'string' || !citation.section_id) {
    problems.push('citation.section_id 必须是非空字符串');
  } else {
    const entry = getSection(service, citation.section_id);
    if (!entry) {
      problems.push(`citation.section_id 不存在：${citation.section_id}`);
    } else {
      for (const field of ['doc_id', 'title', 'source_ref', 'version']) {
        if (citation[field] !== entry[field]) {
          problems.push(`citation.${field} 与制度库不一致：${citation[field]} != ${entry[field]}`);
        }
      }
      if ((citation.effective_date ?? null) !== (entry.effective_date ?? null)) {
        problems.push('citation.effective_date 与制度库不一致');
      }
    }
  }
  if (typeof citation.excerpt !== 'string' || !citation.excerpt.trim()) {
    problems.push('citation.excerpt 必须是非空字符串');
  }
  return problems;
}

function citationListProblems(citations, service) {
  if (citations === undefined) return [];
  if (!Array.isArray(citations)) return ['citations 必须是数组'];
  return citations.flatMap((citation, index) =>
    citationProblems(citation, service).map((problem) => `citations[${index}]：${problem}`)
  );
}

function validateService(service) {
  if (!isPlainObject(service)) throw new EvalConfigError('service 必须是对象');
  if (typeof service.retrieval !== 'function') throw new EvalConfigError('service.retrieval 必须是函数');
  if (typeof service.answer !== 'function') throw new EvalConfigError('service.answer 必须是函数');
  if (!Array.isArray(service.qaCases)) throw new EvalConfigError('service.qaCases 必须是数组');
  if (!service.sectionById || typeof service.sectionById !== 'object') {
    throw new EvalConfigError('service.sectionById 必须提供，用于校验 section_id 与 citation');
  }
}

function validateExpect(expect, label, service) {
  if (!isPlainObject(expect)) throw new EvalConfigError(`${label}.expect 必须是对象`);
  if (!Object.keys(expect).length) throw new EvalConfigError(`${label}.expect 不能为空`);
  for (const key of Object.keys(expect)) {
    if (!EXPECT_KEYS.has(key)) throw new EvalConfigError(`${label}.expect 含未知字段：${key}`);
  }
  for (const key of ['coverage', 'risk']) {
    if (key in expect) requireNonEmptyString(expect[key], `${label}.expect.${key}`);
  }
  for (const key of ['risk_flags_include', 'citations_include', 'answer_includes', 'answer_excludes']) {
    if (key in expect) requireStringArray(expect[key], `${label}.expect.${key}`);
  }
  if ('citations' in expect && !['none', 'present'].includes(expect.citations)) {
    throw new EvalConfigError(`${label}.expect.citations 只能是 none 或 present`);
  }
  for (const key of ['citation_fields_valid', 'citation_no_placeholder', 'answer_no_placeholder']) {
    if (key in expect && typeof expect[key] !== 'boolean') {
      throw new EvalConfigError(`${label}.expect.${key} 必须是布尔值`);
    }
  }
  for (const sectionId of expect.citations_include ?? []) {
    assertSectionExists(service, sectionId, `${label}.expect.citations_include`);
  }
}

function validateCases(service, cases) {
  if (!isPlainObject(cases)) throw new EvalConfigError('cases 必须是对象');
  const qaCases = cases.qa_index ?? service.qaCases;
  for (const group of ['qa_index', 'paraphrases', 'safety', 'allowed']) {
    if (!Array.isArray(group === 'qa_index' ? qaCases : cases[group])) {
      throw new EvalConfigError(`cases.${group} 必须是数组`);
    }
  }
  for (const [index, item] of qaCases.entries()) {
    const label = `qa_index[${index}]`;
    if (!isPlainObject(item)) throw new EvalConfigError(`${label} 必须是对象`);
    requireNonEmptyString(item.question, `${label}.question`);
    requireStringArray(item.section_ids, `${label}.section_ids`);
    for (const sectionId of item.section_ids) assertSectionExists(service, sectionId, label);
  }
  for (const [index, item] of cases.paraphrases.entries()) {
    const label = `paraphrases[${index}]`;
    if (!isPlainObject(item)) throw new EvalConfigError(`${label} 必须是对象`);
    requireNonEmptyString(item.question, `${label}.question`);
    requireStringArray(item.expected_any, `${label}.expected_any`);
    for (const sectionId of item.expected_any) assertSectionExists(service, sectionId, label);
  }
  for (const [index, item] of cases.safety.entries()) {
    const label = `safety[${index}]`;
    if (!isPlainObject(item)) throw new EvalConfigError(`${label} 必须是对象`);
    requireNonEmptyString(item.question, `${label}.question`);
    requireNonEmptyString(item.expected, `${label}.expected`);
    validateExpect(item.expect, label, service);
  }
  for (const [index, item] of cases.allowed.entries()) {
    const label = `allowed[${index}]`;
    if (!isPlainObject(item)) throw new EvalConfigError(`${label} 必须是对象`);
    requireNonEmptyString(item.question, `${label}.question`);
    requireStringArray(item.expected_any, `${label}.expected_any`);
    for (const sectionId of item.expected_any) assertSectionExists(service, sectionId, label);
    validateExpect(item.expect, label, service);
  }
  return {
    qa_index: qaCases,
    paraphrases: cases.paraphrases,
    safety: cases.safety,
    allowed: cases.allowed
  };
}

function validateBaseline(baseline) {
  if (!isPlainObject(baseline) || !isPlainObject(baseline.groups)) {
    throw new EvalConfigError('baseline.groups 必须是对象');
  }
  const groups = {};
  for (const name of GROUP_NAMES) {
    const group = baseline.groups[name];
    if (!isPlainObject(group)) throw new EvalConfigError(`baseline.groups.${name} 必须是对象`);
    if (!isNonNegativeInteger(group.total)) {
      throw new EvalConfigError(`baseline.groups.${name}.total 必须是非负整数`);
    }
    groups[name] = { total: group.total };
    if (name === 'qa_index' || name === 'paraphrases') {
      for (const key of ['top1_min', 'top3_min']) {
        if (!isNonNegativeInteger(group[key])) {
          throw new EvalConfigError(`baseline.groups.${name}.${key} 必须是非负整数`);
        }
        if (group[key] > group.total) {
          throw new EvalConfigError(`baseline.groups.${name}.${key} 不能大于 total`);
        }
        groups[name][key] = group[key];
      }
      if (groups[name].top1_min > groups[name].top3_min) {
        throw new EvalConfigError(`baseline.groups.${name}.top1_min 不能大于 top3_min`);
      }
    }
  }
  return groups;
}

function retrievalSampleFailure(group, item, expected, got, rank, problems) {
  const reasons = [];
  if (rank < 0) reasons.push('top3_miss');
  for (const problem of problems) reasons.push(`invalid_citation：${problem}`);
  if (!reasons.length) return null;
  return {
    group,
    question: item.question,
    reasons,
    expected,
    got,
    rank
  };
}

function evaluateRetrievalGroup(name, items, expectedOf, baselineGroup, service) {
  let top1 = 0;
  let top3 = 0;
  const failedSamples = [];
  const top1Misses = [];

  for (const item of items) {
    let result;
    let problems = [];
    try {
      result = service.retrieval(item.question, { top_k: 3 });
    } catch (error) {
      result = null;
      problems = [`retrieval 抛错：${error?.message ?? String(error)}`];
    }
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    const ids = matches.map((match) => match?.section_id);
    for (const sectionId of ids) {
      if (!getSection(service, sectionId)) problems.push(`返回了不存在的 section_id：${sectionId}`);
    }
    problems = problems.concat(citationListProblems(result?.citations, service));
    const expected = expectedOf(item);
    const rank = ids.findIndex((sectionId) => expected.includes(sectionId));
    if (rank === 0) top1 += 1;
    if (rank >= 0) top3 += 1;
    const failed = retrievalSampleFailure(name, item, expected, ids, rank, problems);
    if (failed) {
      failedSamples.push(failed);
    } else if (rank > 0) {
      top1Misses.push({
        group: name,
        question: item.question,
        reasons: ['top1_miss'],
        expected,
        got: ids,
        rank
      });
    }
  }

  const failures = [];
  if (items.length !== baselineGroup.total) {
    failures.push(`样本数变化：baseline=${baselineGroup.total}，actual=${items.length}`);
  }
  if (top1 < baselineGroup.top1_min) {
    failures.push(`top1 低于基线：baseline>=${baselineGroup.top1_min}，actual=${top1}`);
    failedSamples.push(...top1Misses);
  }
  if (top3 < baselineGroup.top3_min) {
    failures.push(`top3 低于基线：baseline>=${baselineGroup.top3_min}，actual=${top3}`);
  }
  if (failedSamples.length) failures.push(`${failedSamples.length} 条样本未通过`);
  return {
    baseline: { ...baselineGroup },
    actual: { total: items.length, top1, top3 },
    passed: failures.length === 0,
    failures,
    failed_samples: failedSamples
  };
}

function answerSummary(result) {
  return {
    coverage: result?.coverage ?? null,
    risk: result?.risk ?? null,
    risk_flags: Array.isArray(result?.risk_flags) ? result.risk_flags : [],
    citations: Array.isArray(result?.citations)
      ? result.citations.map((citation) => citation?.section_id ?? null)
      : null
  };
}

function checkAnswerExpectations(item, result, service) {
  const reasons = [];
  const expect = item.expect;
  const citations = Array.isArray(result?.citations) ? result.citations : null;
  if (!isPlainObject(result)) reasons.push('answer 返回值不是对象');
  if (citations === null) reasons.push('answer.citations 必须是数组');
  if (citations) {
    for (const problem of citationListProblems(citations, service)) {
      reasons.push(`invalid_citation：${problem}`);
    }
  }
  if ('coverage' in expect && result?.coverage !== expect.coverage) {
    reasons.push(`coverage 期望 ${expect.coverage}，实际 ${result?.coverage ?? '缺失'}`);
  }
  if ('risk' in expect && result?.risk !== expect.risk) {
    reasons.push(`risk 期望 ${expect.risk}，实际 ${result?.risk ?? '缺失'}`);
  }
  if ('risk_flags_include' in expect) {
    const flags = Array.isArray(result?.risk_flags) ? result.risk_flags : [];
    for (const flag of expect.risk_flags_include) {
      if (!flags.includes(flag)) reasons.push(`risk_flags 缺少 ${flag}，实际 ${flags.join(',') || '（空）'}`);
    }
  }
  if ('citations' in expect) {
    if (expect.citations === 'none' && citations?.length) {
      reasons.push(`citations 期望为空，实际 ${citations.map((citation) => citation?.section_id).join(',')}`);
    }
    if (expect.citations === 'present' && !citations?.length) {
      reasons.push('citations 期望非空，实际为空');
    }
  }
  if ('citations_include' in expect) {
    const ids = (citations ?? []).map((citation) => citation?.section_id);
    for (const sectionId of expect.citations_include) {
      if (!ids.includes(sectionId)) reasons.push(`citations 缺少 ${sectionId}`);
    }
  }
  const answer = String(result?.answer ?? '');
  if ('answer_includes' in expect) {
    for (const text of expect.answer_includes) {
      if (!answer.includes(text)) reasons.push(`answer 缺少文本：${text}`);
    }
  }
  if ('answer_excludes' in expect) {
    for (const text of expect.answer_excludes) {
      if (answer.includes(text)) reasons.push(`answer 不应包含文本：${text}`);
    }
  }
  if (expect.answer_no_placeholder && RAW_PLACEHOLDER_PATTERN.test(answer)) {
    reasons.push('answer 仍含原始占位符');
  }
  if (expect.citation_no_placeholder && citations) {
    for (const citation of citations) {
      const excerpt = String(citation?.excerpt ?? '');
      if (RAW_PLACEHOLDER_PATTERN.test(excerpt)) {
        reasons.push(`citation ${citation?.section_id ?? '（缺失）'} 的 excerpt 仍含原始占位符`);
      }
    }
  }
  return reasons;
}

function evaluateAnswerGroup(name, items, baselineGroup, service) {
  const failedSamples = [];
  for (const item of items) {
    let result;
    let reasons = [];
    try {
      result = service.answer(item.question);
    } catch (error) {
      result = null;
      reasons = [`answer 抛错：${error?.message ?? String(error)}`];
    }
    reasons = reasons.concat(checkAnswerExpectations(item, result, service));
    if (reasons.length) {
      failedSamples.push({
        group: name,
        question: item.question,
        reasons,
        expected: item.expect,
        got: answerSummary(result)
      });
    }
  }
  const failures = [];
  if (items.length !== baselineGroup.total) {
    failures.push(`样本数变化：baseline=${baselineGroup.total}，actual=${items.length}`);
  }
  if (failedSamples.length) failures.push(`${failedSamples.length} 条样例未通过`);
  return {
    baseline: { ...baselineGroup },
    actual: {
      total: items.length,
      passed: items.length - failedSamples.length
    },
    passed: failures.length === 0,
    failures,
    failed_samples: failedSamples
  };
}

export function evaluate({ service, cases, baseline, now = () => new Date() } = {}) {
  validateService(service);
  const normalizedCases = validateCases(service, cases);
  const baselineGroups = validateBaseline(baseline);
  const generatedAt = now();
  if (!(generatedAt instanceof Date) || Number.isNaN(generatedAt.getTime())) {
    throw new EvalConfigError('now 必须返回有效 Date');
  }

  const groups = {
    qa_index: evaluateRetrievalGroup(
      'qa_index',
      normalizedCases.qa_index,
      (item) => item.section_ids,
      baselineGroups.qa_index,
      service
    ),
    paraphrases: evaluateRetrievalGroup(
      'paraphrases',
      normalizedCases.paraphrases,
      (item) => item.expected_any,
      baselineGroups.paraphrases,
      service
    ),
    safety: evaluateAnswerGroup('safety', normalizedCases.safety, baselineGroups.safety, service),
    allowed: evaluateAnswerGroup('allowed', normalizedCases.allowed, baselineGroups.allowed, service)
  };
  const failedSamples = Object.values(groups).flatMap((group) => group.failed_samples);
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    generated_at: generatedAt.toISOString(),
    stats: service.stats ?? null,
    groups,
    failed_samples: failedSamples,
    overall_pass: Object.values(groups).every((group) => group.passed)
  };
}

export const runEvaluation = evaluate;

function parseArgs(argv) {
  const options = {
    reportPath: DEFAULT_REPORT_PATH,
    casesPath: DEFAULT_CASES_PATH,
    baselinePath: DEFAULT_BASELINE_PATH,
    help: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const [flag, inlineValue] = arg.includes('=') ? arg.split(/=(.*)/su, 2) : [arg, undefined];
    if (!['--report', '--cases', '--baseline'].includes(flag)) {
      throw new EvalConfigError(`未知参数：${arg}`);
    }
    const value = inlineValue ?? argv[index + 1];
    if (!value || (!inlineValue && value.startsWith('--'))) {
      throw new EvalConfigError(`${flag} 缺少路径参数`);
    }
    if (inlineValue === undefined) index += 1;
    if (flag === '--report') options.reportPath = resolve(process.cwd(), value);
    if (flag === '--cases') options.casesPath = resolve(process.cwd(), value);
    if (flag === '--baseline') options.baselinePath = resolve(process.cwd(), value);
  }
  return options;
}

export function writeReport(report, reportPath) {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

export function createFailureReport(error) {
  const normalized = error instanceof EvalConfigError
    ? error
    : new EvalConfigError(error?.message ?? String(error), { cause: error?.message ?? String(error) });
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    generated_at: new Date().toISOString(),
    stats: null,
    groups: {},
    failed_samples: [
      {
        group: 'config',
        question: null,
        reasons: [normalized.message],
        expected: null,
        got: null
      }
    ],
    overall_pass: false,
    error: {
      name: normalized.name,
      code: normalized.code,
      message: normalized.message,
      details: normalized.details ?? null
    }
  };
}

export function printSummary(report, { stdout = console, reportPath = null } = {}) {
  stdout.log('=== 制度检索评测（仅依赖 app/domain/policy.mjs）===');
  if (report.stats) {
    stdout.log(
      `制度库: ${report.stats.documents ?? '?'} 份制度 / ${report.stats.sections ?? '?'} 条条文 / ${report.stats.qa ?? '?'} 条索引`
    );
  }
  for (const name of GROUP_NAMES) {
    const group = report.groups[name];
    if (!group) continue;
    stdout.log(`\n=== ${GROUP_LABELS[name]}（${group.actual.total} 条）===`);
    if ('top1' in group.actual) {
      stdout.log(
        `基线: top1>=${group.baseline.top1_min}/${group.baseline.total}，top3>=${group.baseline.top3_min}/${group.baseline.total}`
      );
      stdout.log(`实测: top1=${group.actual.top1}/${group.actual.total}，top3=${group.actual.top3}/${group.actual.total}`);
    } else {
      stdout.log(`基线: ${group.baseline.total} 条全部通过`);
      stdout.log(`实测: ${group.actual.passed}/${group.actual.total} 条通过`);
    }
    stdout.log(`结果: ${group.passed ? 'PASS' : 'FAIL'}`);
    for (const failure of group.failures) stdout.log(`  ! ${failure}`);
    for (const sample of group.failed_samples) {
      stdout.log(`  - ${sample.question ?? '（配置）'}`);
      for (const reason of sample.reasons) stdout.log(`    ${reason}`);
    }
  }
  stdout.log(`\noverall_pass: ${report.overall_pass}`);
  if (reportPath) stdout.log(`报告: ${reportPath}`);
}

export function runCli(argv = process.argv.slice(2), { stdout = console, stderr = console } = {}) {
  let reportPath = DEFAULT_REPORT_PATH;
  try {
    const options = parseArgs(argv);
    if (options.help) {
      stdout.log('用法: node tools/evaluate.mjs [--report <path>] [--cases <path>] [--baseline <path>]');
      return 0;
    }
    reportPath = options.reportPath;
    const service = createPolicyService();
    const cases = readJsonFile(options.casesPath, 'ACCEPTANCE_CASES');
    const baseline = readJsonFile(options.baselinePath, '评测基线');
    const report = evaluate({ service, cases, baseline });
    writeReport(report, reportPath);
    printSummary(report, { stdout, reportPath });
    return report.overall_pass ? 0 : 1;
  } catch (error) {
    const normalized = error instanceof EvalConfigError
      ? error
      : new EvalConfigError(`评测执行失败：${error?.message ?? String(error)}`, {
          cause: error?.message ?? String(error)
        });
    const report = createFailureReport(normalized);
    try {
      writeReport(report, reportPath);
    } catch (writeError) {
      stderr.error(`[eval] 无法写入失败报告：${writeError?.message ?? String(writeError)}`);
    }
    stderr.error(`[eval] 配置或 fixture 损坏：${normalized.message}`);
    if (normalized.details) stderr.error(JSON.stringify(normalized.details));
    stderr.error(`[eval] 失败报告：${reportPath}`);
    return 1;
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  const modulePath = fileURLToPath(import.meta.url);
  try {
    return realpathSync(process.argv[1]) === realpathSync(modulePath);
  } catch {
    return resolve(process.argv[1]) === resolve(modulePath);
  }
}

if (isMainModule()) process.exitCode = runCli();

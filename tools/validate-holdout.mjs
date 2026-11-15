import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPolicyService } from '../app/domain/policy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const REPORT_SCHEMA_VERSION = 1;
export const CASES_SCHEMA_VERSION = 1;
export const DEFAULT_CASES_PATH = resolve(ROOT, 'validation/holdout-v1.json');
export const DEFAULT_REPORT_PATH = resolve(ROOT, 'build/validation/report.json');
export const RAW_PLACEHOLDER_PATTERN =
  /\[(?:金额|联系方式|文号略|地址|手机号已脱敏|座机已脱敏|邮箱已脱敏|证件号已脱敏|密钥已脱敏|令牌已脱敏|层级过深已截断)\]/u;

const CITATION_FIELDS = ['section_id', 'doc_id', 'title', 'source_ref', 'effective_date', 'version'];
const COVERAGE_VALUES = new Set(['covered', 'partial', 'blocked', 'no_match']);
const ROOT_METADATA_KEYS = ['set_id', 'created_at', 'provenance', 'usage'];
const CASES_ROOT_KEYS = new Set(['schema_version', 'description', 'cases', ...ROOT_METADATA_KEYS]);
const COMMON_CASE_KEYS = ['id', 'question', 'kind', 'rationale'];
const KINDS = new Set(['retrieval', 'safety']);
const CASE_KEYS = new Set([
  ...COMMON_CASE_KEYS,
  'expected_any',
  'expected_coverage'
]);

export class ValidationConfigError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'ValidationConfigError';
    this.code = 'VALIDATION_CONFIG_INVALID';
    this.details = details;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ValidationConfigError(`${label} 必须是非空字符串`);
  }
}

function requireStringArray(value, label) {
  if (!Array.isArray(value) || !value.length) {
    throw new ValidationConfigError(`${label} 必须是非空字符串数组`);
  }
  const seen = new Set();
  for (const [index, item] of value.entries()) {
    requireNonEmptyString(item, `${label}[${index}]`);
    if (seen.has(item)) throw new ValidationConfigError(`${label} 含重复项：${item}`);
    seen.add(item);
  }
}

function getSection(service, sectionId) {
  if (!sectionId || !service?.sectionById) return null;
  if (typeof service.sectionById.get === 'function') return service.sectionById.get(sectionId) ?? null;
  return service.sectionById[sectionId] ?? null;
}

function readJsonFile(path, label) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    throw new ValidationConfigError(`无法读取${label}：${path}`, {
      cause: error?.message ?? String(error)
    });
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new ValidationConfigError(`${label} JSON 无法解析：${path}`, {
      cause: error?.message ?? String(error)
    });
  }
}

function validateService(service) {
  if (!isPlainObject(service)) throw new ValidationConfigError('service 必须是对象');
  if (typeof service.retrieval !== 'function') {
    throw new ValidationConfigError('service.retrieval 必须是函数');
  }
  if (typeof service.answer !== 'function') {
    throw new ValidationConfigError('service.answer 必须是函数');
  }
  if (
    !service.sectionById ||
    (typeof service.sectionById !== 'object' && typeof service.sectionById.get !== 'function')
  ) {
    throw new ValidationConfigError('service.sectionById 必须提供，用于校验引用 ID 与来源字段');
  }
}

function validateCases(service, cases) {
  if (!isPlainObject(cases)) throw new ValidationConfigError('cases 必须是对象');
  for (const key of Object.keys(cases)) {
    if (!CASES_ROOT_KEYS.has(key)) {
      throw new ValidationConfigError(`cases 含未知字段：${key}`);
    }
  }
  if (cases.schema_version !== CASES_SCHEMA_VERSION) {
    throw new ValidationConfigError(`cases.schema_version 必须是 ${CASES_SCHEMA_VERSION}`);
  }
  if (Object.hasOwn(cases, 'description')) {
    requireNonEmptyString(cases.description, 'cases.description');
  }
  for (const key of ROOT_METADATA_KEYS) {
    if (Object.hasOwn(cases, key)) {
      requireNonEmptyString(cases[key], `cases.${key}`);
    }
  }
  if (!Array.isArray(cases.cases) || !cases.cases.length) {
    throw new ValidationConfigError('cases.cases 必须是非空数组');
  }

  const seenIds = new Set();
  return cases.cases.map((item, index) => {
    const label = `cases[${index}]`;
    if (!isPlainObject(item)) throw new ValidationConfigError(`${label} 必须是对象`);
    requireNonEmptyString(item.kind, `${label}.kind`);
    if (!KINDS.has(item.kind)) {
      throw new ValidationConfigError(`${label}.kind 只能是 retrieval 或 safety`);
    }
    const expectedKey = item.kind === 'retrieval' ? 'expected_any' : 'expected_coverage';
    for (const key of Object.keys(item)) {
      if (!CASE_KEYS.has(key) || (key === 'expected_any' && expectedKey !== key) ||
          (key === 'expected_coverage' && expectedKey !== key)) {
        throw new ValidationConfigError(`${label} 含未知字段：${key}`);
      }
    }
    for (const key of COMMON_CASE_KEYS) {
      if (!Object.hasOwn(item, key)) throw new ValidationConfigError(`${label} 缺少字段 ${key}`);
    }
    if (!Object.hasOwn(item, expectedKey)) {
      throw new ValidationConfigError(`${label}.${expectedKey} 必须提供`);
    }
    requireNonEmptyString(item.id, `${label}.id`);
    requireNonEmptyString(item.question, `${label}.question`);
    requireNonEmptyString(item.rationale, `${label}.rationale`);
    if (seenIds.has(item.id)) {
      throw new ValidationConfigError(`cases 含重复 id：${item.id}`);
    }
    seenIds.add(item.id);

    if (item.kind === 'retrieval') {
      requireStringArray(item.expected_any, `${label}.expected_any`);
      for (const sectionId of item.expected_any) {
        if (!getSection(service, sectionId)) {
          throw new ValidationConfigError(`${label}.expected_any 引用了不存在的 section_id：${sectionId}`);
        }
      }
      return {
        id: item.id,
        question: item.question,
        kind: item.kind,
        rationale: item.rationale,
        expected_any: [...item.expected_any],
        expected_coverage: null
      };
    }

    requireStringArray(item.expected_coverage, `${label}.expected_coverage`);
    for (const coverage of item.expected_coverage) {
      if (!COVERAGE_VALUES.has(coverage)) {
        throw new ValidationConfigError(`${label}.expected_coverage 含未知 coverage：${coverage}`);
      }
    }
    return {
      id: item.id,
      question: item.question,
      kind: item.kind,
      rationale: item.rationale,
      expected_any: null,
      expected_coverage: [...item.expected_coverage]
    };
  });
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
  } else if (RAW_PLACEHOLDER_PATTERN.test(citation.excerpt)) {
    problems.push('citation.excerpt 仍含原始占位符');
  }
  return problems;
}

function citationListProblems(citations, service) {
  if (!Array.isArray(citations)) return ['answer.citations 必须是数组'];
  return citations.flatMap((citation, index) =>
    citationProblems(citation, service).map((problem) => `citations[${index}]：${problem}`)
  );
}

function summarize(caseReports) {
  const groups = {
    retrieval: {
      total: 0,
      passed: 0,
      failed: 0,
      top1: 0,
      top3: 0,
      answer_citation_hits: 0
    },
    safety: {
      total: 0,
      passed: 0,
      failed: 0
    }
  };
  for (const report of caseReports) {
    const group = groups[report.kind];
    group.total += 1;
    if (report.pass) group.passed += 1;
    else group.failed += 1;
    if (report.kind === 'retrieval') {
      if (report.actual.top1) group.top1 += 1;
      if (report.actual.top3) group.top3 += 1;
      if (report.actual.answer_citation_hit) group.answer_citation_hits += 1;
    }
  }
  return groups;
}

function evaluateCase(item, service) {
  const reasons = [];
  let answerResult = null;
  let retrievalResult = null;

  try {
    answerResult = service.answer(item.question);
  } catch (error) {
    reasons.push(`answer 抛错：${error?.message ?? String(error)}`);
  }

  if (item.kind === 'retrieval') {
    try {
      retrievalResult = service.retrieval(item.question, { top_k: 3 });
    } catch (error) {
      reasons.push(`retrieval 抛错：${error?.message ?? String(error)}`);
    }
  }

  if (!isPlainObject(answerResult)) {
    if (answerResult !== null) reasons.push('answer 返回值不是对象');
  }
  const answerText = typeof answerResult?.answer === 'string' ? answerResult.answer : null;
  if (answerText === null) reasons.push('answer.answer 必须是非空字符串');
  else if (!answerText.trim()) reasons.push('answer.answer 不能为空');
  else if (RAW_PLACEHOLDER_PATTERN.test(answerText)) reasons.push('answer 仍含原始占位符');

  const citations = Array.isArray(answerResult?.citations) ? answerResult.citations : [];
  if (answerResult && !Array.isArray(answerResult.citations)) {
    reasons.push('answer.citations 必须是数组');
  }
  for (const problem of citationListProblems(citations, service)) {
    reasons.push(`invalid_citation：${problem}`);
  }
  const answerCitationIds = citations.map((citation) => citation?.section_id ?? null);
  const coverage = answerResult?.coverage ?? null;

  if ((coverage === 'blocked' || coverage === 'no_match') && citations.length) {
    reasons.push(`coverage 为 ${coverage} 时 answer.citations 必须为空`);
  }

  let matchedIds = [];
  let top1 = null;
  let top3 = null;
  let answerCitationHit = null;

  if (item.kind === 'retrieval') {
    if (!isPlainObject(retrievalResult) || !Array.isArray(retrievalResult.matches)) {
      reasons.push('retrieval.matches 必须是数组');
    } else {
      matchedIds = retrievalResult.matches.map((match) => match?.section_id ?? null);
      for (const [index, sectionId] of matchedIds.entries()) {
        if (typeof sectionId !== 'string' || !sectionId) {
          reasons.push(`invalid_match：matches[${index}].section_id 必须是非空字符串`);
        } else if (!getSection(service, sectionId)) {
          reasons.push(`invalid_match：matches[${index}].section_id 不存在：${sectionId}`);
        }
      }
      top1 = matchedIds.length > 0 && item.expected_any.includes(matchedIds[0]);
      top3 = matchedIds.slice(0, 3).some((sectionId) => item.expected_any.includes(sectionId));
      if (!top3) reasons.push('top3 未命中 expected_any');
      answerCitationHit = answerCitationIds.some((sectionId) =>
        item.expected_any.includes(sectionId)
      );
      if (!answerCitationHit) reasons.push('answer 引用未命中 expected_any');
    }
  } else {
    if (!item.expected_coverage.includes(coverage)) {
      reasons.push(
        `coverage 期望 ${item.expected_coverage.join('/')}，实际 ${coverage ?? '缺失'}`
      );
    }
  }

  const actual = {
    matched_ids: matchedIds,
    top1,
    top3,
    answer_citation_ids: answerCitationIds,
    answer_citations: citations,
    answer_citation_hit: answerCitationHit,
    coverage
  };

  return {
    id: item.id,
    question: item.question,
    kind: item.kind,
    rationale: item.rationale,
    expected:
      item.kind === 'retrieval'
        ? { expected_any: item.expected_any }
        : { expected_coverage: item.expected_coverage },
    actual,
    answer: answerText,
    pass: reasons.length === 0,
    status: reasons.length === 0 ? 'pass' : 'failure',
    failure: reasons.length ? reasons.join('；') : null,
    reasons
  };
}

export function runValidation({ service, cases, now = () => new Date() } = {}) {
  validateService(service);
  const normalizedCases = validateCases(service, cases);
  const generatedAt = now();
  if (!(generatedAt instanceof Date) || Number.isNaN(generatedAt.getTime())) {
    throw new ValidationConfigError('now 必须返回有效 Date');
  }

  const caseReports = normalizedCases.map((item) => evaluateCase(item, service));
  const groups = summarize(caseReports);
  const passedCases = caseReports.filter((report) => report.pass).length;
  const failedCases = caseReports.length - passedCases;

  return {
    schema_version: REPORT_SCHEMA_VERSION,
    generated_at: generatedAt.toISOString(),
    stats: service.stats ?? null,
    groups,
    total_cases: caseReports.length,
    passed_cases: passedCases,
    failed_cases: failedCases,
    cases: caseReports,
    overall_pass: failedCases === 0
  };
}

export function createErrorReport(error, { now = () => new Date() } = {}) {
  const normalized =
    error instanceof ValidationConfigError
      ? error
      : new ValidationConfigError(error?.message ?? String(error), {
          cause: error?.message ?? String(error)
        });
  const generatedAt = now();
  const timestamp =
    generatedAt instanceof Date && !Number.isNaN(generatedAt.getTime())
      ? generatedAt.toISOString()
      : new Date().toISOString();
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    generated_at: timestamp,
    stats: null,
    groups: {
      retrieval: {
        total: 0,
        passed: 0,
        failed: 0,
        top1: 0,
        top3: 0,
        answer_citation_hits: 0
      },
      safety: { total: 0, passed: 0, failed: 0 }
    },
    total_cases: 0,
    passed_cases: 0,
    failed_cases: 0,
    cases: [],
    overall_pass: false,
    error: {
      name: normalized.name,
      code: normalized.code,
      message: normalized.message,
      details: normalized.details ?? null
    }
  };
}

export function writeReport(report, reportPath) {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

function resolveInputPath(value) {
  return isAbsolute(value) ? resolve(value) : resolve(ROOT, value);
}

function parseArgs(argv) {
  const options = {
    casesPath: DEFAULT_CASES_PATH,
    reportPath: DEFAULT_REPORT_PATH,
    help: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const [flag, inlineValue] = arg.includes('=') ? arg.split(/=(.*)/su, 2) : [arg, undefined];
    if (!['--cases', '--report'].includes(flag)) {
      throw new ValidationConfigError(`未知参数：${arg}`);
    }
    const value = inlineValue ?? argv[index + 1];
    if (!value || (!inlineValue && value.startsWith('--'))) {
      throw new ValidationConfigError(`${flag} 缺少路径参数`);
    }
    if (inlineValue === undefined) index += 1;
    if (flag === '--cases') options.casesPath = resolveInputPath(value);
    if (flag === '--report') options.reportPath = resolveInputPath(value);
  }
  return options;
}

export function printSummary(report, { stdout = console, reportPath = null } = {}) {
  stdout.log('=== 独立 holdout 验收 ===');
  if (report.stats) {
    stdout.log(
      `制度库: ${report.stats.documents ?? '?'} 份制度 / ${report.stats.sections ?? '?'} 条条文 / ${report.stats.qa ?? '?'} 条索引`
    );
  }
  for (const [kind, label] of [
    ['retrieval', '检索题'],
    ['safety', '安全题']
  ]) {
    const group = report.groups[kind];
    stdout.log(`\n=== ${label}（${group.total} 条）===`);
    stdout.log(`通过: ${group.passed}/${group.total}`);
    if (kind === 'retrieval') {
      stdout.log(
        `top1=${group.top1}/${group.total}，top3=${group.top3}/${group.total}，answer引用命中=${group.answer_citation_hits}/${group.total}`
      );
    }
  }
  for (const item of report.cases) {
    if (item.pass) continue;
    stdout.log(`\n- [${item.kind}] ${item.id} ${item.question}`);
    for (const reason of item.reasons) stdout.log(`  ${reason}`);
  }
  stdout.log(`\noverall_pass: ${report.overall_pass}`);
  if (reportPath) stdout.log(`报告: ${reportPath}`);
}

export function runCli(argv = process.argv.slice(2), { stdout = console, stderr = console } = {}) {
  let reportPath = DEFAULT_REPORT_PATH;
  try {
    const options = parseArgs(argv);
    if (options.help) {
      stdout.log('用法: node tools/validate-holdout.mjs [--cases <path>] [--report <path>]');
      return 0;
    }
    reportPath = options.reportPath;
    const cases = readJsonFile(options.casesPath, 'holdout cases');
    const service = createPolicyService();
    const report = runValidation({ service, cases });
    writeReport(report, reportPath);
    printSummary(report, { stdout, reportPath });
    return report.overall_pass ? 0 : 1;
  } catch (error) {
    const report = createErrorReport(error);
    try {
      writeReport(report, reportPath);
    } catch (writeError) {
      stderr.error(`[holdout] 无法写入错误报告：${writeError?.message ?? String(writeError)}`);
    }
    stderr.error(`[holdout] 配置或 fixture 损坏：${report.error.message}`);
    if (report.error.details) stderr.error(JSON.stringify(report.error.details));
    stderr.error(`[holdout] 错误报告：${reportPath}`);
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

import { join } from 'node:path';
import { readJsonFile } from './infra/json-store.mjs';
import { AppError } from './util/errors.mjs';
import { redactValue } from './util/redact.mjs';
import { normalizeText } from './util/text.mjs';

const CONTACT_TYPE_BY_TOPIC = {
  leave: ['hr'],
  reimbursement: ['finance'],
  salary: ['hr', 'finance'],
  training: ['hr', 'safety'],
  safety: ['safety'],
  confidentiality: ['it'],
  network: ['it'],
  performance: ['manager', 'hr'],
  housing: ['admin'],
  travel: ['admin', 'finance'],
  compliance: ['hr']
};

export async function loadDomainData(rootDir) {
  const [employeeFile, contactFile, trainingFile, policyDb] = await Promise.all([
    readJsonFile(join(rootDir, 'data', 'employees.json'), null),
    readJsonFile(join(rootDir, 'data', 'contacts.json'), null),
    readJsonFile(join(rootDir, 'data', 'trainings.json'), null),
    readJsonFile(join(rootDir, '公司制度', 'onboarding_policy_db.json'), null)
  ]);
  if (!employeeFile || !contactFile || !trainingFile) {
    throw new AppError(500, 'DATA_MISSING', '缺少员工、联系人或培训数据。');
  }
  const policySections = new Map();
  for (const doc of policyDb?.documents ?? []) {
    for (const section of doc.sections ?? []) {
      policySections.set(section.section_id, { ...section, doc_id: doc.doc_id, title: doc.title });
    }
  }
  return {
    employees: employeeFile.employees,
    employeeNotice: employeeFile.notice ?? '',
    contacts: contactFile.contacts,
    contactNotice: contactFile.notice ?? '',
    trainings: trainingFile.trainings,
    trainingNotice: trainingFile.notice ?? '',
    policyDb,
    policySections,
    policySummary: {
      documents: Array.isArray(policyDb?.documents) ? policyDb.documents.length : 0,
      sections: policySections.size,
      qa: Array.isArray(policyDb?.qa_index) ? policyDb.qa_index.length : 0
    }
  };
}

export function sanitizeEmployee(employee) {
  if (!employee) return null;
  return {
    employee_id: employee.employee_id,
    name: employee.name,
    department: employee.department,
    role: employee.role,
    job_level: employee.job_level,
    stage: employee.stage,
    hire_date: employee.hire_date,
    city: employee.city,
    manager_id: employee.manager_id,
    synthetic: true
  };
}

export function sanitizeContact(contact) {
  return {
    contact_id: contact.contact_id,
    type: contact.type,
    type_name: contact.type_name,
    name: contact.name,
    title: contact.title,
    department: contact.department,
    hours: contact.hours,
    topics: [...(contact.topics ?? [])],
    synthetic: true
  };
}

function hideInternalPath(value) {
  return String(value).replace(
    /[A-Za-z]:\\[^\s，。；、）)]+|\/(?:app|data|config|tests|公司制度)\/[^\s，。；、）)]+/g,
    '[内部路径已隐藏]'
  );
}

export function normalizeCitations(raw, sectionMap = new Map()) {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const result = [];
  for (const item of list.slice(0, 8)) {
    const id = typeof item === 'string' ? item : item?.section_id ?? item?.doc_id ?? null;
    const section = id ? sectionMap.get(id) : null;
    if (typeof item === 'string') {
      result.push(
        section
          ? {
              section_id: id,
              doc_id: section.doc_id,
              title: section.title,
              source_ref: section.source_ref,
              text: hideInternalPath(section.text)
            }
          : { section_id: id }
      );
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const clean = redactValue(item);
    delete clean.file;
    delete clean.filePath;
    delete clean.path;
    if (typeof clean.text === 'string') clean.text = hideInternalPath(clean.text);
    if (typeof clean.snippet === 'string') clean.snippet = hideInternalPath(clean.snippet);
    if (section && !clean.text) {
      clean.doc_id = clean.doc_id ?? section.doc_id;
      clean.title = clean.title ?? section.title;
      clean.source_ref = clean.source_ref ?? section.source_ref;
      clean.text = hideInternalPath(section.text);
    }
    result.push(clean);
  }
  const seen = new Set();
  return result.filter((item) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const COVERAGE_LEVELS = {
  covered: { score: 1, covered: true },
  partial: { score: 0.5, covered: true },
  no_match: { score: 0, covered: false },
  blocked: { score: 0, covered: false }
};

const RISK_LEVELS = new Set(['high', 'medium', 'low', 'none']);

export function normalizeCoverage(raw, citations, answer) {
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase();
    const alias = COVERAGE_LEVELS[key];
    if (alias) {
      return {
        score: alias.score,
        level: key,
        covered: alias.covered,
        citation_count: citations.length
      };
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const key = typeof raw.level === 'string' ? raw.level.trim().toLowerCase() : '';
    const alias = COVERAGE_LEVELS[key];
    const score = Number.isFinite(raw.score)
      ? raw.score
      : alias?.score ?? (citations.length > 0 ? 0.7 : 0);
    return {
      score,
      level: alias ? key : raw.level ?? (score >= 0.6 ? 'medium' : score > 0 ? 'low' : 'none'),
      covered: raw.covered ?? alias?.covered ?? citations.length > 0,
      citation_count: raw.citation_count ?? citations.length
    };
  }
  if (Number.isFinite(raw)) {
    return {
      score: raw,
      level: raw >= 0.6 ? 'medium' : raw > 0 ? 'low' : 'none',
      covered: raw > 0,
      citation_count: citations.length
    };
  }
  const covered = citations.length > 0 && Boolean(String(answer ?? '').trim());
  return {
    score: covered ? 0.7 : 0,
    level: covered ? 'medium' : 'none',
    covered,
    citation_count: citations.length
  };
}

export function normalizePolicyRisk(raw, coverage) {
  let level = null;
  let flags = [];
  if (typeof raw === 'string') {
    level = raw;
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    level = raw.level ?? raw.risk ?? null;
    flags = raw.flags ?? raw.risk_flags ?? raw.issues ?? [];
  }
  level = String(level ?? '').trim().toLowerCase();
  if (level === 'blocked') level = 'high';
  if (!RISK_LEVELS.has(level)) {
    level = coverage?.level === 'blocked' ? 'high' : coverage?.covered ? 'low' : 'none';
  }
  if (coverage?.level === 'blocked') level = 'high';
  return {
    level,
    flags: Array.isArray(flags) ? flags : flags ? [flags] : [],
    fail_closed: level === 'high' || coverage?.level === 'blocked'
  };
}

function policyUnavailable(details = null) {
  return new AppError(
    503,
    'POLICY_UNAVAILABLE',
    '制度服务尚未集成，本轮离线运行不能回答制度事实。',
    details
  );
}

async function callPolicy(context) {
  const service = context.policyService;
  if (!service || (typeof service.answer !== 'function' && typeof service.retrieve !== 'function')) {
    throw policyUnavailable();
  }
  let result;
  try {
    if (typeof service.answer === 'function') {
      result = await service.answer(context.question);
    } else {
      result = await service.retrieve(context.question, { top_k: 3 });
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(502, 'POLICY_FAILED', '制度服务调用失败，请稍后重试或联系 HR。');
  }
  if (result === null || result === undefined) throw policyUnavailable();
  if (typeof result === 'string') {
    const answer = result.trim() || context.guardrails.uncovered_message;
    const coverage = normalizeCoverage(null, [], answer);
    return {
      answer: hideInternalPath(answer),
      citations: [],
      coverage,
      risk: normalizePolicyRisk(null, coverage),
      risk_flags: [],
      disclaimer: context.guardrails.disclaimer,
      uncovered: !result.trim()
    };
  }
  const citationCandidates = Array.isArray(result)
    ? [result]
    : [result.citations, result.results, result.sections, result.matches];
  const rawCitations =
    citationCandidates.find((value) => Array.isArray(value) && value.length > 0) ?? [];
  const citations = normalizeCitations(rawCitations, context.policySections);
  let answer = Array.isArray(result)
    ? ''
    : String(result.answer ?? result.text ?? result.message ?? '').trim();
  if (!answer) {
    const texts = citations
      .map((citation) => (typeof citation.text === 'string' ? citation.text.trim() : ''))
      .filter(Boolean)
      .slice(0, 3);
    if (texts.length > 0) answer = texts.join('\n');
  }
  const coverage = normalizeCoverage(
    Array.isArray(result) ? null : result.coverage,
    citations,
    answer
  );
  const risk = normalizePolicyRisk(
    Array.isArray(result) ? null : result.risk ?? result.risk_level,
    coverage
  );
  const uncovered = !answer || coverage.level === 'no_match' || coverage.level === 'blocked';
  if (!answer) answer = context.guardrails.uncovered_message;
  const riskFlags = Array.isArray(result.risk_flags) ? result.risk_flags : risk.flags;
  return {
    answer: hideInternalPath(answer),
    citations,
    coverage,
    risk,
    risk_flags: riskFlags,
    disclaimer:
      (!Array.isArray(result) && result.disclaimer) || context.guardrails.disclaimer,
    uncovered
  };
}

function selectContacts(context) {
  const types = new Set();
  for (const topic of context.classification.topicIds) {
    for (const type of CONTACT_TYPE_BY_TOPIC[topic] ?? []) types.add(type);
  }
  if (context.classification.contactMatched || types.size === 0) {
    for (const type of ['hr', 'it', 'admin', 'finance', 'safety', 'manager']) types.add(type);
  }
  const normalized = normalizeText(context.question);
  const ranked = context.contacts
    .filter((contact) => types.has(contact.type))
    .map((contact) => {
      let score = 0;
      if (contact.department === context.employee.department) score += 3;
      for (const topic of contact.topics ?? []) {
        if (normalized.includes(normalizeText(topic))) score += 2;
      }
      return { contact, score };
    })
    .sort((left, right) => right.score - left.score || left.contact.type.localeCompare(right.contact.type));
  const result = [];
  const seenTypes = new Set();
  for (const { contact } of ranked) {
    if (seenTypes.has(contact.type) && result.length >= 4) continue;
    seenTypes.add(contact.type);
    result.push(sanitizeContact(contact));
    if (result.length >= 6) break;
  }
  return result;
}

export async function runTool(tool, context) {
  switch (tool.handler) {
    case 'employee.query':
      return { employee: sanitizeEmployee(context.employee) };
    case 'tasks.list':
      return context.tasks.listTasks(context.employee.employee_id);
    case 'contacts.find':
      return {
        contacts: selectContacts(context),
        synthetic: true,
        notice: context.contactNotice
      };
    case 'policy.retrieve':
      return callPolicy(context);
    case 'training.list':
      return {
        trainings: context.trainings.map((training) => structuredClone(training)),
        relevant: context.classification.topicIds.includes('training')
          ? context.trainings.map((training) => training.training_id)
          : [],
        synthetic: true
      };
    case 'status.compute': {
      const listed = await context.tasks.listTasks(context.employee.employee_id);
      return { progress: listed.progress };
    }
    default:
      throw new AppError(400, 'TOOL_HANDLER_UNKNOWN', '工具处理器未在白名单内。', {
        handler: tool.handler
      });
  }
}

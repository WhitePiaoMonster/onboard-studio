import {
  INTENT_GROUPS,
  OTHER_EMPLOYEE_MARKERS,
  SENSITIVE_TERMS,
  isCapabilityRequest
} from './lexicon.mjs';
import { containsAny, normalizeText } from '../util/text.mjs';

const ONBOARDING_TASK =
  /(入职|报到|第一天|首日|入职当天)[^。！？]{0,16}(做什么|需要做|要做什么|干什么|准备什么|带什么|办什么)/u;
const TRAINING_SCHEDULE =
  /(培训|复训|课程)[^。！？]{0,12}(安排|计划|时间|什么时候|何时|日程|流程|怎么参加|在哪)/u;
const ACCOUNT_OPENING =
  /(账号|账户|权限|系统)[^。！？]{0,12}(怎么|如何|怎样|申请|开通|办理)|(怎么|如何|怎样|申请|开通|办理)[^。！？]{0,12}(账号|账户|权限|系统)/u;
const SPECIFIC_SYSTEM =
  /(OA|办公平台|邮箱|VPN|门禁|代码库|运维系统|财务系统|HR系统|人事系统|考勤系统|报销系统|工单系统|企业微信|钉钉|飞书)/iu;

const INFORMATION_SECURITY_TOPICS = new Set(['network', 'confidentiality']);
const RELATED_DOMAIN_FAMILIES = new Map([
  ['network', 'information_security'],
  ['confidentiality', 'information_security'],
  ['travel', 'travel_reimbursement'],
  ['reimbursement', 'travel_reimbursement']
]);
const GENERIC_SAFETY_TERM = normalizeText('安全');

function matchedGroups(question) {
  const normalized = normalizeText(question);
  return INTENT_GROUPS.filter((group) =>
    group.terms.some((term) => normalized.includes(normalizeText(term)))
  );
}

export function classifyQuestion(question, { employeeNames = [] } = {}) {
  const raw = String(question ?? '').trim();
  const normalized = normalizeText(raw);
  const groups = matchedGroups(raw);
  let domainTopics = groups.filter((group) => group.domain);
  const informationSecurityMatched = domainTopics.some((group) =>
    INFORMATION_SECURITY_TOPICS.has(group.id)
  );
  if (informationSecurityMatched) {
    domainTopics = domainTopics.filter((group) => {
      if (group.id !== 'safety') return true;
      const matchedTerms = group.terms.filter((term) => normalized.includes(normalizeText(term)));
      return !(matchedTerms.length === 1 && normalizeText(matchedTerms[0]) === GENERIC_SAFETY_TERM);
    });
  }
  const intentFamilyCount = new Set(
    domainTopics.map((group) => RELATED_DOMAIN_FAMILIES.get(group.id) ?? group.id)
  ).size;
  const contactMatched = groups.some((group) => group.id === 'contact');
  const taskMatched = groups.some((group) => group.id === 'task');
  const processMatched = groups.some((group) => group.id === 'process');
  const onboardingProcess = /(入职|试用期)[^。！？]{0,12}(流程|阶段|安排|多久|怎么走)/u.test(raw);
  const onboardingTask = ONBOARDING_TASK.test(raw);
  const trainingSchedule = TRAINING_SCHEDULE.test(raw);
  const accountOpening = ACCOUNT_OPENING.test(raw);
  const capabilityObjectMissing = accountOpening && !SPECIFIC_SYSTEM.test(raw);

  const sensitive = containsAny(raw, SENSITIVE_TERMS);
  const namedOther = employeeNames.some(
    (name) => name && normalized.includes(normalizeText(name))
  );
  const otherMarker = containsAny(raw, OTHER_EMPLOYEE_MARKERS);
  const personalSalary = /(我的|本人|我)[^。！？]{0,12}(工资|薪酬|薪资|收入)[^。！？]{0,12}(多少|明细|条|查询|具体)/u.test(raw);
  const privacy = (sensitive && (otherMarker || namedOther)) || personalSalary;
  const capability = isCapabilityRequest(raw);

  const connector = /[，,；;、]|分别|以及|还有|同时|另外|和/u.test(raw);
  const compound = intentFamilyCount >= 2 && (connector || normalized.length >= 28);

  let primary = 'policy';
  if (contactMatched) primary = 'contact';
  else if (taskMatched || onboardingProcess || onboardingTask || trainingSchedule) primary = 'task';

  const greetingOnly = /^(在吗|你好|您好|hi|hello|喂)$/u.test(normalized);
  const tooShort = normalized.length < 2;
  const needsClarification = greetingOnly || tooShort;

  return {
    primary,
    topics: domainTopics.map((group) => ({
      id: group.id,
      label: group.label,
      canonical: group.canonical
    })),
    topicIds: domainTopics.map((group) => group.id),
    compound,
    privacy,
    capability,
    sensitive,
    contactMatched,
    taskMatched,
    processMatched,
    onboardingProcess,
    onboardingTask,
    trainingSchedule,
    accountOpening,
    capabilityObjectMissing,
    needsClarification,
    question: raw
  };
}

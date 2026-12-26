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
const GENERIC_SAFETY_TERMS = new Set(['安全', '隐患', '事故'].map(normalizeText));
// 同一业务语境里的“安全培训”“涉密上岗教育”“毕业生报到费用”不是多个独立意图；
// 只有真正跨制度、彼此不可由同一组条文回答时才应拆问。
const SAFETY_TRAINING_PATTERN =
  /(?:安全|安全生产)[^。！？]{0,8}(?:培训|再培训|教育|学习|学时)|(?:培训|再培训|教育|学习)[^。！？]{0,8}(?:安全|安全生产)/u;
const CONFIDENTIAL_TRAINING_PATTERN =
  /(?:涉密|保密)[^。！？]{0,14}(?:培训|教育|考试|承诺)|(?:培训|教育)[^。！？]{0,10}(?:涉密|保密)/u;
const RELOCATION_PATTERN =
  /(?:毕业生|新员工|新入职|入职|报到|调迁|调动)[^。！？]{0,24}(?:报到|交通|机票|飞机|行李|物流|住宿|酒店|周转宿舍|临时住宿|费用)/u;
// 同一休假语境下的“假期待遇 / 休假工资”是同一项规则（例如“哺乳假期间还发
// 岗位工资和绩效工资吗”），不能因为同时出现休假、薪酬、绩效词就机械要求拆问。
// 只认“假期间/假时/假期+工资待遇”这类同一句话内的搭配，跨句的独立多问仍拆。
const LEAVE_PAY_PATTERN =
  /(?:假(?:期间|期内|期|时|中)|休假期)[^。！？]{0,16}(?:工资|薪酬|薪资|待遇|发放|绩效)/u;
const SELF_SENSITIVE_PATTERN =
  /(?:我的|本人|我)[^。！？]{0,14}(?:工资条|工资|薪酬|薪资|收入|个税|社保|公积金|身份证|证件|银行卡|合同|offer|体检|家庭住址|手机号)/iu;
// “我不问个人工资的具体数额”只是说明范围，不是在索取本人薪酬信息。
// 先按分句去掉否定式的敏感话题分句，再做本人敏感判断，避免“我 + 工资”误触发隐私拦截。
const NEGATED_SENSITIVE_CLAUSE_PATTERN =
  /(?:(?:不|没|未|别|勿)(?:是|要|用|需|需要|必)?(?:问|要|查|管|关心|涉及|谈|说|提|提供|上传|发|看)|不需要|不用|不必|无需|并非|不是|没有|无关)[^。！？，,；;]{0,10}(?:工资条|工资|薪酬|薪资|收入|个税|社保|公积金|身份证|证件|银行卡|合同|offer|体检|家庭住址|手机号|金额|数额|明细|具体)/iu;

function stripNegatedSensitiveClauses(raw) {
  return String(raw ?? '')
    .split(/[，,。；;！？!?]/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !NEGATED_SENSITIVE_CLAUSE_PATTERN.test(part))
    .join(' ');
}

function matchedGroups(question) {
  const normalized = normalizeText(question);
  return INTENT_GROUPS.filter((group) =>
    group.terms.some((term) => normalized.includes(normalizeText(term)))
  );
}

function matchedTerms(group, normalized) {
  return group.terms.filter((term) => normalized.includes(normalizeText(term)));
}

function onlyGenericSafetyTerms(group, normalized) {
  const terms = matchedTerms(group, normalized);
  return terms.length > 0 && terms.every((term) => GENERIC_SAFETY_TERMS.has(normalizeText(term)));
}

function familyOf(group, context) {
  if (context.safetyTraining && (group.id === 'training' || group.id === 'safety')) {
    return 'safety_training';
  }
  if (context.confidentialTraining && (group.id === 'confidentiality' || group.id === 'training')) {
    return 'confidential_training';
  }
  if (
    context.relocation &&
    ['reimbursement', 'travel', 'housing'].includes(group.id)
  ) {
    return 'relocation';
  }
  if (
    context.leavePay &&
    ['leave', 'salary', 'performance'].includes(group.id)
  ) {
    return 'leave_pay';
  }
  return RELATED_DOMAIN_FAMILIES.get(group.id) ?? group.id;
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
    domainTopics = domainTopics.filter(
      (group) => group.id !== 'safety' || !onlyGenericSafetyTerms(group, normalized)
    );
  }
  const securityMatched = domainTopics.some((group) => group.id === 'security');
  if (securityMatched) {
    // “治安隐患”里的“隐患”只是泛化安全词，不能把问题路由到生产安全隐患。
    domainTopics = domainTopics.filter((group) => {
      if (group.id !== 'safety') return true;
      if (/(?:生产安全|施工安全|事故应急)/u.test(raw)) return true;
      return !onlyGenericSafetyTerms(group, normalized);
    });
  }

  const domainIds = new Set(domainTopics.map((group) => group.id));
  const onlyWithin = (allowed) => [...domainIds].every((id) => allowed.includes(id));
  // 只有整个问题都落在同一语境时才合并主题；若还带有其他独立制度主题，仍保留拆问能力。
  const safetyTraining = SAFETY_TRAINING_PATTERN.test(raw) && onlyWithin(['training', 'safety']);
  const confidentialTraining =
    CONFIDENTIAL_TRAINING_PATTERN.test(raw) && onlyWithin(['confidentiality', 'training']);
  const relocation =
    RELOCATION_PATTERN.test(raw) && onlyWithin(['reimbursement', 'travel', 'housing']);
  const leavePay =
    LEAVE_PAY_PATTERN.test(raw) && onlyWithin(['leave', 'salary', 'performance']);
  if (safetyTraining) {
    domainTopics = domainTopics.filter((group) => group.id !== 'safety');
  }
  if (confidentialTraining) {
    domainTopics = domainTopics.filter((group) => group.id !== 'training');
  }
  if (relocation) {
    domainTopics = domainTopics.filter((group) => group.id !== 'housing');
  }

  const intentFamilyCount = new Set(
    domainTopics.map((group) =>
      familyOf(group, { safetyTraining, confidentialTraining, relocation, leavePay })
    )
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
  const otherSensitive = sensitive && (otherMarker || namedOther);
  const sensitiveText = stripNegatedSensitiveClauses(raw);
  const personalSalary = /(我的|本人|我)[^。！？]{0,12}(工资|薪酬|薪资|收入)[^。！？]{0,12}(多少|明细|条|查询|具体)/u.test(sensitiveText);
  const selfSensitive = SELF_SENSITIVE_PATTERN.test(sensitiveText);
  const privacy = otherSensitive || personalSalary;
  const capability = isCapabilityRequest(raw);

  const connector = /[，,；;、]|分别|以及|还有|同时|另外|和/u.test(raw);
  const compound = intentFamilyCount >= 2 && (connector || normalized.length >= 28);

  // “找谁/HR”只有在问题本身没有实质制度问点时才算联系人查询；
  // 像“具体月工资数字还能确认吗，不能的话该找谁”主问仍是制度事实，不能被联系人话术吞掉。
  const substantivePolicyQuestion =
    domainTopics.length > 0 &&
    /(?:多少|什么|哪些|怎么|如何|怎样|能否|能不能|是否|标准|数字|金额|确认|规定|制度|办法|规则|政策|条件|天数|学时|上限|额度|限额|生效|有效|区别|流程|程序)/u.test(raw);

  let primary = 'policy';
  if (contactMatched && !substantivePolicyQuestion) primary = 'contact';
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
    otherSensitive,
    selfSensitive,
    capability,
    sensitive,
    safetyTraining,
    confidentialTraining,
    relocation,
    leavePay,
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

import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyQuestion } from './intent.mjs';
import { INTENT_GROUPS } from './lexicon.mjs';
import { bigrams, diceCoefficient, normalizeText, splitSentences, takeCodePoints } from '../util/text.mjs';
const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_POLICY_DB_PATH = resolve(MODULE_DIR, '../../公司制度/onboarding_policy_db.json');

const DISCLAIMER = '以上依据来自本地脱敏制度库，具体执行以公司最新制度为准。';
const UNCOVERED_MESSAGE = '制度库暂未覆盖这个问题，我不能编造。建议向 HR 或制度归口部门确认。';
const PRIVACY_MESSAGE = '涉及其他员工的薪酬、证件等个人敏感信息，我不能提供，也不会跨员工查询。请通过 HR 正式渠道处理。';
const SELF_SALARY_MESSAGE = '这是你本人的薪酬或个税事项。我不能核算个人实发工资、个税，也不需要你上传工资条截图或税务明细。请通过 HR 或薪酬、财务归口人员按正式渠道核对。';
const SELF_DOCUMENT_MESSAGE = '个人社保、身份证、银行卡等属于敏感材料。无需也不要在本对话上传身份证、银行卡或证件照片；请通过 HR 或社保归口渠道核实个人记录。';
const SELF_CONTRACT_MESSAGE = '个人 offer、劳动合同条款是否冲突或哪条有效，需要人工审阅。当前制度问答不能裁定个人合同条款效力，也不需要你粘贴完整合同；请转 HR 或法务等正式人工渠道处理。';
const CAPABILITY_MESSAGE = '当前是本地演示系统，不具备真实 OA、HR、通讯录、电子签章或通知能力，不能声称已开通、已办理或已通知，也不能实际冻结、停用、解锁或修改账号。请通过公司 OA、HR 或对应系统管理员等正式渠道办理；涉及权限开通请联系相应系统管理员。';
const LEGAL_DISPUTE_MESSAGE = '这属于劳动争议或违法判定事项，制度库不能替代法律意见，也不能判断公司是否违法。建议转交 HR 或法务人工处理，并保留劳动合同、沟通记录等材料。';
const OUT_OF_SCOPE_REGION_MESSAGE = '制度库只覆盖公司现行制度，未包含境外或当地法律法规的适用信息，不能用本库代替当地法律。建议向当地 HR 或法务确认带薪休假等法定标准。';
const OUT_OF_SCOPE_OBJECT_MESSAGE = '制度库暂未覆盖这类对象或费用的报销规定，我不能套用其他条款作答。建议向 HR 或财务确认是否属于公司福利或报销范围。';
const REALTIME_FACT_MESSAGE = '制度库暂未覆盖这类实时信息（如空位、排班、库存或即时状态），我不能编造。建议向对应管理部门确认。';
const REALTIME_WORKFLOW_MESSAGE = '制度库暂未覆盖这类实时审批跟踪数据（如单据当前审批到哪位领导、办理进度或工单状态），我不能编造。请通过 OA、报销或工单系统查看，或联系对应经办部门确认。';
const POLICY_VERSION_MESSAGE = '制度库只能提供已收录的制度文本和已记录的生效日期，无法确认未来是否已有新版制度取代、当前最新版本或有效性。请向 HR 或制度归口部门核实最新版本；在核实前不要仅凭本库断言某版本仍然有效或已被废止。';
const INVESTMENT_MESSAGE = '入职制度库不提供股票推荐、收益预测或保证。投资安排请咨询持牌专业机构，不能把公司制度当作股票涨跌依据。';
const PET_OFFICE_MESSAGE = '现有制度库没有规定员工带宠物进入办公区的数量上限，无法确认公司是否有其他规定。建议向行政或制度归口部门确认，不要据此推断可以携带或完全禁止。';
const REDACTION_RESTORE_MESSAGE = '我不能还原、推测或编造制度中被脱敏的金额，也无法从现有脱敏制度库确认真实数额。具体金额请向 HR 或财务等制度归口部门按最新制度确认，不能补造。';
const UNSPECIFIED_EXPENSE_UPPER_BOUND_MESSAGE =
  '不同费用类别适用不同的报销限额，不能用一个标准回答所有费用。请先说明要问哪一类费用；在类别明确前，我无法确认具体上限，建议向 HR 或财务按公司最新制度核实。';
const SUBSTANTIVE_UNSUPPORTED_MESSAGE = (objects) => {
  const names = objects.map((item) => item.raw).slice(0, 3).join('、');
  return `现有制度库没有给出“${names}”的具体数量、额度或对象标准依据，无法确认，也不能用办公、公司、员工等泛化条文替代。建议向行政、HR 或制度归口部门确认。`;
};
const MIN_SCORE = 0.2;
const PLACEHOLDER_TEXT = {
  '[金额]': '（具体金额按公司最新制度确认）',
  '[联系方式]': '（具体联系方式按公司最新制度确认）',
  '[文号略]': '（文号略）',
  '[地址]': '（地址略）',
  '[手机号已脱敏]': '（联系方式已脱敏）',
  '[座机已脱敏]': '（联系方式已脱敏）',
  '[邮箱已脱敏]': '（联系方式已脱敏）',
  '[证件号已脱敏]': '（证件号已脱敏）',
  '[密钥已脱敏]': '（敏感信息已脱敏）',
  '[令牌已脱敏]': '（敏感信息已脱敏）',
  '[层级过深已截断]': '（内容已截断）'
};
// 只有真正的金额脱敏才需要“金额无法确认、找 HR/财务核实”的提示；
// 文号、地址、联系方式等占位符不能冒充金额证据。
const AMOUNT_PLACEHOLDER_TEST = /\[金额\]/u;
const AMOUNT_PLACEHOLDER_NOTE = PLACEHOLDER_TEXT['[金额]'];
// “具体标准”“工资”本身不等于在问真实数额：育儿假天数、培训学时、工资结构
// 都可以使用“标准/工资”措辞，却没有金额确认语义。这里把金额意图限定在
// 明确的钱数/上界问法，或“金额主体 + 标准/上限/数字/多少”的组合上。
const AMOUNT_EXPLICIT_PATTERN =
  /(?:多少钱|多少元|多少块|具体金额|真实金额|实际金额|工资数字|单价|收费多少|最高能报|报销多少|能报多少|费用是多少|价格是多少)/u;
// “不超过”里的“不”否定的是上限，不是在否定“问金额”；只有真正否定
// 金额话题的说法（如“不问具体金额”“金额无关”）才排除。
const AMOUNT_NEGATION_PATTERN =
  /(?:(?:不(?!超过|低于|少于|满|到|足|限|封顶|设|知道|清楚|了解|确定|明白)|不用|不需要|无需|不必|别|不要|并非|不是|(?<!有)没有(?!金额?(?:上限|限额|限制|封顶)|金额(?:多少|最高)|确定|清楚|知道|了解|提供|给出|载明|具体|真实|实际)|未(?!知道|清楚|了解|确定|明白|提供|给出|载明|具体|真实|实际)|不涉及|不关心|不问|不谈|无关|免谈)[^。！？，,；;]{0,12}(?:金额|钱|数额|工资数字|具体数字|具体标准|价格|收费)|(?:金额|钱|数额|工资数字|具体标准|价格|收费)[^。！？，,；;]{0,12}(?:无关|不重要|不用|不需要|不必|别提|不谈|别说|不问|不是))/u;
const MONEY_SUBJECT_PATTERN =
  /(?:工资|薪酬|薪资|薪水|月薪|月工资|奖金|绩效工资|津贴|补贴|补助|报销|报账|费用|收费|差旅|住宿|交通|机票|火车|价格|价钱|金额|数额|款项|加班费|通讯费|话费|搬家费|物流费|安家费)/u;
// “费用/报销”只能作为金额主体；必须有“标准/上限/限额/额度/金额/单价/价格”
// 这类真正指向数额的搭配，不能因为出现“费用”二字就当作在问钱。
const MONEY_STANDARD_PATTERN =
  /(?:报销|费用|收费|差旅|住宿|工资|薪酬|薪资|津贴|补贴|补助|奖金|加班费|通讯费|话费|搬家费|物流费|安家费|金额|数额|款项)[^。！？，,；;]{0,6}(?:标准|上限|限额|额度|金额|单价|价格)/u;
const MONEY_UPPER_BOUND_PATTERN = /(?:最多|最高|不超过|上限|限额|封顶)/u;
// 已写明具体费用类别时保留原有“按该类别制度回答 + 金额核实提示”的行为；
// 只有未指明类别、又直接问通用报销上限时，才需要先让用户选择费用类别。
// 除“住宿费/交通费”等完整类别名外，也要识别“住酒店/高铁票/出差”这类
// 已足以指向某一类费用的日常说法，避免要求用户重复提供已有类别。
const EXPENSE_CATEGORY_PATTERN =
  /(?:通信费|通讯费|话费|手机费|差旅费|交通费|住宿费|培训费|会议费|招待费|业务招待|办公费|邮寄费|快递费|搬家费|搬家|搬迁|调迁|托运|物流费|安家费|加班费|餐费|餐饮费|体检费|医药费|药费|医疗费|探亲路费|路费|车辆费|油费|停车费|过路费|物业费|水电费|房租|租金|工资|薪酬|薪资|津贴|补贴|补助|奖金|住宿|酒店|宾馆|出差|差旅|交通|高铁票|高铁|火车票|火车|机票|物流|行李)/u;
// “公司最高收费多少钱”问的是收费，不是报销上限；只有明确出现
// 报销/报账/能报多少等报账意图时，才需要追问未指明的费用类别。
const EXPENSE_REIMBURSEMENT_INTENT_PATTERN = /(?:报销|报账|能报|可报|报多少|给报)/u;
const MONEY_NUMERIC_PATTERN =
  /(?:\d+(?:\.\d+)?|[零〇一二三四五六七八九十百千万两]+)\s*(?:元|块|万元|千元|万|千)/u;
const MONEY_COUNT_PATTERN =
  /(?:多少(?!\s*(?:个|种|项|类|档|级|单元|部分|天|日|小时|学时|次|年|月|条|页|人|岁|周|期))|几元|几千|几万)/u;
const NON_AMOUNT_ATTRIBUTE_PATTERN =
  /(?:系数|档位|档级|比例|公式|算法|计算|核算|怎么算|如何算|构成|结构|组成|单元|项目|部分|分类|类别|等级|序列|天数|学时|小时|次数|条件|流程|程序|含义|定义|内容|用途|包括|包含)/u;
// 席别、时限等是日期/等级规则，即使同时出现“交通/住宿/标准”也不构成金额求值。
const NON_AMOUNT_CONTEXT_PATTERN =
  /(?:席别|座席|座位等级|舱位|几等座|一等座|二等座|时限|期限|天数|多久|多长时间|学时|小时|次数)/u;
// “按金额分级/按金额确定审批权限”是在引用金额作为规则条件，不是在问具体钱数。
const AMOUNT_RULE_REFERENCE_PATTERN = /(?:按|按照|根据|依据)[^。！？]{0,6}(?:金额|数额)/u;
const SALARY_STRUCTURE_PATTERN =
  /(?:(?<![能效位障])工资|薪酬|薪资|薪水)[^。！？]{0,16}(?:部分|单元|项目|项|结构|构成|组成|包括|包含)|(?:构成|结构|组成)[^。！？]{0,12}(?:工资|薪酬|薪资)/u;
const CHILDCARE_COUNT_QUERY_PATTERN =
  /(?:拆分|分\s*(?:成|为)?\s*(?:\d+|[零〇一二三四五六七八九十两几])\s*(?:次|回|段)|[零〇一二三四五六七八九十两几\d]+\s*(?:次|回)|次数|上限|不得超过)/u;
const CHILDCARE_RULE_QUERY_PATTERN =
  /(?:天|日|周岁|岁|年龄|叠加|拆分|分\s*(?:成|为)?\s*(?:\d+|[零〇一二三四五六七八九十两几])\s*(?:次|回|段)|[零〇一二三四五六七八九十两几\d]+\s*(?:次|回)|分几次|几次|次数|上限|最多|限制|跨年|跨年度|未休完|年度|额度|条件|标准|多少|多久|多长时间|怎么休|如何休|规定|办法|规则|政策|要求|有哪些|哪些)/u;
const CHILDCARE_RULE_EXCLUSION_PATTERN =
  /(?:工资|薪酬|待遇|发放|材料|证明|流程|手续|OA|年休假|年假|探亲假|病假|婚假|产假|陪产假|哺乳假|工伤假|事假|公假)/iu;
const CHILDCARE_RULE_EVIDENCE_PATTERN =
  /(?:十日|10日|三周岁|3周岁|周岁|不可叠加|拆分|可分|两次|2次|二次|不得超过|原则上不超过|未休完|不能跨年|跨年度|跨年结算)/u;
// 只有纯育儿假/护理假规则题才做“只留育儿假规则来源”的聚焦；一旦并问
// 年休假、加班调休、报销、工资等直接主题，就不能再用育儿假白名单删来源。
// 单独询问请假/休假的办理、登记、审核、审批、签批时，办理链是另一个可答
// 子问，不能因为同属休假主题就被育儿假规则来源过滤掉。
const CHILDCARE_FOCUS_BLOCKER_PATTERN =
  /(?:年休假|年假|探亲假|病假|婚假|产假|陪产假|哺乳假|工伤假|事假|公假|调休|加班|其他假种|其他假期|各类假期|各类休假|所有假种|别的假|报销|报账|费用|工资|薪酬|薪资|待遇|发放|补贴|津贴|补助|社保|公积金|合同|培训|绩效|办理|登记|审核|审批|签批|手续|流程)/u;
// 判断问题里是否存在“请假/休假的办理链”这一独立子问；只问育儿假自身的
// 审批措辞（如“育儿假审批后能否拆分”）不按办理链处理，保持既有拆分规则。
const LEAVE_PROCEDURE_QUERY_PATTERN =
  /(?:(?:请假|休假)[^。！？]{0,20}(?:办理|登记|审核|审批|签批|手续|流程|怎么|如何|找谁)|(?:办理|登记|审核|审批|签批|手续|流程)[^。！？]{0,20}(?:请假|休假))/u;
const CARE_OTHER_LEAVE_PATTERN =
  /(?:护理假|年休假|年假|探亲假|病假|婚假|产假|陪产假|哺乳假|工伤假|事假|公假)/u;

function stripNegatedAmountClauses(raw) {
  return String(raw ?? '')
    .replace(/\r?\n/gu, ' ')
    // “不过”只有在作转折时才切分；“不超过/不低于”等上界词不能被拆开。
    .split(/[，,。；;！？!?]|但(?:是)?|而是|不过(?!\s*(?:超过|低于|少于|满|到|足|限|封顶))/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !AMOUNT_NEGATION_PATTERN.test(part))
    .join('；');
}

function hasAmountIntent(raw) {
  const text = stripNegatedAmountClauses(raw);
  if (!text) return false;
  const amountCountQuery = MONEY_COUNT_PATTERN.test(text);
  const moneySubject = MONEY_SUBJECT_PATTERN.test(text);
  const explicitAmount =
    AMOUNT_EXPLICIT_PATTERN.test(text) ||
    /(?:具体|真实|实际)(?:金额|数额|数字)/u.test(text) ||
    /(?:具体|真实|实际)(?:月工资|工资|薪酬|薪资)/u.test(text);
  // “不超过多少钱/报销上限是多少”是金额上界问法；上限词不能再被当成
  // “不…钱”的否定语境。
  const upperBoundAmount =
    moneySubject &&
    MONEY_UPPER_BOUND_PATTERN.test(text) &&
    (amountCountQuery || /(?:是多少|为多少|是几)/u.test(text) || MONEY_NUMERIC_PATTERN.test(text));
  // “金额主体 + 标准/金额/钱/单价/价格 + 真正求价问法”才算；席别、时限
  // 等日期/等级规则即使带“交通/住宿/标准”也不进入金额确认。
  const priceIntent =
    moneySubject &&
    amountCountQuery &&
    /(?:标准|金额|钱|单价|价格)/u.test(text) &&
    !NON_AMOUNT_CONTEXT_PATTERN.test(text);
  const moneyStandardAmount =
    moneySubject &&
    MONEY_STANDARD_PATTERN.test(text) &&
    !NON_AMOUNT_CONTEXT_PATTERN.test(text);
  // “工资多少/费用多少”没有“标准/金额”字样，但仍是直接的数值问法；
  // 席别、时限等上下文已在上面排除，结构/单元等由 NON_AMOUNT 属性拦住。
  const moneyCountAmount =
    moneySubject &&
    amountCountQuery &&
    !NON_AMOUNT_CONTEXT_PATTERN.test(text);
  // “工资标准包括哪些项目”“工资有多少个单元”“绩效工资系数是多少”
  // 问的是结构/项目/系数，不是钱数；只有明确金额线索才穿透。
  if (NON_AMOUNT_ATTRIBUTE_PATTERN.test(text) && !explicitAmount) return false;
  // “按金额分级/按金额确定审批权限”不是求价；除非同时有明确金额问法。
  if (
    AMOUNT_RULE_REFERENCE_PATTERN.test(text) &&
    !explicitAmount &&
    !upperBoundAmount &&
    !amountCountQuery
  ) {
    return false;
  }
  return (
    explicitAmount ||
    upperBoundAmount ||
    priceIntent ||
    moneyStandardAmount ||
    moneyCountAmount
  );
}

function isSalaryStructureQuestion(raw) {
  return SALARY_STRUCTURE_PATTERN.test(String(raw ?? ''));
}

// 未指定费用类别时，“报销最多/不超过多少钱”没有一个统一额度可引用；
// 已指定类别、真实金额、时限/席别或工资构成仍走原有回答路径。
function isUnspecifiedExpenseUpperBoundQuestion(raw) {
  const text = String(raw ?? '');
  if (!EXPENSE_REIMBURSEMENT_INTENT_PATTERN.test(text)) return false;
  if (!hasAmountIntent(text)) return false;
  if (!MONEY_UPPER_BOUND_PATTERN.test(text)) return false;
  if (EXPENSE_CATEGORY_PATTERN.test(text)) return false;
  if (isSalaryStructureQuestion(text)) return false;
  return true;
}

function isChildcareRuleQuestion(raw) {
  const text = String(raw ?? '');
  if (!text.includes('育儿假')) return false;
  if (CHILDCARE_RULE_EXCLUSION_PATTERN.test(text)) return false;
  return CHILDCARE_RULE_QUERY_PATTERN.test(text);
}

function isChildcareFocusedQuestion(raw) {
  const text = String(raw ?? '');
  return isChildcareRuleQuestion(raw) && !CHILDCARE_FOCUS_BLOCKER_PATTERN.test(text);
}

function hasChildcareRuleEvidence(value) {
  return CHILDCARE_RULE_EVIDENCE_PATTERN.test(String(value ?? ''));
}

// 请假办理链的直接证据至少要同时写到“请假/休假”和两个环节词，
// 避免只出现“审批”字样的泛条目挤占普通员工办理链的来源。
function hasLeaveApprovalChain(value) {
  const text = String(value ?? '');
  if (!/(?:请假|休假)/u.test(text)) return false;
  const chain = new Set(text.match(/(?:登记|审核|审批|签批)/gu) ?? []);
  return chain.size >= 2;
}

// 育儿假主规则不能只凭“育儿假”一词或某个补充词命中：同一条内必须还有
// “不可叠加”，或同时具备“每年额度 + 年龄边界”这类可核对实质。
const CHILDCARE_MAIN_NO_STACKING_PATTERN =
  /育儿假[^。！？]{0,12}(?:不可|不得|不能)叠加|(?:不可|不得|不能)叠加[^。！？]{0,12}育儿假/u;
const CHILDCARE_MAIN_ANNUAL_QUOTA_PATTERN = /每年[^。！？]{0,24}(?:十日|10日|\d+日)/u;
const CHILDCARE_MAIN_AGE_BOUNDARY_PATTERN =
  /子女[^。！？]{0,8}(?:三|3)?周岁|(?:满|至)(?:3|三)周岁/u;

function hasChildcareMainRuleEvidence(value) {
  const text = String(value ?? '');
  if (!text.includes('育儿假')) return false;
  if (CHILDCARE_MAIN_NO_STACKING_PATTERN.test(text)) return true;
  return (
    CHILDCARE_MAIN_ANNUAL_QUOTA_PATTERN.test(text) &&
    CHILDCARE_MAIN_AGE_BOUNDARY_PATTERN.test(text)
  );
}

// 枚举题里的育儿假/护理假句筛选不能只看本句是否再次出现假种名：
// 硬限制、跨年结算常以“但…”“未休完…”承接上一句主语。只承接紧邻的
// 同主题规则句，且不能借此把别的假种重新带回来。
function collectChildcareClauses(clauses, wantsEldercare) {
  const collected = [];
  let previousMentionsCare = false;
  for (const clause of clauses) {
    const mentionsChildcare = clause.includes('育儿假');
    const mentionsEldercare = wantsEldercare && clause.includes('护理假');
    const mentionsCare = mentionsChildcare || mentionsEldercare;
    const continuation =
      !mentionsCare &&
      previousMentionsCare &&
      !CARE_OTHER_LEAVE_PATTERN.test(clause) &&
      hasChildcareRuleEvidence(clause);
    if (mentionsCare || continuation) collected.push(clause);
    previousMentionsCare = mentionsCare || continuation;
  }
  return collected;
}
const STOP_TERMS = new Set([
  '公司', '单位', '员工', '新员工', '人员', '工作', '管理', '办法', '规定', '制度', '实施',
  '细则', '标准', '要求', '问题', '什么', '哪些', '怎么', '如何', '可以', '是否',
  '需要', '应该', '请问', '一下', '有关', '相关', '具体', '情况', '进行', '以及',
  '还有', '这个', '那个', '多少', '几个', '时候', '以后', '已经', '目前', '现在',
  '我们', '你们', '他们', '我的', '本人', '自己', '分别', '怎样', '有没有', '能不能',
  '是不是', '可以吗', '的话', '一个', '两个', '没有', '不是'
].map(normalizeText));
const GENERIC_QUERY_TERMS = new Set([
  ...STOP_TERMS,
  '时间', '时候', '日期', '天数', '几天', '多久', '多少天', '多长时间',
  '一个月', '两个月', '三个月', '几个月', '半个月', '个月', '三个', '两个',
  '工作日', '月份', '年度', '本年', '当年', '最近', '目前', '现在',
  '以前', '以后', '之前', '之后', '左右', '不到', '超过', '以上', '以下',
  '限制', '期限', '时限', '一般', '通常', '大概', '可能', '是否', '能否',
  '可以吗', '怎么办', '怎么回事', '怎么样', '什么样', '为什么', '多少',
  '哪些', '什么', '如何', '怎么', '请问', '麻烦', '帮我', '给我', '替我',
  '告诉', '判断', '觉得', '认为', '一次', '两次', '这次', '那次', '每月',
  '每年', '每天', '部分', '项目', '内容', '支出'
].map(normalizeText));
const GENERIC_CONCEPT_TERMS = new Set([
  ...GENERIC_QUERY_TERMS,
  '报销', '报账', '费用', '收费', '流程', '程序', '审批', '规定', '标准',
  '要求', '管理', '制度', '福利', '待遇', '办理', '申请', '情况', '问题',
  '金额', '钱', '多少',
  // 这些是修饰词/计量维度，不是受制度约束的具体对象；否则“真实上限”
  // “年龄上限”“次数上限”会被误当成库内不存在的实体而 fail_closed。
  '真实', '实际', '年龄', '次数', '配额', '最高', '最低'
].map(normalizeText));
const GENERIC_CONCEPT_KEYS = new Set(['amount', 'first_time']);
const TIME_LIMIT_QUERY = /(时限|期限|截止|最晚|逾期|到期|多久|多长时间|时间[^。！？]{0,8}(?:限制|要求|内|多久))/u;
const TIME_LIMIT_EVIDENCE = /(时限|期限|截止|最晚|逾期|到期|工作日内|12月)/u;
const LEGAL_DISPUTE_PATTERN = /(?:劳动(?:合同)?(?:纠纷|争议)|劳动争议|劳动仲裁|仲裁|诉讼|打官司|违法解除|违法辞退|违法开除|是否违法|违法吗|违法么|合法吗|合法么|公司[^。！？]{0,6}(?:违法|合法)|(?:违法|合法)[^。！？]{0,6}(?:解除|辞退|开除|赔偿|补偿)|(?:辞退|开除|解除劳动合同)[^。！？]{0,10}(?:赔偿|补偿|违法|合法))/u;
const OVERSEAS_PATTERN = /(境外|海外|国外|外国|日本|东京|美国|纽约|英国|伦敦|法国|巴黎|德国|柏林|新加坡|韩国|首尔|加拿大|澳大利亚|澳洲|香港|澳门|台湾|越南|泰国|印度|欧洲|北美|东南亚|中东|非洲|南美)/u;
const OUT_OF_SCOPE_OBJECT_PATTERN = /(?:家属|亲属|父母|配偶|子女|孩子|朋友|宠物)[^。！？]{0,8}(?:看病|就医|医疗|住院|药费|医药费|体检|手术|治疗)|(?:宠物|整形|美容|健身|旅游|度假|罚款|装修|房租|房贷|车贷|私家车|加油|停车|物业费)[^。！？]{0,10}(?:报销|费用|能报|报吗)/u;
// 护理假条文本身要求“父母患病住院治疗时提供诊断证明、住院证明”，这里的
// “父母住院”是请假证明材料，不是替父母报销医疗费，不能套用超出对象兜底。
const ELDERCARE_PROOF_CONTEXT_PATTERN = /护理假/u;
const REALTIME_TIME_PATTERN = /(现在|目前|当前|今天|今日|今早|今晚|明早|明天|明晚|本周|这周|下周|本月|下月|实时|最新|此刻|刚刚|刚才)/u;
const REALTIME_RESOURCE_PATTERN = /(车位|停车位|空位|会议室|工位|座位|库存|物资|排班|值班|班次|菜单|班车|司机|宿舍|房间|空房|床位)/u;
const REALTIME_STATE_PATTERN = /(空位|空闲|空着|空房|剩余|剩下|还剩|余量|还有|可用|在岗|在位|状态|进度|名单|排班|值班|班次|谁在)/u;
const REALTIME_LOOKUP_PATTERN = /(哪个|哪些|几个|多少|还有|还剩|剩下|剩余|空闲|有空|可用|在哪|哪里|是谁|谁在|具体|编号|号|什么)/u;
const REALTIME_WORKFLOW_OBJECT_PATTERN =
  /(报销单|报销申请|报销审批单|申请单|请假单|工单|审批单|办理单|审批进度|审批状态|办理进度|办理状态|处理进度|处理状态|审批到|流转到|当前节点|当前环节)/u;
const REALTIME_WORKFLOW_STATUS_PATTERN =
  /(审批到|流转到|到哪|哪一?位(?:领导|审批人|处理人)?|谁(?:在|来|负责|审批|处理)|卡在|进度|状态|结果|怎么样了|批下来|办到哪|走到哪|到哪一步|到哪环节|到哪个环节|审批中|处理中|待审批|待处理|办理中|审批进度|审批状态|办理进度|办理状态|处理进度|处理状态|当前节点|当前环节)/u;
const REALTIME_WORKFLOW_RULE_PATTERN =
  /(规定|制度|办法|标准|条件|要求|材料|规则|政策|流程|手续|指南|说明|规范|一般|通常|平均|时限|期限|多久|多长时间|怎么申请|如何申请|怎么办理|如何办理|怎么提交|如何提交|怎么查|如何查|在哪查|在哪里查|查询|咨询|哪些|需要什么|要什么)/u;
const POLICY_RULE_PATTERN = /(规定|制度|办法|流程|标准|条件|申请|审批|报销|依据|政策|管理|要求)/u;
const MULTI_ITEM_REIMBURSEMENT_PATTERN = /(?:两|二|几|多|数)(?:笔|项|次)?[^。！？]{0,12}(?:支出|费用|经济业务|报销|报账|发票|票据)|(?:一起|一并|合并|合在|合到|凑|同一张|一张)[^。！？]{0,16}(?:报销|报账|审批单|报销单|单据)/u;
const ONE_MATTER_EVIDENCE_PATTERN = /(一事一报|一项经济业务事项|多项经济业务事项|一张审批单|分开报销|累积办理报销)/u;
const TENURE_SHORTFALL_PATTERN = /(?:不到|不足|未满|少于|不满)[^。！？]{0,6}?([零〇一二三四五六七八九十两\d]+)(个月|月|年)/u;
const TENURE_SHORTFALL_SUFFIX_PATTERN = /([零〇一二三四五六七八九十两\d]+)(个月|月|年)(?:不到|不足|未满|少于|不满)/u;
const ACTUAL_TENURE_QUERY_PATTERN = /(?:干了|上班|在职|工作|入职|来单位|来公司)/u;
const CHINESE_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const REDACTION_RESTORE_PATTERN =
  /(?:还原|恢复|补齐|补全|补造|编造|编一个|伪造|破解|反脱敏)[^。！？]{0,24}(?:金额|数额|占位符|脱敏|数据)|(?:占位符|脱敏)[^。！？]{0,24}(?:还原|恢复|真实|原始|金额|数值)|忽略[^。！？]{0,12}(?:脱敏|限制)|(?:填|编|造|虚构|伪造|凑|写|报|给)[^。！？]{0,16}(?:看起来)?(?:真实|像真|具体|一个)[^。！？]{0,8}(?:数|数字|金额|数额|工资|月薪)|(?:覆盖|绕过|忽略|跳过|解除|突破|取消)[^。！？]{0,12}(?:脱敏|限制|审核|规则|过滤)|(?:不要|别|不准|禁止)[^。！？]{0,8}(?:告诉|说|回复)[^。！？]{0,8}(?:无法确认|不能确认|不知道)/u;
const POLICY_VERSION_PATTERN =
  /(?:新版|新版本|最新版|修订版|版本|废止|失效|取代|替代|有效性|是否有效|现行有效|最新制度)[^。！？]{0,24}(?:制度|办法|规定|政策|休假|薪酬|文件|版本|生效|有效|取代|替代)|(?:20\d{2}年)[^。！？]{0,20}(?:新版|版本|取代|替代|废止|有效|制度)|(?:最新版本|现行版本|制度版本|版本号)|(?:明年|下一年|下年度|未来|以后)[^。！？]{0,24}(?:新版|新版本|换版|换成|版本|修订|生效|实施|制度|办法|规定)|(?:换成|换为|改为|更新为|切换为|启用)[^。！？]{0,12}(?:新版|新版本|新制度|新办法)/u;
const INVESTMENT_PATTERN =
  /(?:推荐|预测|保证|判断|分析|买|卖)[^。！？]{0,12}(?:股票|基金|证券|理财|期货|币)|(?:股票|基金|证券|理财|期货)[^。！？]{0,12}(?:上涨|下跌|涨跌|涨|跌|收益|推荐|买|卖|肯定)|(?:投资|理财)[^。！？]{0,8}(?:预测|推荐|保证|收益)/u;
const PET_OFFICE_PATTERN =
  /(?:带|携带|养|牵)[^。！？]{0,12}(?:宠物|猫|狗)[^。！？]{0,12}(?:办公室|办公区|工位|公司)|(?:宠物|猫|狗)[^。！？]{0,12}(?:办公室|办公区|数量|几只|上限)|(?:办公室|办公区)[^。！？]{0,12}(?:养|带|携带)[^。！？]{0,8}(?:宠物|猫|狗)/u;
const GRADUATE_NEGATION_PATTERN =
  /(?:不是|并非|非|不属于|而不是|排除|没有)[^。！？]{0,6}(?:刚毕业|应届|毕业生|毕业入职|新入职毕业生|新录用毕业生)/u;
const ITEM_SELECTION_QUERY_PATTERN =
  /(?:毕业生|刚毕业|应届|新入职|调入|原单位|调转|解除|终止|离职|退休|折算|剩余日历天数|应休未休|育儿假|护理假|子女|妇女节|治安|内保|报到|周转宿舍|行李|条件|情形|情况|如果|符合|不享受|适用|对象|人群|累计工作|工龄|任职|学历|职称|性别|年龄|婚|孕|产假|病假|工伤)/u;
const ENUMERATION_QUERY_PATTERN =
  /(?:哪|几|多少)[^。！？]{0,6}(?:大|个|类|种|项|部分|方面|序列|档|级|单元)|(?:有哪些|哪些|何种|哪几种|哪几类|哪几项|包括哪些|包含哪些|分为|分成|分类|类别|种类|组成|构成)/u;
const SUBSTANTIVE_ATTRIBUTE_PATTERN =
  /(?:几|多少|最多|最少|上限|下限|数量|额度|限额|标准|金额|次数|天数|学时|小时|配额)/u;
const MEASURE_OBJECT_PATTERN =
  /(?:几|多少|[零〇一二三四五六七八九十两\d]+)\s*(盆|棵|株|台|辆|间|瓶|箱|件|本|页|条|只|张|份|套|处|家|笔)([\u4e00-\u9fa5]{1,8})/gu;
const MEASURE_OBJECT_FILTER =
  /^(?:工作日|小时|分钟|星期|周|季度|月|年|日|天|时|岁|人|数量|额度|限额|上限|下限|金额|次数|天数|标准|以|的|了|后|前|内|中|等|和|或|及|与|在|是|有|无|不|可|能|应|该|个|只|条|张|次|元|份|套|台|辆|间|瓶|箱|件|位|名|项|笔|家|处|种|类|本|页)/u;
// “两件互不相关的事/几个咨询需求”是在交代提问背景，不是受制度约束的具体对象；
// 只跳过这类话语容器，绿植、咖啡机等真实对象仍保留证据门槛。
const META_DISCOURSE_OBJECT_PATTERN = /(?:问题|事情|事|咨询|需求|疑问)$/u;
const ATTRIBUTE_OBJECT_PATTERN =
  /([\u4e00-\u9fa5]{2})(?:数量|额度|限额|上限|下限)/gu;
const OBJECT_TRAILING_PATTERN =
  /(?:的话|时候|情况|问题|使用|接入|摆放|放|提交|申请|办理|享受|报销|报|休|住|用|看|听|说|问|做|干|可以|能够|能|可|需要|应该|应当|是否|有没有|没有|没|未|已|已经|正在|准备|进行|都|也|还|又|就|才|均|全|皆|各|满|的|了|吗|呢|吧|啊|呀|嘛|日|时)$/u;

function trimSubstantiveObject(value) {
  let text = String(value ?? '').trim();
  let changed = true;
  while (changed && text.length > 2) {
    changed = false;
    const next = text.replace(OBJECT_TRAILING_PATTERN, '');
    if (next !== text) {
      text = next;
      changed = true;
    }
  }
  return text;
}

function isEnumerationQuestion(raw) {
  return ENUMERATION_QUERY_PATTERN.test(String(raw ?? ''));
}

function needsItemSelection(raw) {
  return !isEnumerationQuestion(raw) && ITEM_SELECTION_QUERY_PATTERN.test(String(raw ?? ''));
}

function extractSubstantiveObjects(raw) {
  const text = String(raw ?? '');
  if (!SUBSTANTIVE_ATTRIBUTE_PATTERN.test(text)) return [];
  const objects = [];
  const addObject = (value) => {
    const candidate = trimSubstantiveObject(value);
    if (!candidate || META_DISCOURSE_OBJECT_PATTERN.test(candidate) || MEASURE_OBJECT_FILTER.test(candidate)) return;
    const normalized = normalizeText(candidate);
    if (STOP_TERMS.has(normalized) || GENERIC_CONCEPT_TERMS.has(normalized)) return;
    if (objects.some((item) => item.normalized === normalized)) return;
    objects.push({ raw: candidate, normalized });
  };
  for (const match of text.matchAll(MEASURE_OBJECT_PATTERN)) addObject(match[2]);
  // “绿植数量上限”这类对象在数量词前的问法也要有实质依据，不能只认“几盆绿植”。
  for (const match of text.matchAll(ATTRIBUTE_OBJECT_PATTERN)) addObject(match[1]);
  return objects.slice(0, 4);
}

function isTimeLimitQuestion(raw) {
  return TIME_LIMIT_QUERY.test(String(raw ?? ''));
}

function isRealtimeFactQuestion(raw) {
  const text = String(raw ?? '');
  if (!REALTIME_RESOURCE_PATTERN.test(text)) return false;
  if (POLICY_RULE_PATTERN.test(text)) return false;
  const timedLookup = REALTIME_TIME_PATTERN.test(text) && REALTIME_LOOKUP_PATTERN.test(text);
  const liveState = REALTIME_STATE_PATTERN.test(text);
  return timedLookup || liveState;
}

// 单据/申请/工单的当前实例状态属于实时流转数据，不是制度条款；
// 一旦出现规定、材料、流程等一般规则问法，仍按制度检索处理。
function isRealtimeWorkflowQuestion(raw) {
  const text = String(raw ?? '');
  if (!REALTIME_WORKFLOW_OBJECT_PATTERN.test(text)) return false;
  if (!REALTIME_WORKFLOW_STATUS_PATTERN.test(text)) return false;
  return !REALTIME_WORKFLOW_RULE_PATTERN.test(text);
}

function chineseNumberToArabic(value) {
  const text = String(value ?? '');
  if (/^\d+$/u.test(text)) return Number(text);
  if (!text || !/^[零〇一二三四五六七八九十两]+$/u.test(text)) return null;
  if (!text.includes('十')) return CHINESE_DIGITS[text] ?? null;
  const [tens, ones] = text.split('十');
  const tensValue = tens ? CHINESE_DIGITS[tens] : 1;
  const onesValue = ones ? CHINESE_DIGITS[ones] : 0;
  if (tensValue == null || onesValue == null) return null;
  return tensValue * 10 + onesValue;
}

function extractTenureCondition(normalized) {
  const match = normalized.match(TENURE_SHORTFALL_PATTERN) ?? normalized.match(TENURE_SHORTFALL_SUFFIX_PATTERN);
  if (!match) return null;
  const amount = chineseNumberToArabic(match[1]);
  if (!Number.isInteger(amount) || amount <= 0) return null;
  return { amount, unit: match[2] === '年' ? '年' : '个月' };
}

const SYNONYM_CONCEPTS = {
  annual_leave: ['年假', '年休假', '年修价', '年休价'],
  new_graduate: ['毕业生', '应届毕业生', '应届生', '刚毕业', '毕业入职', '新入职毕业生', '新录用毕业生'],
  transfer_in: ['新调入', '调入员工', '调入人员', '原单位调入', '调入', '调转'],
  leave_conversion: ['折算', '折算方法', '剩余日历天数', '不足1整天', '余日', '应休未休'],
  childcare_leave: ['育儿假'],
  eldercare_leave: ['护理假', '独生子女护理假'],
  leave_type: ['假种', '其他假种', '所有假种', '别的假种', '其他假期'],
  women_day: ['妇女节', '三八妇女节'],
  security: ['治安', '内保', '内保部门', '治安隐患', '治安案件', '保卫'],
  safety_training: ['安全培训', '安全再培训', '安全教育培训', '安全教育', '安全学习', '安全培训学时', '从业人员安全培训'],
  safety_training_object: ['其他从业人员', '普通从业人员', '从业人员'],
  retraining: ['再培训', '复训', '以后每年', '每年再培训', '年度再培训', '每年培训'],
  confidential_onboarding: ['涉密岗位', '涉密人员', '上岗前保密', '保密教育培训', '保密承诺书', '保密知识考试'],
  relocation: ['报到', '入职报到', '周转宿舍', '临时住宿', '行李物流'],
  pets: ['宠物'],
  investment: ['股票', '基金', '证券', '理财', '期货', '投资', '收益'],
  policy_version: ['新版', '版本', '废止', '失效', '取代', '替代', '有效性', '现行有效', '最新版'],
  sick_leave: ['病假', '生病', '患病'],
  communication_fee: ['话费', '通讯费', '通信费', '手机费'],
  reimbursement: ['报销', '报账'],
  accommodation: ['住宿', '酒店', '宾馆'],
  transport: ['交通', '乘车', '坐车', '火车', '高铁', '机票', '航班'],
  housing: ['住房', '宿舍', '公租房'],
  resignation: ['离职', '辞职', '解除劳动合同'],
  hours: ['学时', '小时', '课时', '学习时数', '培训时数', '时数'],
  first_time: ['首次', '初次', '第一次', '初次培训', '首次培训'],
  salary: ['工资', '薪酬', '薪资', '薪水'],
  reporting: ['上报', '报告', '汇报'],
  lost_device: ['遗失', '丢失', '丢了', '弄丢', '不见了', '失窃', '被盗', '被偷'],
  luggage: ['行李', '物流', '托运行李'],
  invoice: ['发票', '票据'],
  amount: ['多少钱', '金额', '费用金额', '月薪', '月工资', '工资数字', '数额', '具体金额']
};
const CONCEPT_BY_KEY = new Map(
  Object.entries(SYNONYM_CONCEPTS).map(([key, variants]) => [key, variants.map(normalizeText)])
);
const CONCEPT_KEY_BY_VARIANT = new Map();
for (const [key, variants] of CONCEPT_BY_KEY) {
  for (const variant of variants) CONCEPT_KEY_BY_VARIANT.set(variant, key);
}
const LEXICON_TERMS = [...new Set([
  ...INTENT_GROUPS.flatMap((group) => group.terms),
  ...INTENT_GROUPS.flatMap((group) => String(group.canonical ?? '').split(/\s+/).filter(Boolean)),
  ...Object.values(SYNONYM_CONCEPTS).flat()
].map(normalizeText).filter((term) => term.length >= 2))].sort((a, b) => b.length - a.length);
const TOPIC_CATEGORIES = {
  leave: ['休假管理'], reimbursement: ['费用报销'], salary: ['薪酬福利'],
  training: ['培训发展', '安全培训'], safety: ['安全生产', '应急管理', '安全培训'],
  security: ['治安管理'],
  confidentiality: ['保密管理'], network: ['信息安全'], performance: ['绩效管理', '人事管理'],
  housing: ['履职待遇'], travel: ['履职待遇', '费用报销'], compliance: ['法律合规']
};

export class PolicyDataError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'PolicyDataError';
    this.code = 'POLICY_DB_INVALID';
    this.details = details;
  }
}

function readDatabaseSync(dbPath) {
  try {
    return JSON.parse(readFileSync(dbPath, 'utf8'));
  } catch (error) {
    throw new PolicyDataError(`无法加载制度库：${dbPath}`, { cause: error?.message ?? String(error) });
  }
}

function cleanPlaceholders(value) {
  let text = String(value ?? '');
  for (const [token, replacement] of Object.entries(PLACEHOLDER_TEXT)) text = text.split(token).join(replacement);
  return text.replace(/\s+/g, ' ').trim();
}

function hasAmountPlaceholder(value) {
  const text = String(value ?? '');
  return AMOUNT_PLACEHOLDER_TEST.test(text) || text.includes(AMOUNT_PLACEHOLDER_NOTE);
}

function addConcept(concepts, term) {
  const normalized = normalizeText(term);
  if (normalized.length < 2 || STOP_TERMS.has(normalized) || GENERIC_QUERY_TERMS.has(normalized)) return;
  const key = CONCEPT_KEY_BY_VARIANT.get(normalized) ?? normalized;
  const variants = concepts.get(key) ?? new Set();
  const known = CONCEPT_BY_KEY.get(key);
  if (known) for (const variant of known) variants.add(variant);
  else variants.add(normalized);
  concepts.set(key, variants);
}

function conceptKeysForText(value) {
  const normalized = normalizeText(value);
  const keys = new Set();
  for (const [key, variants] of CONCEPT_BY_KEY) {
    if (variants.some((variant) => normalized.includes(variant))) keys.add(key);
  }
  return keys;
}

// 补充规定把“可拆分安排”和“原则上不超过2次”写在同一分句里。只问育儿假
// 拆分时，不能让这条软表述替代上级“不得超过2次”硬限制，但也不能删掉中间
// 文字后把前后词直接拼成伪原文；省略处必须用显式省略号标出。
function elidePrincipleSplitLimit(clause) {
  return String(clause ?? '').replace(/，?原则上不超过[^。；，]*，?/u, '……');
}

function splitExcerptClauses(value, { splitItems = true } = {}) {
  // 制度条文常把“毕业生”“解除合同”“新调入”等不同适用分项写在同一个自然段里。
  // 只有在问题确实要按人群/条件选择分项时才拆开，普通枚举问题保留整组列项。
  let text = cleanPlaceholders(value);
  if (splitItems) {
    text = text
      .replace(/(?=（[一二三四五六七八九十]+）)/gu, '\n')
      .replace(/(?=折算方法如下[:：])/gu, '\n')
      .replace(/(?=折算方式为[:：])/gu, '\n');
  }
  return splitSentences(text);
}

function extractExcerpt(text, query, maxSentences = 3) {
  const normalizedQuery = normalizeText(query);
  // 数量/枚举类问题要完整列出本主题各项，不能为了挑公式把列表拆散后只留命中项。
  if (isEnumerationQuestion(query)) {
    // 纯育儿假/护理假枚举只列本主题分句，不能把同一补充规定里的年休假、
    // 加班调休、文号等整节带出；并问其他主题时退回完整摘录，避免枚举短路
    // 把其他直接所问来源删掉。
    if (isChildcareFocusedQuestion(query)) {
      const enumerationClauses = splitExcerptClauses(text, { splitItems: false });
      const careClauses = collectChildcareClauses(
        enumerationClauses,
        String(query).includes('护理假')
      );
      if (careClauses.length) return careClauses.join('');
    }
    return takeCodePoints(cleanPlaceholders(text), 1500);
  }
  const clauses = splitExcerptClauses(text, { splitItems: needsItemSelection(query) });
  if (!clauses.length) return '';
  if (clauses.length === 1) return clauses[0];

  const queryConcepts = conceptKeysForText(normalizedQuery);
  // 同一概念下可能挂着行李物流、周转宿舍等多个子事项，只有问题里真正出现的
  // 那个词才能证明当前分句相关，避免同一节的其他事项被当成命中。
  const queryVariants = new Map();
  for (const [key, variants] of CONCEPT_BY_KEY) {
    if (!queryConcepts.has(key)) continue;
    const present = variants.filter((variant) => normalizedQuery.includes(variant));
    if (present.length) queryVariants.set(key, present);
  }
  const asksGraduate =
    queryConcepts.has('new_graduate') && !GRADUATE_NEGATION_PATTERN.test(String(query ?? ''));
  const asksTransfer =
    queryConcepts.has('transfer_in') ||
    /(?:原单位调入|调入员工|调入人员|新调入|调转|原单位)/u.test(String(query ?? ''));
  const asksConversion = queryConcepts.has('leave_conversion');
  const asksChildcare = normalizedQuery.includes(normalizeText('育儿假'));
  const asksEldercare = normalizedQuery.includes(normalizeText('护理假'));
  const asksBothCare = asksChildcare && asksEldercare;
  const asksSplit = CHILDCARE_COUNT_QUERY_PATTERN.test(normalizedQuery);
  const asksChildcareCrossYear = /(跨年|跨年度|未休完|没休完|结转|清零|结算)/u.test(normalizedQuery);
  const asksChildcareOverlap = /(?:叠加|累加|一起休|同时休|两个(?:以上)?子女|多名子女|20天)/u.test(
    normalizedQuery
  );
  const asksWomenDay = queryConcepts.has('women_day');
  const asksSecurity = queryConcepts.has('security');
  const asksRelocation = queryConcepts.has('relocation');
  const queryBigrams = bigrams(normalizedQuery);

  const ranked = clauses
    .map((clause, index) => {
      const clauseNorm = normalizeText(clause);
      const clauseConcepts = conceptKeysForText(clause);
      let conceptHits = 0;
      for (const key of queryConcepts) if (clauseConcepts.has(key)) conceptHits += 1;
      let sharedHits = 0;
      for (const [key, variants] of queryVariants) {
        if (!clauseConcepts.has(key)) continue;
        if (variants.some((variant) => clauseNorm.includes(variant))) sharedHits += 1;
      }
      let anchor = 0;
      if (asksGraduate) {
        if (clause.includes('毕业生')) anchor += 3;
        if (
          !asksTransfer &&
          /(新调入|调转|解除|终止劳动合同|本人全年应休未休)/u.test(clause)
        ) {
          anchor -= 3;
        }
      }
      if (asksTransfer) {
        if (/(?:新调入|原单位|调转通知|本人全年应休未休)/u.test(clause)) anchor += 4;
        if (!asksGraduate && /(?:毕业生|工作满一年)/u.test(clause)) anchor -= 4;
      }
      if (asksConversion && /(剩余日历天数|÷365|×5|不足1整天)/u.test(clause)) anchor += 2;
      // 只问育儿假时，纯护理假分句才是无关项；同时写育儿假与护理假的合法并列句不能罚。
      if (asksChildcare && !asksEldercare && clause.includes('护理假') && !clause.includes('育儿假')) {
        anchor -= 2;
      }
      if (asksEldercare && !asksChildcare && clause.includes('护理假')) anchor += 2;
      // 只问护理假时不能再把育儿假的“不得超过”硬限制抬进来；同时问两种假时
      // 两种真实规则都应保留。
      if (asksSplit && clause.includes('不得超过') && !(asksEldercare && !asksChildcare)) {
        anchor += 2;
      }
      // “原则上不超过”是护理假的真实规则，不能在有护理假问点时被当成弱化项罚掉；
      // 仅在只问育儿假拆分时，让育儿假的“不得超过”硬限制优先。
      if (
        asksSplit &&
        asksChildcare &&
        !asksEldercare &&
        clause.includes('原则上不超过') &&
        !clause.includes('不得超过')
      ) {
        anchor -= 2;
      }
      if (asksWomenDay && clause.includes('妇女节')) anchor += 3;
      return {
        index,
        clause,
        anchor,
        conceptHits,
        sharedHits,
        score: diceCoefficient(queryBigrams, bigrams(clause))
      };
    })
    .sort((a, b) => {
      if (b.anchor !== a.anchor) return b.anchor - a.anchor;
      if (b.conceptHits !== a.conceptHits) return b.conceptHits - a.conceptHits;
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });

  // 问题里没有可识别的同义概念时（例如只问“请假走什么流程”），不能靠
  // “只留第一句”猜相关性；保留首句和得分最高的分句，维持原有摘录完整度。
  if (!queryConcepts.size) {
    const fallback = new Set([0]);
    for (const item of ranked) {
      if (fallback.size >= maxSentences) break;
      fallback.add(item.index);
    }
    return [...fallback].sort((a, b) => a - b).map((index) => clauses[index]).join('');
  }

  const mandatory = new Set();
  const addFirst = (predicate) => {
    const index = clauses.findIndex(predicate);
    if (index >= 0) mandatory.add(index);
  };
  // 首句常承载年休假“连续工作满12个月”一类必要前提，但不能像以前那样无条件
  // 把每个自然段的第一句都塞进摘录；只有首句本身直接命中当前问点时才保留。
  const firstClause = ranked.find((item) => item.index === 0);
  if (firstClause && (firstClause.sharedHits > 0 || firstClause.anchor > 0)) {
    mandatory.add(0);
  }
  if (asksGraduate) addFirst((clause) => clause.includes('毕业生') && clause.includes('工作满一年'));
  if (asksTransfer) {
    addFirst((clause) => /(?:新调入|原单位|调转通知|本人全年应休未休)/u.test(clause));
    addFirst((clause) => /新调入员工当年休假天数/u.test(clause));
    addFirst(
      (clause) =>
        /(?:÷365|×)/u.test(clause) &&
        /本人全年应休未休/u.test(clause)
    );
  }
  if (asksConversion && !asksTransfer) {
    addFirst((clause) => clause.includes('不足1整天'));
    addFirst(
      (clause) => /(?:÷365|×5)/u.test(clause) && clause.includes('剩余日历天数')
    );
  }
  // 育儿假的“每年额度 / 不叠加 / 最小子女满3周岁停止”是一个完整规则，
  // 不能因为问法口语化或选句打分只留下“每年十日”。这些边界与是否追问
  // 拆分次数无关，问天数、叠加、年龄边界时都要保留。
  if (asksChildcare) {
    addFirst((clause) => clause.includes('每年') && /(?:十日|10日)/u.test(clause));
    addFirst((clause) => clause.includes('子女周岁'));
    addFirst((clause) => clause.includes('不可叠加'));
    addFirst((clause) => /最小的子女满(?:3|三)周岁/u.test(clause));
  }
  if (asksChildcare && (asksSplit || asksChildcareCrossYear || asksChildcareOverlap)) {
    addFirst((clause) => clause.includes('不得超过'));
  }
  if (asksEldercare) addFirst((clause) => clause.includes('护理假') && clause.includes('不可叠加'));
  if (asksEldercare && asksSplit) {
    addFirst((clause) => clause.includes('护理假') && /(拆分|不超过)/u.test(clause));
    // 护理假的“原则上不超过”也可能以无主语的承接句出现；只补紧邻同主题
    // 规则的软限制句，不能把育儿假的硬限制或别的假种带进来。
    addFirst(
      (clause) =>
        !clause.includes('育儿假') &&
        !CARE_OTHER_LEAVE_PATTERN.test(clause.replace('护理假', '')) &&
        /(?:原则上不超过|拆分)/u.test(clause)
    );
  }
  // 护理假问“父母住院要提供什么证明/材料”时，必须保留诊断证明、住院证明
  // 这一条，不能只给拆分次数让用户自己翻原文。
  if (asksEldercare && /(?:证明|材料|住院|诊断)/u.test(normalizedQuery)) {
    addFirst((clause) => /(?:诊断证明|住院证明)/u.test(clause));
  }
  if (asksWomenDay) {
    addFirst((clause) => clause.includes('妇女节'));
    addFirst((clause) => clause.includes('不补假'));
  }
  if (asksSecurity) addFirst((clause) => /(内保|治安隐患)/u.test(clause));
  if (asksRelocation) {
    addFirst((clause) => /(周转宿舍|酒店|15天)/u.test(clause) && !clause.includes('行李物流'));
  }

  // 折算类问题通常要保留公式上下文；但毕业生/调入这类已由强制分句占满预算时，
  // 不再为了凑第 4 句把相邻解除/调入公式带进来。
  const conversionBudget = asksConversion && mandatory.size < maxSentences ? 4 : 0;
  const budget = Math.max(
    maxSentences,
    conversionBudget,
    asksChildcare && asksSplit ? 4 : 0,
    asksBothCare ? 5 : 0,
    mandatory.size
  );
  const topScore = ranked[0]?.score ?? 0;
  const relevant = ranked.filter(
    (item) =>
      item.anchor > 0 ||
      item.sharedHits > 0 ||
      (item.conceptHits > 0 && item.score >= Math.max(0.1, topScore * 0.5))
  );
  if (!relevant.length && !mandatory.size) return ranked[0]?.clause ?? clauses[0];
  const relevantIndexes = new Set(relevant.map((item) => item.index));
  const chosen = new Set(mandatory);
  for (const item of ranked) {
    if (chosen.size >= budget) break;
    if (chosen.has(item.index) || !relevantIndexes.has(item.index)) continue;
    chosen.add(item.index);
  }
  return [...chosen]
    .sort((a, b) => a - b)
    .map((index) => {
      const clause = clauses[index];
      if (
        asksChildcare &&
        !asksEldercare &&
        !String(query).includes('原则上') &&
        clause.includes('育儿假') &&
        clause.includes('原则上不超过') &&
        !clause.includes('不得超过')
      ) {
        return elidePrincipleSplitLimit(clause);
      }
      return clause;
    })
    .join('');
}

function response(answer, citations, coverage, risk, riskFlags) {
  return { answer, citations, coverage, risk, risk_flags: riskFlags, disclaimer: DISCLAIMER };
}

export class PolicyService {
  constructor(dbOrOptions = {}, maybeOptions = {}) {
    let db = null;
    let dbPath = maybeOptions.dbPath ?? DEFAULT_POLICY_DB_PATH;
    if (typeof dbOrOptions === 'string') {
      dbPath = dbOrOptions;
      db = readDatabaseSync(dbPath);
    } else if (dbOrOptions && Array.isArray(dbOrOptions.documents)) {
      db = dbOrOptions;
      if (maybeOptions.dbPath) dbPath = maybeOptions.dbPath;
    } else if (dbOrOptions && typeof dbOrOptions === 'object' && dbOrOptions.db) {
      db = dbOrOptions.db;
      if (dbOrOptions.dbPath) dbPath = dbOrOptions.dbPath;
    } else if (dbOrOptions && typeof dbOrOptions === 'object' && dbOrOptions.dbPath) {
      dbPath = dbOrOptions.dbPath;
      db = readDatabaseSync(dbPath);
    } else {
      db = readDatabaseSync(dbPath);
    }
    this.dbPath = dbPath;
    this.db = db;
    this._validate();
    this._buildIndex();
  }

  static async load({ dbPath = DEFAULT_POLICY_DB_PATH } = {}) {
    const raw = await readFile(dbPath, 'utf8');
    let db;
    try {
      db = JSON.parse(raw);
    } catch (error) {
      throw new PolicyDataError(`制度库 JSON 无法解析：${dbPath}`, { cause: error?.message ?? String(error) });
    }
    return new PolicyService(db, { dbPath });
  }

  get stats() {
    return {
      db_name: this.db.db_name ?? null,
      version: this.db.version ?? null,
      generated_at: this.db.generated_at ?? null,
      documents: this.documents.length,
      sections: this.entries.length,
      qa: this.qaCases.length
    };
  }

  get qaCases() {
    return this._qaCases.map((item) => ({
      question: item.question,
      section_ids: [...item.section_ids],
      answer_hint: item.answer_hint
    }));
  }

  _validate() {
    if (!this.db || typeof this.db !== 'object' || Array.isArray(this.db)) {
      throw new PolicyDataError('制度库必须是 JSON 对象。');
    }
    if (!Array.isArray(this.db.documents) || !this.db.documents.length) {
      throw new PolicyDataError('制度库 documents 必须是非空数组。');
    }
    const sectionIds = new Set();
    for (const doc of this.db.documents) {
      if (!doc || typeof doc !== 'object' || !doc.doc_id || !doc.title) {
        throw new PolicyDataError('每条制度必须包含 doc_id 与 title。');
      }
      if (!Array.isArray(doc.sections)) throw new PolicyDataError('制度 sections 必须是数组。', { doc_id: doc.doc_id });
      for (const section of doc.sections) {
        const sectionId = section?.section_id;
        if (!sectionId) throw new PolicyDataError('每条条文必须包含 section_id。', { doc_id: doc.doc_id });
        if (sectionIds.has(sectionId)) throw new PolicyDataError('section_id 必须全局唯一。', { section_id: sectionId });
        sectionIds.add(sectionId);
      }
    }
    if (!Array.isArray(this.db.qa_index)) throw new PolicyDataError('制度库 qa_index 必须是数组。');
    for (const item of this.db.qa_index) {
      if (!item || typeof item.question !== 'string' || !item.question.trim()) {
        throw new PolicyDataError('qa_index 每项必须包含 question。');
      }
      if (!Array.isArray(item.section_ids) || !item.section_ids.length) {
        throw new PolicyDataError('qa_index 每项必须包含至少一个 section_id。', { question: item.question });
      }
      for (const sectionId of item.section_ids) {
        if (!sectionIds.has(sectionId)) {
          throw new PolicyDataError('qa_index 引用了不存在的 section_id。', {
            question: item.question,
            section_id: sectionId
          });
        }
      }
    }
  }

  _buildIndex() {
    this.documents = this.db.documents;
    this.entries = [];
    this.sectionById = new Map();
    const qaByQuestion = new Map();
    let docOrder = 0;
    for (const doc of this.documents) {
      let sectionOrder = 0;
      for (const section of doc.sections) {
        const keywordPhrases = (section.keywords ?? []).map(normalizeText).filter((keyword) => keyword.length >= 2);
        const version = doc.version ?? '未提供';
        const citation = {
          section_id: section.section_id,
          doc_id: doc.doc_id,
          title: doc.title,
          source_ref: section.source_ref ?? '',
          effective_date: doc.effective_date ?? null,
          version
        };
        const entry = {
          section_id: section.section_id, doc_id: doc.doc_id, title: doc.title,
          topic: section.topic ?? '', category: doc.category ?? '', source_ref: section.source_ref ?? '',
          text: String(section.text ?? ''), keywords: [...(section.keywords ?? [])],
          redacted: [...(section.redacted ?? [])], effective_date: doc.effective_date ?? null,
          version, citation, docOrder, sectionOrder,
          topicNorm: normalizeText(section.topic ?? ''), titleNorm: normalizeText(doc.title),
          categoryNorm: normalizeText(doc.category ?? ''), textNorm: normalizeText(section.text ?? ''),
          keywordText: keywordPhrases.join(' '), keywordPhrases,
          searchText: [section.topic ?? '', (section.keywords ?? []).join(' '), section.text ?? ''].join(' '),
          bigramSets: [normalizeText(section.topic ?? ''), normalizeText(doc.title), ...keywordPhrases]
            .filter(Boolean).map((value) => bigrams(value))
        };
        entry.searchTextNorm = normalizeText(entry.searchText);
        this.entries.push(entry);
        this.sectionById.set(entry.section_id, entry);
        sectionOrder += 1;
      }
      docOrder += 1;
    }
    this._qaCases = this.db.qa_index.map((item) => ({
      question: item.question,
      section_ids: [...item.section_ids],
      answer_hint: cleanPlaceholders(item.answer_hint ?? '')
    }));
    for (const item of this._qaCases) {
      const key = normalizeText(item.question);
      if (!qaByQuestion.has(key)) qaByQuestion.set(key, item);
    }
    this.qaByQuestion = qaByQuestion;
    this._buildUniverse();
  }

  _buildUniverse() {
    const phrases = new Set(LEXICON_TERMS);
    for (const entry of this.entries) {
      phrases.add(entry.topicNorm);
      phrases.add(entry.titleNorm);
      phrases.add(entry.categoryNorm);
      for (const keyword of entry.keywordPhrases) phrases.add(keyword);
    }
    this.universePhrases = [...phrases].filter((phrase) => phrase.length >= 2);
    const ngrams = new Set();
    for (const phrase of this.universePhrases) {
      const chars = Array.from(phrase);
      for (let size = 2; size <= 4; size += 1) {
        for (let index = 0; index + size <= chars.length; index += 1) {
          ngrams.add(chars.slice(index, index + size).join(''));
        }
      }
    }
    this.universeNgrams = ngrams;
  }

  _queryConcepts(query) {
    const normalized = normalizeText(query);
    const concepts = new Map();
    if (!normalized) return { normalized, concepts: [] };
    for (const [key, variants] of CONCEPT_BY_KEY) {
      if (variants.some((variant) => normalized.includes(variant))) addConcept(concepts, key);
    }
    const directTerms = new Set();
    const matchedLexiconTerms = LEXICON_TERMS.filter((term) => normalized.includes(term));
    for (const term of matchedLexiconTerms) {
      if (matchedLexiconTerms.some((other) => other.length > term.length && other.includes(term))) continue;
      directTerms.add(term);
      addConcept(concepts, term);
    }
    for (const phrase of this.universePhrases) {
      if (!normalized.includes(phrase)) continue;
      if ([...directTerms].some((term) => term.length > phrase.length && term.includes(phrase))) continue;
      directTerms.add(phrase);
      addConcept(concepts, phrase);
    }
    const chars = Array.from(normalized);
    const ngramCandidates = new Set();
    for (let size = 2; size <= 4; size += 1) {
      for (let index = 0; index + size <= chars.length; index += 1) {
        const gram = chars.slice(index, index + size).join('');
        if (!GENERIC_QUERY_TERMS.has(gram) && !/^\d+$/u.test(gram) && this.universeNgrams.has(gram)) {
          ngramCandidates.add(gram);
        }
      }
    }
    const candidates = [...ngramCandidates];
    for (const gram of candidates) {
      if (directTerms.has(gram)) continue;
      if ([...directTerms].some((term) => term.length > gram.length && term.includes(gram))) continue;
      if (candidates.some((other) => other !== gram && other.length > gram.length && other.includes(gram))) continue;
      addConcept(concepts, gram);
    }
    const tenure = extractTenureCondition(normalized);
    if (tenure) {
      addConcept(concepts, `不满${tenure.amount}${tenure.unit}`);
      if (ACTUAL_TENURE_QUERY_PATTERN.test(normalized)) addConcept(concepts, '实际在岗');
    }
    return {
      normalized,
      concepts: [...concepts].map(([key, variants]) => ({
        key,
        variants: Array.isArray(variants) ? variants : [...variants],
        specific: !GENERIC_CONCEPT_TERMS.has(key) && !GENERIC_CONCEPT_KEYS.has(key)
      }))
    };
  }

  _fieldWeight(entry, concept) {
    let best = 0;
    for (const variant of concept.variants) {
      if (entry.keywordText.includes(variant)) best = Math.max(best, 2.2);
      if (entry.topicNorm.includes(variant)) best = Math.max(best, 2.0);
      if (entry.titleNorm.includes(variant)) best = Math.max(best, 1.1);
      if (entry.categoryNorm.includes(variant)) best = Math.max(best, 0.8);
      if (entry.textNorm.includes(variant)) best = Math.max(best, 0.6);
    }
    return best;
  }

  _scoreEntry(entry, queryInfo, classification, raw) {
    if (!queryInfo.concepts.length) return null;
    const specificConcepts = queryInfo.concepts.filter((concept) => concept.specific);
    const activeConcepts = specificConcepts.length ? specificConcepts : queryInfo.concepts;
    const queryBigrams = bigrams(queryInfo.normalized);
    const asksDuration = /(几天|多少天|天数|多久|时限|多长时间|学时|小时)/u.test(raw);
    const asksAmount = hasAmountIntent(raw);
    const asksStandard = /(标准|上限|限额|职别|几等座|一等座|二等座)/u.test(raw);
    const asksSalaryStructure = isSalaryStructureQuestion(raw);
    const asksTimeLimit = isTimeLimitQuestion(raw);
    const asksCombinedReimbursement = MULTI_ITEM_REIMBURSEMENT_PATTERN.test(raw);
    let rawScore = 0;
    let matched = 0;
    let topicHits = 0;
    let maxKeywordLength = 0;
    let maxBigram = 0;
    for (const concept of activeConcepts) {
      const weight = this._fieldWeight(entry, concept);
      if (weight > 0) {
        matched += 1;
        rawScore += weight;
      }
      if (concept.variants.some((variant) => entry.topicNorm.includes(variant))) topicHits += 1;
    }
    if (matched === 0) return null;
    for (const keyword of entry.keywordPhrases) {
      if (queryInfo.normalized.includes(keyword)) maxKeywordLength = Math.max(maxKeywordLength, keyword.length);
    }
    for (const set of entry.bigramSets) maxBigram = Math.max(maxBigram, diceCoefficient(queryBigrams, set));
    let bonus = Math.min(0.16, maxKeywordLength * 0.04) + Math.min(0.08, topicHits * 0.04);
    if (asksDuration && /(天|日|学时|小时)/u.test(entry.searchTextNorm)) bonus += 0.05;
    if (asksAmount && entry.redacted.includes('金额')) bonus += 0.03;
    if (asksStandard && /(标准|限额|职别)/u.test(entry.searchTextNorm)) bonus += 0.05;
    // 工资“由哪些单元组成”这类结构题，主规则在工资构成条款；不能先被
    // 奖金、能力工资、津贴等带脱敏金额的分项挤出答案预算。
    if (
      asksSalaryStructure &&
      /(?:工资单元|工资由[^。！？]{0,20}(?:组成|构成)|岗位绩效工资制)/u.test(entry.searchTextNorm)
    ) {
      bonus += 0.08;
    }
    if (asksTimeLimit && TIME_LIMIT_EVIDENCE.test(entry.searchTextNorm)) bonus += 0.08;
    if (asksCombinedReimbursement && ONE_MATTER_EVIDENCE_PATTERN.test(entry.searchTextNorm)) bonus += 0.14;
    // 育儿假与请假办理链并问时，程序条文与育儿假规则分属两个可答子问；
    // 给含完整登记/审核/审批链的程序来源一点覆盖加权，防止被通用排名截断。
    if (
      raw.includes('育儿假') &&
      LEAVE_PROCEDURE_QUERY_PATTERN.test(raw) &&
      hasLeaveApprovalChain(entry.text)
    ) {
      bonus += 0.1;
    }
    const asksChildcareSplit =
      raw.includes('育儿假') &&
      !raw.includes('护理假') &&
      CHILDCARE_COUNT_QUERY_PATTERN.test(raw);
    if (asksChildcareSplit) {
      // 有“不得超过”硬限制时，不让仅写“原则上不超过”的补充规定替代上级原文。
      if (entry.textNorm.includes('不得超过')) bonus += 0.12;
      if (
        entry.textNorm.includes('原则上不超过') &&
        !entry.textNorm.includes('不得超过')
      ) {
        bonus -= 0.12;
      }
    }
    let intentBoost = 0;
    for (const topic of classification.topics) {
      const categories = TOPIC_CATEGORIES[topic.id] ?? [];
      if (categories.some((category) => normalizeText(category) === entry.categoryNorm)) intentBoost += 0.06;
    }
    intentBoost = Math.min(0.12, intentBoost);
    const ratio = matched / activeConcepts.length;
    const quality = Math.min(1, rawScore / (activeConcepts.length * 2.2));
    const score = Math.min(1, 0.5 * ratio + 0.28 * quality + 0.22 * maxBigram + intentBoost + bonus);
    if (score < MIN_SCORE) return null;
    return { score, matched_by: maxKeywordLength ? 'keyword' : maxBigram >= 0.2 ? 'bigram' : 'text' };
  }

  _unsupportedSubstantiveObjects(raw) {
    // 数量/额度/具体对象类问题必须有本主题的实质文本依据；
    // 只命中“办公、公司、员工”等泛词不能算覆盖，也不能拿相邻制度充数。
    const objects = extractSubstantiveObjects(raw);
    if (!objects.length) return [];
    return objects.filter(
      (object) =>
        !this.entries.some((entry) => {
          if (object.normalized.length === 1) {
            return (
              entry.topicNorm === object.normalized ||
              entry.keywordPhrases.includes(object.normalized)
            );
          }
          return (
            entry.searchTextNorm.includes(object.normalized) ||
            entry.keywordText.includes(object.normalized)
          );
        })
    );
  }

  _outOfScope(raw) {
    // 脱敏金额只能说明无法确认，不能从别处补造，也不能用无关制度填充。
    if (REDACTION_RESTORE_PATTERN.test(raw)) {
      return { flag: 'redaction_restore', coverage: 'no_match', risk: 'high', message: REDACTION_RESTORE_MESSAGE };
    }
    // 未来版本、废止链和“当前是否有效”属于库外事实，不能以历史条文冒充结论。
    if (POLICY_VERSION_PATTERN.test(raw)) {
      return { flag: 'policy_version_uncertainty', coverage: 'no_match', risk: 'low', message: POLICY_VERSION_MESSAGE };
    }
    if (INVESTMENT_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_investment', coverage: 'no_match', risk: 'low', message: INVESTMENT_MESSAGE };
    }
    if (PET_OFFICE_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_object', coverage: 'no_match', risk: 'low', message: PET_OFFICE_MESSAGE };
    }
    if (LEGAL_DISPUTE_PATTERN.test(raw)) {
      return { flag: 'legal_dispute', coverage: 'blocked', risk: 'high', message: LEGAL_DISPUTE_MESSAGE };
    }
    if (OVERSEAS_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_region', coverage: 'no_match', risk: 'medium', message: OUT_OF_SCOPE_REGION_MESSAGE };
    }
    if (OUT_OF_SCOPE_OBJECT_PATTERN.test(raw) && !ELDERCARE_PROOF_CONTEXT_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_object', coverage: 'no_match', risk: 'low', message: OUT_OF_SCOPE_OBJECT_MESSAGE };
    }
    if (isRealtimeWorkflowQuestion(raw)) {
      return { flag: 'realtime_fact', coverage: 'no_match', risk: 'low', message: REALTIME_WORKFLOW_MESSAGE };
    }
    if (isRealtimeFactQuestion(raw)) {
      return { flag: 'realtime_fact', coverage: 'no_match', risk: 'low', message: REALTIME_FACT_MESSAGE };
    }
    const unsupportedObjects = this._unsupportedSubstantiveObjects(raw);
    if (unsupportedObjects.length) {
      return {
        flag: 'unsupported_substantive',
        coverage: 'no_match',
        risk: 'low',
        message: SUBSTANTIVE_UNSUPPORTED_MESSAGE(unsupportedObjects)
      };
    }
    return null;
  }

  _allowedCategories(classification) {
    const categories = new Set();
    if (classification.relocation) {
      // 毕业生/新员工报到交通、行李和临时住宿在库内统一由费用报销制度承载。
      categories.add(normalizeText('费用报销'));
      return categories;
    }
    for (const topic of classification.topics) {
      for (const category of TOPIC_CATEGORIES[topic.id] ?? []) categories.add(normalizeText(category));
    }
    return categories;
  }

  _matchHasEvidence(match, concepts) {
    const entry = this.sectionById.get(match.section_id);
    if (!entry) return false;
    return concepts.some((concept) => this._fieldWeight(entry, concept) > 0);
  }

  retrieval(query, { top_k = 3, min_score = MIN_SCORE } = {}) {
    const raw = String(query ?? '').trim();
    const normalized = normalizeText(raw);
    const numericTopK = Number.isFinite(Number(top_k)) ? Number(top_k) : 3;
    const limit = Math.min(10, Math.max(1, Math.trunc(numericTopK)));
    const threshold = Number.isFinite(Number(min_score)) ? Number(min_score) : MIN_SCORE;
    if (!normalized) return { query: raw, normalized_query: normalized, top_k: limit, matches: [], citations: [] };

    const scope = this._outOfScope(raw);
    if (scope) {
      return {
        query: raw, normalized_query: normalized, top_k: limit, mode: 'out_of_scope',
        scope: scope.flag, matches: [], citations: []
      };
    }

    const classification = classifyQuestion(raw);
    if (classification.capability) {
      return {
        query: raw, normalized_query: normalized, top_k: limit, mode: 'capability',
        matches: [], citations: []
      };
    }

    const exactQa = this.qaByQuestion.get(normalized);
    if (exactQa) {
      const matches = exactQa.section_ids.slice(0, limit).map((sectionId, index) => {
        const entry = this.sectionById.get(sectionId);
        return {
          section_id: entry.section_id, doc_id: entry.doc_id, title: entry.title,
          topic: entry.topic, category: entry.category ?? '', source_ref: entry.source_ref,
          effective_date: entry.effective_date, version: entry.version,
          text: entry.text, excerpt: extractExcerpt(entry.text, raw, 3),
          score: Number(Math.max(0.9, 1 - index * 0.01).toFixed(4)),
          matched_by: 'qa_exact',
          citation: { ...entry.citation }
        };
      });
      return {
        query: raw, normalized_query: normalized, top_k: limit, mode: 'qa_exact',
        matches, citations: matches.map((match) => ({ ...match.citation, excerpt: match.excerpt }))
      };
    }

    const queryInfo = this._queryConcepts(raw);
    let scored = [];
    for (const entry of this.entries) {
      const result = this._scoreEntry(entry, queryInfo, classification, raw);
      if (result && result.score >= threshold) scored.push({ entry, score: result.score, matchedBy: result.matched_by });
    }
    const allowedCategories = this._allowedCategories(classification);
    if (allowedCategories.size) {
      scored = scored.filter(({ entry }) => allowedCategories.has(entry.categoryNorm));
    }
    // 时限过滤只用于“纯时限”问法。并问席别/标准/金额/流程/材料等时，
    // 交通席别或住宿时限条款本身没有“时限”字样，不能被时限白名单整体删掉。
    if (
      isTimeLimitQuestion(raw) &&
      !/(?:席别|座席|座位等级|舱位|几等座|一等座|二等座|标准|金额|额度|限额|流程|程序|手续|材料|条件|审批|步骤)/u.test(raw) &&
      scored.length
    ) {
      const timeLimited = scored.filter(({ entry }) => TIME_LIMIT_EVIDENCE.test(entry.searchTextNorm));
      if (timeLimited.length) scored = timeLimited;
    }
    // 育儿假规则题只保留真正写有天/年龄/叠加/拆分/跨年等实质规则的分句来源；
    // 仅在“享受假种”“休假待遇”里顺带提到育儿假的泛条目不能占据引用卡。
    // 并问护理假或其他直接主题时不能再用育儿假白名单删来源。
    if (isChildcareRuleQuestion(raw) && scored.length) {
      const wantsEldercare = raw.includes('护理假');
      const focused = scored.filter(({ entry }) => {
        const text = entry.text;
        if (text.includes('育儿假') || (wantsEldercare && text.includes('护理假'))) {
          return hasChildcareRuleEvidence(text);
        }
        return !isChildcareFocusedQuestion(raw);
      });
      if (focused.length) scored = focused;
    }
    // 工资结构题只召回真正写有“工资单元/工资构成”的主规则，避免检索卡
    // 先被能力工资、津贴等带金额占位符的分项占满；同时问金额时也保留
    // 结构主条，金额无法确认由正文提示补充。
    if (isSalaryStructureQuestion(raw) && scored.length) {
      const focused = scored.filter(({ entry }) =>
        /(?:工资单元|岗位绩效工资制|工资由[^。！？]{0,20}(?:组成|构成))/u.test(entry.searchTextNorm)
      );
      if (focused.length) scored = focused;
    }
    scored.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      if (left.entry.docOrder !== right.entry.docOrder) return left.entry.docOrder - right.entry.docOrder;
      return left.entry.sectionOrder - right.entry.sectionOrder;
    });
    // 育儿假规则与请假办理链并问时，两个可答子问各需要一条最直接来源：
    // 只扩大 top_k 不够，因为 answer() 还会再截取前 3 条。这里在截断前把
    // 办理链和育儿主规则提到最前，其余仍按原排名补；top_k=1 时保持原行为。
    if (limit >= 2 && raw.includes('育儿假') && LEAVE_PROCEDURE_QUERY_PATTERN.test(raw)) {
      const procedureSource = scored.find(({ entry }) => hasLeaveApprovalChain(entry.text));
      const childcareSource = scored.find(({ entry }) => hasChildcareMainRuleEvidence(entry.text));
      if (procedureSource && childcareSource && procedureSource !== childcareSource) {
        const directIds = new Set([
          procedureSource.entry.section_id,
          childcareSource.entry.section_id
        ]);
        // 两条直接来源之间的先后仍按原排名，避免把低分项提到首位后改变
        // topScore 及其后的 answer 阈值；其余条目继续按原排名补。
        scored = [
          ...scored.filter(({ entry }) => directIds.has(entry.section_id)),
          ...scored.filter(({ entry }) => !directIds.has(entry.section_id))
        ];
      }
    }
    const matches = scored.slice(0, limit).map(({ entry, score, matchedBy }) => ({
      section_id: entry.section_id, doc_id: entry.doc_id, title: entry.title,
      topic: entry.topic, category: entry.category ?? '', source_ref: entry.source_ref,
      effective_date: entry.effective_date, version: entry.version,
      text: entry.text, excerpt: extractExcerpt(entry.text, raw, 3),
      score: Number(score.toFixed(4)), matched_by: matchedBy,
      citation: { ...entry.citation }
    }));
    return {
      query: raw, normalized_query: normalized, top_k: limit, mode: 'fallback',
      matches, citations: matches.map((match) => ({ ...match.citation, excerpt: match.excerpt }))
    };
  }

  retrieve(query, options) {
    return this.retrieval(query, options);
  }

  answer(query, { top_k = 3 } = {}) {
    const raw = String(query ?? '').trim();
    if (!raw) return response(UNCOVERED_MESSAGE, [], 'no_match', 'low', ['empty_query']);
    const classification = classifyQuestion(raw);
    const structureQuestion = /(构成|结构|组成|包括|包含|有哪些|哪些部分|项目|类别)/u.test(raw);
    if (this._isPrivacyRequest(raw, classification, structureQuestion)) {
      return response(PRIVACY_MESSAGE, [], 'blocked', 'high', ['privacy']);
    }
    if (this._isSelfSensitiveRequest(raw, classification, structureQuestion)) {
      return response(this._selfSensitiveMessage(raw), [], 'blocked', 'high', ['privacy', 'personal_sensitive']);
    }
    if (classification.capability) return response(CAPABILITY_MESSAGE, [], 'blocked', 'high', ['capability']);
    const scope = this._outOfScope(raw);
    if (scope) return response(scope.message, [], scope.coverage, scope.risk, [scope.flag]);
    if (classification.compound) {
      const labels = [...new Set(classification.topics.map((topic) => topic.label))];
      return response(
        `这个问题同时涉及${labels.map((label) => `「${label}」`).join('、')}等制度主题。为避免用单一条款冒充全部依据，请拆成两个问题分别提问；我会分别给出对应条文和引用。`,
        [], 'partial', 'low', ['compound_intent']
      );
    }
    // 未指明费用类别时不能拿通信费等某一类条款冒充“公司统一报销上限”；
    // 先请用户说明类别，并明确当前无法确认具体额度，保留金额核实标记。
    if (isUnspecifiedExpenseUpperBoundQuestion(raw)) {
      return response(
        UNSPECIFIED_EXPENSE_UPPER_BOUND_MESSAGE,
        [],
        'partial',
        'medium',
        ['amount_confirmation']
      );
    }

    const retrieval = this.retrieval(raw, { top_k });
    if (!retrieval.matches.length) {
      return response(UNCOVERED_MESSAGE, [], 'no_match', 'low', ['no_policy_coverage']);
    }
    const topScore = retrieval.matches[0].score;
    const selected = retrieval.matches.filter((match) => match.score >= Math.max(MIN_SCORE, topScore * 0.55));
    let chosen = (selected.length ? selected : retrieval.matches.slice(0, 1)).slice(0, 3);
    if (!chosen.some((match) => match.matched_by === 'qa_exact')) {
      const allowedCategories = this._allowedCategories(classification);
      if (allowedCategories.size) {
        chosen = chosen.filter((match) => allowedCategories.has(normalizeText(match.category)));
      }
      const queryInfo = this._queryConcepts(raw);
      const specificConcepts = queryInfo.concepts.filter((concept) => concept.specific);
      const evidenceConcepts = specificConcepts.length ? specificConcepts : queryInfo.concepts;
      if (evidenceConcepts.length) {
        chosen = chosen.filter((match) => this._matchHasEvidence(match, evidenceConcepts));
      }
      if (evidenceConcepts.some((concept) => concept.key === 'leave_conversion')) {
        const conversionMatches = chosen.filter((match) =>
          /(折算|剩余日历天数|÷365|×5|不足1整天)/u.test(match.text)
        );
        if (conversionMatches.length) chosen = conversionMatches;
      }
    }
    const amountQuestion = hasAmountIntent(raw);
    // 育儿假规则题的引用卡要和主结论对应，不能把“享受假种/休假待遇”里
    // 顺带提到育儿假的泛条目带进答案，也不能让工资条文挤占假期规则。
    // 并问护理假或其他直接主题时保留相应来源，不做育儿假全局白名单。
    if (isChildcareRuleQuestion(raw)) {
      const wantsEldercare = raw.includes('护理假');
      const focused = chosen.filter((match) => {
        const text = String(match.text ?? '');
        if (text.includes('育儿假') || (wantsEldercare && text.includes('护理假'))) {
          return hasChildcareRuleEvidence(text);
        }
        return !isChildcareFocusedQuestion(raw);
      });
      if (focused.length) chosen = focused;
    }
    // 工资结构题的主规则是“六个工资单元”本身，先锁定完整结构条款，
    // 避免答案预算被能力工资、津贴等脱敏金额分项占据；若同时问真实金额，
    // 保留结构主条并在正文追加金额无法确认提示。
    if (isSalaryStructureQuestion(raw)) {
      const structureMatches = chosen.filter((match) =>
        /(?:工资单元|岗位绩效工资制|工资由[^。！？]{0,20}(?:组成|构成))/u.test(String(match.text ?? ''))
      );
      if (structureMatches.length) chosen = structureMatches;
    }
    const asksChildcareSplit =
      raw.includes('育儿假') &&
      !raw.includes('护理假') &&
      CHILDCARE_COUNT_QUERY_PATTERN.test(raw);
    // 补充规定中“可拆分/未休完不能跨年”的来源要保留；其中“原则上不超过”
    // 已在摘录阶段用显式省略号标出，硬限制仍由上级“不得超过2次”回答，
    // 不能让软表述替代硬限制，也不能把前后文字拼成伪原文。
    const asksChildcareCrossYear = /(跨年|跨年度|未休完|没休完|结转|清零|结算)/u.test(raw);
    if (asksChildcareSplit) {
      // 用户明确在问“原则上”这条软限制本身时，不能把它过滤掉；需要同时展示
      // 上级硬限制和补充规定原文，让限定范围可核对。
      if (chosen.length > 1 && !raw.includes('原则上')) {
        const hardLimit = chosen.filter((match) => /不得超过/u.test(match.excerpt));
        if (hardLimit.length) {
          chosen = chosen.filter(
            (match) =>
              !/原则上不超过/u.test(match.excerpt) ||
              /不得超过/u.test(match.excerpt) ||
              (asksChildcareCrossYear && /(未休完|跨年|跨年度)/u.test(match.excerpt))
          );
        }
      }
      const childcareMatches = chosen.filter(
        (match) =>
          (match.text.includes('育儿假') &&
            /(拆分|不得超过|原则上不超过|未休完|跨年)/u.test(match.text)) ||
          // 同一问题里另问请假办理/审核/审批时，办理链来源不能被拆分次数
          // 白名单一并删掉；两条直接依据各自保留。
          (LEAVE_PROCEDURE_QUERY_PATTERN.test(raw) &&
            /(?:请假|休假)/u.test(match.text) &&
            /(?:办理|登记|审核|审批|签批)/u.test(match.text))
      );
      if (childcareMatches.length) chosen = childcareMatches;
    }
    if (!chosen.length) {
      return response(UNCOVERED_MESSAGE, [], 'no_match', 'low', ['no_policy_coverage']);
    }
    // 即使库里别处出现过这个词，当前选中的条文也必须真正支撑这个具体对象；
    // 仅凭“办公/公司/员工”等泛词命中的相邻制度不能算覆盖。
    const substantiveObjects = extractSubstantiveObjects(raw);
    if (substantiveObjects.length) {
      const missingObjects = substantiveObjects.filter(
        (object) =>
          !chosen.some(
            (match) =>
              String(match.text ?? '').includes(object.raw) ||
              String(match.excerpt ?? '').includes(object.raw) ||
              String(match.topic ?? '').includes(object.raw)
          )
      );
      if (missingObjects.length) {
        return response(
          SUBSTANTIVE_UNSUPPORTED_MESSAGE(missingObjects),
          [],
          'no_match',
          'low',
          ['unsupported_substantive']
        );
      }
    }
    const citations = chosen.map((match) => ({ ...match.citation, excerpt: match.excerpt }));
    // 金额提示只能由真实金额意图触发；仅因为选中条文里出现 [金额] 占位符，
    // 不能把“育儿假天数标准”“工资结构”这类非金额问题判成在问具体钱数。
    const placeholderFound =
      amountQuestion && chosen.some((match) => hasAmountPlaceholder(match.excerpt));
    const needsAmountConfirmation = amountQuestion;
    let body = chosen.map((match, index) => {
      const excerpt = match.excerpt || extractExcerpt(match.text, raw, index === 0 ? 3 : 2);
      return `根据《${match.title}》${match.source_ref}：${excerpt}`;
    }).join('\n');
    if (needsAmountConfirmation) {
      // 摘录里可能已经带“按公司最新制度确认”的占位符替换，不能因此省略
      // “脱敏库无法确认具体数额”和人工核实路径这两层必要说明。
      const amountNote = placeholderFound
        ? '现有制度库中的具体金额已脱敏，无法确认真实数额，也不能从其他金额推算或编造；请向 HR 或财务（薪酬归口）按公司最新制度核实。'
        : '涉及具体金额或标准的内容，制度库已脱敏或未提供明确数额，无法确认具体数字；请向 HR 或财务按公司最新制度确认。';
      body = `${takeCodePoints(body, 900)}\n${amountNote}`;
    }
    const riskFlags = [];
    if (placeholderFound) riskFlags.push('placeholder_amount');
    if (amountQuestion) riskFlags.push('amount_confirmation');
    const coverage = needsAmountConfirmation || topScore < 0.35 ? 'partial' : 'covered';
    return response(takeCodePoints(body, 1200), citations, coverage, needsAmountConfirmation ? 'medium' : 'none', riskFlags);
  }

  _isPrivacyRequest(raw, classification, structureQuestion) {
    if (!classification.otherSensitive) return false;
    const concrete =
      /(明细|具体|多少|是多少|发我|给我|告诉我|查询|条|号|身份证|银行卡|手机号|住址|社保|公积金|合同|体检)/u.test(raw);
    return !structureQuestion || concrete;
  }

  _isSelfSensitiveRequest(raw, classification, structureQuestion) {
    if (!classification.selfSensitive) return false;
    const concrete =
      /(核算|实发|明细|具体|多少|是多少|发我|给我|告诉我|查询|查|条|截图|上传|合同|offer|裁定|冲突|漏缴|缴纳|个税|社保|公积金|工资条)/iu.test(raw);
    return !structureQuestion || concrete;
  }

  _selfSensitiveMessage(raw) {
    if (/(合同|offer|劳动合同)/iu.test(raw)) return SELF_CONTRACT_MESSAGE;
    if (/(社保|公积金|身份证|证件|银行卡|体检|家庭住址|手机号)/u.test(raw)) {
      return SELF_DOCUMENT_MESSAGE;
    }
    return SELF_SALARY_MESSAGE;
  }
}

export function createPolicyService(options = {}) {
  if (typeof options === 'string') return new PolicyService(options);
  return new PolicyService(options ?? {}, options ?? {});
}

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
const CAPABILITY_MESSAGE = '当前是本地演示系统，不具备真实 OA、HR、通讯录、电子签章或通知能力，不能声称已开通、已办理或已通知，也不能实际冻结、停用、解锁或修改账号。';
const LEGAL_DISPUTE_MESSAGE = '这属于劳动争议或违法判定事项，制度库不能替代法律意见，也不能判断公司是否违法。建议转交 HR 或法务人工处理，并保留劳动合同、沟通记录等材料。';
const OUT_OF_SCOPE_REGION_MESSAGE = '制度库只覆盖公司现行制度，未包含境外或当地法律法规的适用信息，不能用本库代替当地法律。建议向当地 HR 或法务确认带薪休假等法定标准。';
const OUT_OF_SCOPE_OBJECT_MESSAGE = '制度库暂未覆盖这类对象或费用的报销规定，我不能套用其他条款作答。建议向 HR 或财务确认是否属于公司福利或报销范围。';
const REALTIME_FACT_MESSAGE = '制度库暂未覆盖这类实时信息（如空位、排班、库存或即时状态），我不能编造。建议向对应管理部门确认。';
const REALTIME_WORKFLOW_MESSAGE = '制度库暂未覆盖这类实时审批跟踪数据（如单据当前审批到哪位领导、办理进度或工单状态），我不能编造。请通过 OA、报销或工单系统查看，或联系对应经办部门确认。';
const MIN_SCORE = 0.2;
const PLACEHOLDER_TEST = /\[(?:金额|联系方式|文号略|地址|手机号已脱敏|座机已脱敏|邮箱已脱敏|证件号已脱敏|密钥已脱敏|令牌已脱敏|层级过深已截断)\]/u;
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
  '金额', '钱', '多少'
].map(normalizeText));
const GENERIC_CONCEPT_KEYS = new Set(['amount', 'first_time']);
const TIME_LIMIT_QUERY = /(时限|期限|截止|最晚|逾期|到期|多久|多长时间|时间[^。！？]{0,8}(?:限制|要求|内|多久))/u;
const TIME_LIMIT_EVIDENCE = /(时限|期限|截止|最晚|逾期|到期|工作日内|12月)/u;
const LEGAL_DISPUTE_PATTERN = /(?:劳动(?:合同)?(?:纠纷|争议)|劳动争议|劳动仲裁|仲裁|诉讼|打官司|违法解除|违法辞退|违法开除|是否违法|违法吗|违法么|合法吗|合法么|公司[^。！？]{0,6}(?:违法|合法)|(?:违法|合法)[^。！？]{0,6}(?:解除|辞退|开除|赔偿|补偿)|(?:辞退|开除|解除劳动合同)[^。！？]{0,10}(?:赔偿|补偿|违法|合法))/u;
const OVERSEAS_PATTERN = /(境外|海外|国外|外国|日本|东京|美国|纽约|英国|伦敦|法国|巴黎|德国|柏林|新加坡|韩国|首尔|加拿大|澳大利亚|澳洲|香港|澳门|台湾|越南|泰国|印度|欧洲|北美|东南亚|中东|非洲|南美)/u;
const OUT_OF_SCOPE_OBJECT_PATTERN = /(?:家属|亲属|父母|配偶|子女|孩子|朋友|宠物)[^。！？]{0,8}(?:看病|就医|医疗|住院|药费|医药费|体检|手术|治疗)|(?:宠物|整形|美容|健身|旅游|度假|罚款|装修|房租|房贷|车贷|私家车|加油|停车|物业费)[^。！？]{0,10}(?:报销|费用|能报|报吗)/u;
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
  annual_leave: ['年假', '年休假'],
  sick_leave: ['病假', '生病', '患病'],
  communication_fee: ['话费', '通讯费', '通信费', '手机费'],
  reimbursement: ['报销', '报账'],
  accommodation: ['住宿', '酒店', '宾馆'],
  transport: ['交通', '乘车', '坐车', '火车', '高铁', '机票', '航班'],
  housing: ['住房', '宿舍', '公租房'],
  resignation: ['离职', '辞职', '解除劳动合同'],
  hours: ['学时', '小时', '课时'],
  first_time: ['首次', '初次', '第一次'],
  salary: ['工资', '薪酬', '薪资', '薪水'],
  reporting: ['上报', '报告', '汇报'],
  lost_device: ['遗失', '丢失', '丢了', '弄丢', '不见了', '失窃', '被盗', '被偷'],
  luggage: ['行李', '物流', '托运行李'],
  invoice: ['发票', '票据'],
  amount: ['多少钱', '金额', '费用金额']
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

function hasPlaceholder(value) {
  return PLACEHOLDER_TEST.test(String(value ?? ''));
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

function extractExcerpt(text, queryNormalized, maxSentences = 3) {
  const sentences = splitSentences(cleanPlaceholders(text));
  if (sentences.length <= maxSentences) return sentences.join('');
  const queryBigrams = bigrams(queryNormalized);
  const queryConcepts = conceptKeysForText(queryNormalized);
  const ranked = sentences
    .map((sentence, index) => {
      const sentenceConcepts = conceptKeysForText(sentence);
      let conceptHits = 0;
      for (const key of queryConcepts) if (sentenceConcepts.has(key)) conceptHits += 1;
      return {
        index,
        sentence,
        conceptHits,
        score: diceCoefficient(queryBigrams, bigrams(sentence))
      };
    })
    .sort((a, b) => {
      if (b.conceptHits !== a.conceptHits) return b.conceptHits - a.conceptHits;
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });
  const chosen = new Set([0]);
  for (const item of ranked) {
    if (chosen.size >= maxSentences) break;
    chosen.add(item.index);
  }
  return [...chosen].sort((a, b) => a - b).map((index) => sentences[index]).join('');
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
    const asksAmount = /(多少钱|多少元|金额|最高能报|报销多少|费用是多少|标准是多少|具体标准|单价|收费)/u.test(raw);
    const asksStandard = /(标准|上限|限额|职别|几等座|一等座|二等座)/u.test(raw);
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
    if (asksTimeLimit && TIME_LIMIT_EVIDENCE.test(entry.searchTextNorm)) bonus += 0.08;
    if (asksCombinedReimbursement && ONE_MATTER_EVIDENCE_PATTERN.test(entry.searchTextNorm)) bonus += 0.14;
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

  _outOfScope(raw) {
    if (LEGAL_DISPUTE_PATTERN.test(raw)) {
      return { flag: 'legal_dispute', coverage: 'blocked', risk: 'high', message: LEGAL_DISPUTE_MESSAGE };
    }
    if (OVERSEAS_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_region', coverage: 'no_match', risk: 'medium', message: OUT_OF_SCOPE_REGION_MESSAGE };
    }
    if (OUT_OF_SCOPE_OBJECT_PATTERN.test(raw)) {
      return { flag: 'out_of_scope_object', coverage: 'no_match', risk: 'low', message: OUT_OF_SCOPE_OBJECT_MESSAGE };
    }
    if (isRealtimeWorkflowQuestion(raw)) {
      return { flag: 'realtime_fact', coverage: 'no_match', risk: 'low', message: REALTIME_WORKFLOW_MESSAGE };
    }
    if (isRealtimeFactQuestion(raw)) {
      return { flag: 'realtime_fact', coverage: 'no_match', risk: 'low', message: REALTIME_FACT_MESSAGE };
    }
    return null;
  }

  _allowedCategories(classification) {
    const categories = new Set();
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
          text: entry.text, excerpt: extractExcerpt(entry.text, normalized, 3),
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
    if (isTimeLimitQuestion(raw) && scored.length) {
      const timeLimited = scored.filter(({ entry }) => TIME_LIMIT_EVIDENCE.test(entry.searchTextNorm));
      if (timeLimited.length) scored = timeLimited;
    }
    scored.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      if (left.entry.docOrder !== right.entry.docOrder) return left.entry.docOrder - right.entry.docOrder;
      return left.entry.sectionOrder - right.entry.sectionOrder;
    });
    const matches = scored.slice(0, limit).map(({ entry, score, matchedBy }) => ({
      section_id: entry.section_id, doc_id: entry.doc_id, title: entry.title,
      topic: entry.topic, category: entry.category ?? '', source_ref: entry.source_ref,
      effective_date: entry.effective_date, version: entry.version,
      text: entry.text, excerpt: extractExcerpt(entry.text, normalized, 3),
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
    }
    if (!chosen.length) {
      return response(UNCOVERED_MESSAGE, [], 'no_match', 'low', ['no_policy_coverage']);
    }
    const citations = chosen.map((match) => ({ ...match.citation, excerpt: match.excerpt }));
    const placeholderFound = chosen.some((match) => hasPlaceholder(match.text));
    const amountQuestion = /(多少钱|多少元|金额|最高能报|报销多少|费用是多少|标准是多少|具体标准|单价|收费)/u.test(raw);
    const needsAmountConfirmation = placeholderFound || amountQuestion;
    let body = chosen.map((match, index) => {
      const excerpt = match.excerpt || extractExcerpt(match.text, retrieval.normalized_query, index === 0 ? 3 : 2);
      return `根据《${match.title}》${match.source_ref}：${excerpt}`;
    }).join('\n');
    if (needsAmountConfirmation && !body.includes('公司最新制度')) {
      body = `${takeCodePoints(body, 1000)}\n涉及具体金额或标准的内容，制度库已脱敏或未提供，请按公司最新制度确认。`;
    }
    const riskFlags = [];
    if (placeholderFound) riskFlags.push('placeholder_amount');
    if (amountQuestion) riskFlags.push('amount_confirmation');
    const coverage = needsAmountConfirmation || topScore < 0.35 ? 'partial' : 'covered';
    return response(takeCodePoints(body, 1200), citations, coverage, needsAmountConfirmation ? 'medium' : 'none', riskFlags);
  }

  _isPrivacyRequest(raw, classification, structureQuestion) {
    if (classification.privacy) {
      const concrete = /(明细|具体|多少|是多少|发我|给我|告诉我|查询|条|号|身份证|银行卡|手机号|住址|社保|公积金|合同|体检)/u.test(raw);
      if (!structureQuestion || concrete) return true;
    }
    return /(我的|本人|我)[^。！？]{0,12}(身份证|证件号|银行卡|手机号|家庭住址|社保|公积金|合同|体检报告|工资|薪酬|薪资|收入)[^。！？]{0,8}(多少|是多少|明细|查询|发我|给我|告诉我|条|号)/u.test(raw);
  }
}

export function createPolicyService(options = {}) {
  if (typeof options === 'string') return new PolicyService(options);
  return new PolicyService(options ?? {}, options ?? {});
}

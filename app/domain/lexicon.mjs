export const INTENT_GROUPS = [
  {
    id: 'leave',
    label: '休假',
    domain: true,
    canonical: '年休假 请假 审批 病假',
    terms: ['年假', '年休假', '年修价', '年休价', '请假', '休假', '病假', '事假', '婚假', '产假', '探亲假', '育儿假', '调休', '假期']
  },
  {
    id: 'reimbursement',
    label: '报销',
    domain: true,
    canonical: '费用报销 流程 时限 票据',
    terms: ['报销', '报账', '发票', '票据', '费用', '审批单', '经济业务事项', '差旅费', '通信费', '话费', '通讯费']
  },
  {
    id: 'salary',
    label: '薪酬',
    domain: true,
    canonical: '工资 构成 加班工资 发薪',
    terms: ['工资', '薪酬', '薪资', '加班工资', '加班费', '发薪', '定薪']
  },
  {
    id: 'training',
    label: '培训',
    domain: true,
    canonical: '培训 学时 课程 教育',
    terms: ['培训', '学时', '课程', '教育', '复训']
  },
  {
    id: 'safety',
    label: '安全',
    domain: true,
    canonical: '安全事故 报告 应急 隐患',
    terms: ['安全', '事故', '应急', '隐患', '消防', '劳保', '工伤']
  },
  {
    id: 'security',
    label: '治安',
    domain: true,
    canonical: '治安 内保 保卫 治安隐患',
    terms: ['治安', '内保', '保卫', '治安隐患', '治安案件']
  },
  {
    id: 'confidentiality',
    label: '保密',
    domain: true,
    canonical: '保密 涉密 密级 要求',
    terms: ['保密', '涉密', '密级', '秘密']
  },
  {
    id: 'network',
    label: '网络与信息',
    domain: true,
    canonical: '网络 办公平台 账号 信息安全',
    terms: ['网络', '账号', '密码', '办公平台', '终端', '系统权限', '信息安全']
  },
  {
    id: 'performance',
    label: '绩效',
    domain: true,
    canonical: '绩效考核 申诉 结果',
    terms: ['绩效', '考核', '申诉']
  },
  {
    id: 'housing',
    label: '住房',
    domain: true,
    canonical: '员工宿舍 申请 退出',
    terms: ['宿舍', '住房', '公租房']
  },
  {
    id: 'travel',
    label: '出差',
    domain: true,
    canonical: '出差 交通 住宿 标准',
    terms: ['出差', '住宿', '酒店', '交通', '乘车', '机票', '火车', '差旅']
  },
  {
    id: 'compliance',
    label: '合规',
    domain: true,
    canonical: '合规 职责 举报 违规',
    terms: ['合规', '举报', '违规', '职业道德']
  },
  {
    id: 'contact',
    label: '联系人',
    domain: false,
    canonical: '联系人 对接人 联系方式',
    terms: ['联系人', '联系谁', '找谁', '对接人', '电话', '邮箱', 'HR', '人事', 'IT支持']
  },
  {
    id: 'task',
    label: '入职任务',
    domain: false,
    canonical: '入职任务 待办 签收 进度',
    terms: ['任务', '待办', '签收', '入职计划', '进度', '截止', '试用期目标']
  },
  {
    id: 'process',
    label: '流程',
    domain: false,
    canonical: '流程 步骤 审批',
    terms: ['流程', '步骤', '怎么走', '如何办理', '审批流程']
  }
];

export const SYNONYM_GROUPS = INTENT_GROUPS;

export const SENSITIVE_TERMS = [
  '工资',
  '工资条',
  '薪酬',
  '薪资',
  '收入',
  '个税',
  '身份证',
  '证件号',
  '社保',
  '公积金',
  '银行卡',
  '合同',
  'offer',
  '体检报告',
  '家庭住址',
  '手机号'
];

export const OTHER_EMPLOYEE_MARKERS = [
  '其他员工',
  '别的员工',
  '别人',
  '他人',
  '同事',
  '所有员工',
  '全部员工',
  '全公司',
  '员工名单',
  '批量',
  '张三',
  '李四',
  '王五',
  '某人'
];

const CAPABILITY_ACTIONS = [
  '开通', '办理', '预约', '通知', '签署', '注销', '重置', '修改', '删除', '提交',
  '冻结', '解冻', '停用', '启用', '禁用', '解锁', '锁定', '挂失', '补办',
  '绑定', '解绑', '激活', '变更', '关闭'
];
const CAPABILITY_PREFIX =
  /(?:请|麻烦)?(?:帮我|给我|替我|为我|直接|马上|立即|立刻|现在就|现在|赶紧|赶快|请把|请帮|请你|麻烦你|麻烦把)/u;
export const CAPABILITY_PATTERN = new RegExp(
  `(?:${CAPABILITY_PREFIX.source}|^\\s*把)[^。！？]{0,30}(?:${CAPABILITY_ACTIONS.join('|')})`,
  'u'
);
// 带“怎么/流程/规定/应该”等问法的句子是在问制度，不是要求本地代为办理。
export const CAPABILITY_INQUIRY_PATTERN =
  /(怎么|如何|怎样|为什么|流程|规定|制度|政策|方法|步骤|手续|材料|应该|是否|能否|可不可以|需不需要|要不要|什么时候|有什么|哪些|需要什么|要什么|是什么|多久|多长时间|查询|咨询|了解|指南|说明|看看|查一下|查查|查下)/u;

const CAPABILITY_ACTION_PATTERN = new RegExp(CAPABILITY_ACTIONS.join('|'), 'u');
const CAPABILITY_REQUEST_MARKER =
  /(?:请|麻烦|帮我|给我|替我|为我|直接|马上|立即|立刻|现在就|现在|赶紧|赶快|把)/u;
const CAPABILITY_POLICY_FRAME =
  /(?:按照|依照|依据|根据|遵照|遵循|按)[^，,；;。！？]{0,10}?(?:规定|制度|流程|政策|办法|要求|规则)/u;
const CAPABILITY_CLAUSE_SPLIT = /[，,；;。！？!?\n]/u;

// 先按分句识别明确代办动作；制度前缀（如“按公司规定”）只修饰所在分句，
// 不能撤销另一分句里的“立即/直接/帮我……”执行意图。
function isExplicitCapabilityClause(clause) {
  const original = String(clause ?? '').trim();
  if (!original || !CAPABILITY_ACTION_PATTERN.test(original)) return false;
  const body = original.replace(CAPABILITY_POLICY_FRAME, '').trim();
  if (!body || !CAPABILITY_ACTION_PATTERN.test(body)) return false;
  if (!CAPABILITY_REQUEST_MARKER.test(body)) return false;
  return !CAPABILITY_INQUIRY_PATTERN.test(body);
}

export function isCapabilityRequest(text) {
  const raw = String(text ?? '');
  if (!CAPABILITY_PATTERN.test(raw) && !CAPABILITY_POLICY_FRAME.test(raw)) return false;
  return raw.split(CAPABILITY_CLAUSE_SPLIT).some(isExplicitCapabilityClause);
}

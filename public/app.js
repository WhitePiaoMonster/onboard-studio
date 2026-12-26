/* Onboard Studio — zero-dependency local SPA. All API text is rendered with textContent. */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const ROUTES = { workbench: ['Agent 工作台', 'AGENT WORKBENCH'], plan: ['我的入职计划', 'ONBOARDING PLAN'], capabilities: ['能力配置', 'CAPABILITY LAB'], logs: ['执行日志', 'AUDIT TRAIL'], about: ['作品说明', 'CASE STUDY'] };
const PHASES = { day1: { name: '第 1 天', order: 1, due: 1 }, week1: { name: '第 1 周', order: 2, due: 7 }, month1: { name: '第 1 个月', order: 3, due: 30 }, month3: { name: '第 3 个月', order: 4, due: 90 } };
const TYPE_LABELS = { read: '阅读', sign: '签收', training: '培训', quiz: '测验', confirm: '确认' };
const STATUS = { available: ['可操作', 'progress'], rejected: ['已驳回 · 需重提', 'danger'], pending: ['待完成', 'pending'], in_progress: ['进行中', 'progress'], completed: ['已完成', 'success'], done: ['已完成', 'success'], pending_hr_confirmation: ['待 HR 确认', 'warning'], pending_hr: ['待 HR 确认', 'warning'], blocked: ['已阻塞', 'danger'], locked: ['已锁定', 'danger'], overdue: ['已逾期', 'danger'], failed: ['失败', 'danger'], passed: ['通过', 'success'], running: ['进行中', 'progress'], skipped: ['已跳过', 'muted'], not_submitted: ['未提交', 'pending'], unknown: ['状态未返回', 'muted'] };
const DEMO_CONFIRM = {
  read: { action: '提交阅读确认', check: '我已阅读并理解该任务要求的制度或说明。' },
  sign: { action: '提交签收确认', check: '我已核对内容并确认签收。' },
  training: { action: '提交培训确认', check: '我已实际参加并完成该培训。' },
  confirm: { action: '提交确认', check: '我已核对并确认以上信息。' }
};
const QUICK_QUESTIONS = ['入职第一天需要完成哪些事项？', '年假怎么申请，需要提前多久？', '安全培训有哪些要求？', '我该联系谁办理入职手续？'];
const state = {
  boot: null, bootStatus: 'loading', bootAttempt: 0, employees: [], employee: null, generation: 0, route: 'workbench',
  tasks: null, progress: null, taskLoading: false, taskError: null, taskSeq: 0, taskPending: false, dialogTaskId: null,
  messages: new Map(), sessions: new Map(), queryPending: false, trace: null, traceEmployee: null,
  skills: null, tools: null, capTab: 'skills', capLoading: false, capErrors: { skills: null, tools: null }, skillSaving: null, skillTesting: null, toolPending: null, capSeq: 0,
  logs: null, logsLoading: false, logsError: null, logsSeq: 0, selectedLog: null
};
const dom = {
  appView: $('#app-view'), bootView: $('#boot-view'), main: $('#main-content'), select: $('#employee-select'), offlineChip: $('#offline-chip'), offlineText: $('#offline-text'), syntheticChip: $('#synthetic-chip'), connectionBanner: $('#connection-banner'), sidebar: $('#sidebar'), navToggle: $('#nav-toggle'), navScrim: $('#nav-scrim'),
  chatLog: $('#chat-log'), chatForm: $('#chat-form'), chatInput: $('#chat-input'), sendButton: $('#send-button'), charCount: $('#char-count'), quick: $('#quick-questions'), execution: $('#execution-content'), traceState: $('#trace-state'),
  planProgress: $('#plan-progress'), planContent: $('#plan-content'), capPanel: $('#cap-panel'), logsLayout: $('#logs-layout'), taskDialog: $('#task-dialog'), taskDialogTitle: $('#task-dialog-title'), taskDialogMeta: $('#task-dialog-meta'), taskDialogBody: $('#task-dialog-body'), taskDialogActions: $('#task-dialog-actions'), toast: $('#toast')
};
let toastTimer;
const mobileNavQuery = window.matchMedia('(max-width: 980px)');
function syncNavInert() { const open = dom.sidebar.classList.contains('is-open'); dom.sidebar.inert = mobileNavQuery.matches && !open; dom.navScrim.setAttribute('aria-hidden', String(!open)); }
class ApiError extends Error { constructor(message, status, code, details) { super(message || '请求失败'); this.name = 'ApiError'; this.status = status; this.code = code; this.details = details; } }
async function api(path, options = {}) {
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  let response;
  try { response = await fetch(path, { ...options, headers }); } catch { throw new ApiError('无法连接本地服务，请确认服务已启动。', 0, 'NETWORK_ERROR'); }
  const raw = await response.text();
  let data = null;
  if (raw) { try { data = JSON.parse(raw); } catch { throw new ApiError(`接口返回了无法解析的响应（HTTP ${response.status}）。`, response.status, 'INVALID_JSON'); } }
  if (!response.ok) { const error = data && data.error ? data.error : {}; throw new ApiError(error.message || `请求失败（HTTP ${response.status}）`, response.status, error.code, error.details); }
  return data;
}
function el(tag, className = '', text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined && text !== null) node.textContent = String(text); return node; }
function add(parent, ...children) { children.flat().forEach((child) => { if (child !== null && child !== undefined) parent.append(child); }); return parent; }
function button(label, className, onClick, type = 'button') { const node = el('button', className, label); node.type = type; if (onClick) node.addEventListener('click', onClick); return node; }
function input(type, value, attrs = {}) { const node = el('input'); node.type = type; if (value !== undefined && value !== null) node.value = String(value); Object.entries(attrs).forEach(([key, val]) => node.setAttribute(key, String(val))); return node; }
function field(labelText, control, hint) { const wrap = el('label', 'field'); add(wrap, el('span', 'field-label', labelText), control); if (hint) wrap.append(el('small', 'field-hint', hint)); return wrap; }
function clear(node) { node.replaceChildren(); return node; }
function setText(selector, text, root = document) { const node = $(selector, root); if (node) node.textContent = text ?? '—'; }
function label(value, fallback = '未返回') { return value === undefined || value === null || value === '' ? fallback : String(value); }
function pretty(value) { if (value === undefined) return '未返回'; if (typeof value === 'string') { try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; } } try { return JSON.stringify(value, null, 2); } catch { return String(value); } }
function count(value) { return value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null; }
function coverageStatus(value) { return ({ full: '完全覆盖', complete: '完全覆盖', covered: '已覆盖', partial: '部分覆盖', incomplete: '未完全覆盖', none: '未覆盖', missing: '缺失' })[String(value || '').toLowerCase()] || label(value, ''); }
function coverageSummary(value) {
  if (value === undefined || value === null) return '未返回';
  if (typeof value === 'boolean') return value ? '已覆盖' : '未完全覆盖';
  if (typeof value === 'number') { const percent = Math.max(0, Math.min(100, value >= 0 && value <= 1 ? value * 100 : value)); return `${Math.round(percent)}%`; }
  if (typeof value === 'string') return value;
  if (typeof value !== 'object') return label(value);
  const parts = [];
  let percent = count(value.percent ?? value.percentage ?? value.coverage_percent);
  if (percent !== null) percent = Math.max(0, Math.min(100, percent));
  else { const ratio = count(value.ratio ?? value.coverage_ratio ?? value.coverage); if (ratio !== null) percent = Math.max(0, Math.min(100, ratio <= 1 ? ratio * 100 : ratio)); }
  const coveredRaw = value.covered;
  const coveredIsBoolean = typeof coveredRaw === 'boolean';
  const coveredCount = coveredIsBoolean ? null : Array.isArray(coveredRaw) ? coveredRaw.length : count(coveredRaw);
  const totalRaw = value.total_count ?? value.required_count ?? (Array.isArray(value.required) ? value.required.length : Array.isArray(value.total) ? value.total.length : value.total);
  const total = count(totalRaw);
  if (!coveredIsBoolean && percent === null && coveredCount !== null && total) percent = (coveredCount / total) * 100;
  if (coveredIsBoolean && percent === null) percent = coveredRaw ? 100 : 0;
  if (percent !== null) parts.push(`${Math.round(percent)}%`);
  if (coveredIsBoolean) parts.push(coveredRaw ? '已覆盖' : '未完全覆盖');
  else if (coveredCount !== null && total !== null) parts.push(`已覆盖 ${coveredCount}/${total}`);
  else if (coveredCount !== null) parts.push(`已覆盖 ${coveredCount} 项`);
  if (value.status) { const status = coverageStatus(value.status); if (status) parts.push(status); }
  if (Array.isArray(value.missing) && value.missing.length) parts.push(`缺失 ${value.missing.length} 项`);
  if (!parts.length) return '已返回（详情可展开）';
  return [...new Set(parts)].join(' · ');
}
function employeeId(emp) { return emp ? String(emp.employee_id || emp.id || '') : ''; }
function employeeLabel(emp) { return emp ? [emp.name, emp.department, emp.role].filter(Boolean).join(' · ') || employeeId(emp) : '未选择员工'; }
function modeLabel(mode) { if (mode === 'offline-rule') return '本地离线 · 规则模式'; if (mode && String(mode).includes('online')) return '混合模式 · 在线模型'; return mode ? String(mode) : '本地服务'; }
function statusInfo(value) { const key = String(value || '').toLowerCase(); if (STATUS[key]) return { key, label: STATUS[key][0], tone: STATUS[key][1] }; return { key: key || 'pending', label: key || '待完成', tone: 'pending' }; }
function statusChip(value) { const info = statusInfo(value); return el('span', `status-pill tone-${info.tone}`, info.label); }
function riskLabel(level) { return ({ low: '低风险', medium: '中风险', high: '高风险', critical: '高风险' })[String(level || '').toLowerCase()] || label(level, '风险未知'); }
function formatDate(value, withTime = true) { if (!value) return '未返回时间'; const date = new Date(value); if (Number.isNaN(date.getTime())) return String(value); return new Intl.DateTimeFormat('zh-CN', withTime ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' } : { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
function duration(ms) { const value = count(ms); if (value === null) return null; return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} s` : `${value} ms`; }
function totalDuration(steps) { const values = (Array.isArray(steps) ? steps : []).map((step) => count(step.duration_ms)).filter((value) => value !== null); return values.length ? values.reduce((sum, value) => sum + value, 0) : null; }
function errorText(error) { return error && error.message ? error.message : '请求失败，请稍后重试。'; }
function toast(message, tone = 'info') { clearTimeout(toastTimer); dom.toast.className = `toast is-visible tone-${tone}`; dom.toast.textContent = message; toastTimer = setTimeout(() => { dom.toast.className = 'toast'; }, 3600); }
function jsonDetails(title, value) { const details = el('details', 'json-details'); const summary = el('summary'); add(summary, el('span', '', title), el('span', 'json-hint', 'JSON')); const pre = el('pre', 'json-block'); pre.textContent = pretty(value); return add(details, summary, pre); }
function emptyBlock(title, text) { const wrap = el('div', 'empty-state'); add(wrap, el('span', 'empty-mark', '◇'), el('h3', '', title), el('p', '', text)); return wrap; }
function errorBlock(error, onRetry, title = '加载失败') { const wrap = el('div', 'inline-error'); wrap.setAttribute('role', 'alert'); add(wrap, el('strong', '', title), el('p', '', errorText(error))); if (error && error.code) wrap.append(el('span', 'error-code', `错误码：${error.code}`)); if (onRetry) wrap.append(button('重试', 'button ghost small', onRetry)); return wrap; }
function skeleton(lines = 3) { const wrap = el('div', 'skeleton-wrap'); wrap.setAttribute('role', 'status'); wrap.setAttribute('aria-label', '加载中'); for (let i = 0; i < lines; i += 1) wrap.append(el('span', 'skeleton-line')); return wrap; }

function updateChrome() {
  const app = state.boot && state.boot.app ? state.boot.app : {};
  const ready = state.bootStatus === 'ready';
  dom.sidebar.classList.toggle('is-ready', ready);
  dom.offlineText.textContent = ready ? modeLabel(app.mode) : '本地服务未就绪';
  dom.offlineChip.classList.toggle('is-ready', ready); dom.offlineChip.classList.toggle('is-error', state.bootStatus === 'error');
  dom.offlineChip.title = ready ? (app.offline_banner || '本地服务已连接') : '无法连接本地 API';
  dom.syntheticChip.title = app.demo_notice || '演示数据均为合成数据';
  setText('#sidebar-mode', ready ? (app.mode === 'offline-rule' ? '本地离线 · 规则模式' : modeLabel(app.mode)) : '等待本地服务');
  setText('#footer-mode', ready ? `${modeLabel(app.mode)} · 合成数据` : '服务未就绪');
  setText('#chat-mode', ready ? (app.mode === 'offline-rule' ? '离线规则' : modeLabel(app.mode)) : '未连接');
  if (ready && app.offline_banner) {
    clear(dom.connectionBanner); dom.connectionBanner.hidden = false;
    dom.connectionBanner.append(el('span', 'banner-mark', 'LOCAL'), el('span', '', app.offline_banner));
    if (app.demo_notice) dom.connectionBanner.append(el('span', 'banner-sep', '·'), el('span', 'banner-muted', app.demo_notice));
  } else dom.connectionBanner.hidden = true;
}

function showBootError(error) {
  state.bootStatus = 'error'; dom.appView.hidden = true; dom.bootView.hidden = false; dom.select.disabled = true;
  clear(dom.bootView);
  const card = el('div', 'boot-card boot-error'); card.setAttribute('role', 'alert'); const heading = el('h1', '', '本地服务尚未就绪'); heading.id = 'boot-title';
  card.append(el('p', 'eyebrow', 'LOCAL SERVICE UNAVAILABLE'), heading, el('p', '', errorText(error)), el('p', 'boot-fineprint', '本页面不会使用内置 JSON 冒充接口成功。请先启动本地后端服务，再重试连接。'));
  if (error && error.code) card.append(el('span', 'error-code', `错误码：${error.code}`));
  const actions = el('div', 'boot-actions'); actions.append(button('重试连接', 'button primary', () => bootApp()));
  card.append(actions, el('p', 'boot-code', '请确认本地服务已启动，并从该服务地址打开此页面后重试。'));
  dom.bootView.append(card); updateChrome();
}

async function bootApp() {
  const attempt = ++state.bootAttempt; state.bootStatus = 'loading'; state.boot = null;
  dom.appView.hidden = true; dom.bootView.hidden = false; dom.select.disabled = true; clear(dom.bootView);
  const card = el('div', 'boot-card'); const heading = el('h1', '', '正在连接本地服务'); heading.id = 'boot-title';
  add(card, el('span', 'boot-spinner'), el('p', 'eyebrow', 'LOCAL SERVICE CHECK'), heading, el('p', '', '检查本地 API、加载合成员工与制度摘要。请稍候。'));
  dom.bootView.append(card); updateChrome();
  try {
    const data = await api('/api/bootstrap');
    if (attempt !== state.bootAttempt) return;
    if (!data || !Array.isArray(data.employees) || data.employees.length === 0) throw new ApiError('bootstrap 未返回可用的 employees 列表。', 200, 'INVALID_BOOTSTRAP');
    const previous = employeeId(state.employee);
    state.boot = data; state.employees = data.employees;
    state.employee = data.employees.find((emp) => employeeId(emp) === previous) || data.employees[0];
    state.generation += 1;
    dom.select.replaceChildren();
    data.employees.forEach((emp) => { const option = el('option', '', employeeLabel(emp)); option.value = employeeId(emp); dom.select.append(option); });
    dom.select.value = employeeId(state.employee); dom.select.disabled = false;
    state.bootStatus = 'ready'; state.tasks = null; state.progress = null; state.taskError = null;
    dom.bootView.hidden = true; dom.appView.hidden = false;
    updateChrome(); setEmployeeContext(); renderQuickQuestions(); renderChat(); renderExecution(); renderAbout();
    applyRoute(routeFromHash()); await loadTasks();
  } catch (error) { if (attempt === state.bootAttempt) showBootError(error); }
}

function setEmployeeContext() {
  const emp = state.employee;
  setText('#welcome-name', emp ? emp.name || '同事' : '同事');
  setText('#welcome-context', emp ? `${emp.department || '部门未返回'} · ${emp.role || '岗位未返回'} · 入职阶段：${(PHASES[emp.stage] && PHASES[emp.stage].name) || label(emp.stage)}` : '请选择演示员工。');
  const summary = state.boot && state.boot.policy_summary;
  setText('#policy-summary-line', summary ? `${label(summary.documents, '—')} 份制度 · ${label(summary.sections, '—')} 条条文 · ${label(summary.qa, '—')} 道原题` : '未返回统计');
  dom.chatInput.disabled = !emp; updateComposer();
}
function updateComposer() {
  const ready = state.bootStatus === 'ready' && !!state.employee;
  dom.sendButton.disabled = !ready || state.queryPending; dom.sendButton.textContent = state.queryPending ? '处理中…' : '发送';
  dom.chatInput.setAttribute('aria-busy', String(state.queryPending));
  $$('#quick-questions button').forEach((btn) => { btn.disabled = !ready || state.queryPending; });
  dom.charCount.textContent = `${dom.chatInput.value.length} / 2000`;
}
function renderQuickQuestions() {
  clear(dom.quick);
  QUICK_QUESTIONS.forEach((question) => dom.quick.append(button(question, 'quick-chip', () => { if (state.queryPending) return; dom.chatInput.value = question; updateComposer(); sendQuestion(question); })));
  updateComposer();
}
function messagesFor(empId) { if (!state.messages.has(empId)) state.messages.set(empId, []); return state.messages.get(empId); }

function citationCard(citation) {
  const card = el('article', 'citation-card'); const heading = el('div', 'citation-head');
  add(heading, el('strong', '', label(citation.title || citation.doc_title || citation.doc_id, '制度引用')), el('span', 'citation-id', label(citation.section_id || citation.id || citation.source_ref, '未返回条号')));
  const meta = el('div', 'citation-meta');
  if (citation.source_ref) meta.append(el('span', '', `来源：${citation.source_ref}`));
  if (citation.effective_date) meta.append(el('span', '', `生效：${citation.effective_date}`));
  card.append(heading, meta);
  const excerpt = citation.excerpt || citation.text; if (excerpt) card.append(el('p', 'citation-text', excerpt));
  return card;
}
function buildCitations(citations) {
  const list = Array.isArray(citations) ? citations : []; const wrap = el('section', 'citations');
  wrap.append(el('h4', '', `引用依据${list.length ? ` · ${list.length}` : ''}`));
  if (!list.length) { wrap.append(el('p', 'muted-note', '本次接口未返回引用。')); return wrap; }
  const grid = el('div', 'citation-grid');
  list.forEach((citation) => grid.append(citation && typeof citation === 'object' ? citationCard(citation) : el('span', 'reference-chip', label(citation))));
  wrap.append(grid); return wrap;
}
function issueText(issue) { return issue && typeof issue === 'object' ? label(issue.message || issue.reason || issue.code || JSON.stringify(issue)) : label(issue); }
function buildRisk(risk) {
  const riskTone = risk && risk.passed === false ? 'risk-failed' : risk && risk.passed === true ? 'risk-passed' : 'risk-neutral';
  const wrap = el('section', `risk-box ${riskTone}`); wrap.append(el('h4', '', '风险审核'));
  const row = el('div', 'risk-row'); row.append(el('span', '', `等级：${riskLabel(risk && risk.level)}`), el('span', '', risk && risk.passed === false ? '未通过' : risk && risk.passed === true ? '已通过' : '状态未声明')); wrap.append(row);
  const issues = Array.isArray(risk && risk.issues) ? risk.issues : [];
  if (issues.length) { const list = el('ul', 'risk-issues'); issues.forEach((issue) => list.append(el('li', '', issueText(issue)))); wrap.append(list); }
  return wrap;
}

function renderChat() {
  clear(dom.chatLog);
  const emp = state.employee; const messages = messagesFor(employeeId(emp));
  if (!messages.length && !state.queryPending) {
    const welcome = el('div', 'chat-welcome');
    add(welcome, el('span', 'welcome-mark', 'OS'), el('h3', '', emp ? `${emp.name || '你好'}，想先了解什么？` : '选择一位演示员工'), el('p', '', '我会依据本地制度与当前任务状态回答，并保留可回查引用。执行链路会显示在右侧。'));
    const tags = el('div', 'welcome-tags'); ['制度问答', '任务状态', '流程解释', '沟通建议'].forEach((tag) => tags.append(el('span', '', tag))); welcome.append(tags); dom.chatLog.append(welcome);
  }
  messages.forEach((message) => {
    if (message.role === 'user') {
      const wrap = el('article', 'message message-user'); const main = el('div', 'message-main');
      add(main, el('p', 'message-text', message.text)); add(wrap, el('div', 'message-avatar', '你'), main); dom.chatLog.append(wrap);
    } else if (message.role === 'assistant') {
      const wrap = el('article', 'message message-assistant'); const body = el('div', 'message-main'); const head = el('div', 'message-head');
      add(head, el('span', 'message-avatar assistant', 'OS'), el('strong', '', 'Onboard Studio'), el('span', 'message-mode', message.mode ? modeLabel(message.mode) : '模式未返回'));
      body.append(head);
      if (message.risk && message.risk.passed === false) body.append(buildRisk(message.risk));
      body.append(el('div', 'answer-copy', message.text || '接口未返回答复正文。'), buildCitations(message.citations));
      if (message.coverage !== undefined) { body.append(el('p', 'message-foot', `覆盖度：${coverageSummary(message.coverage)}`)); if (message.coverage && typeof message.coverage === 'object') body.append(jsonDetails('覆盖度详情', message.coverage)); }
      wrap.append(body); dom.chatLog.append(wrap);
    } else if (message.role === 'error') {
      const wrap = el('article', 'message message-error'); wrap.setAttribute('role', 'alert'); const body = el('div', 'message-main');
      add(body, el('strong', '', '请求未完成'), el('p', '', message.message || '请求失败'));
      if (message.code) body.append(el('span', 'error-code', `错误码：${message.code}`));
      if (message.details !== undefined) body.append(jsonDetails('错误详情', message.details));
      if (message.question) body.append(button('重新尝试', 'button ghost small', () => { if (!state.queryPending) sendQuestion(message.question, { echo: false }); }));
      wrap.append(body); dom.chatLog.append(wrap);
    }
  });
  if (state.queryPending) {
    const pending = el('article', 'message message-assistant message-pending'); const body = el('div', 'message-main');
    add(body, el('div', 'pending-line'), el('span', 'typing-dots', ''), el('span', '', '正在生成计划、检索制度并执行风险审核…')); pending.append(body); dom.chatLog.append(pending);
  }
  updateComposer(); requestAnimationFrame(() => { dom.chatLog.scrollTop = dom.chatLog.scrollHeight; });
}

async function sendQuestion(question, options = {}) {
  const content = String(question || '').trim();
  if (!content || state.queryPending || !state.employee || state.bootStatus !== 'ready') return;
  const emp = state.employee; const empId = employeeId(emp); const gen = state.generation; const messages = messagesFor(empId);
  while (messages.length && messages[messages.length - 1].role === 'error') messages.pop();
  if (options.echo !== false) messages.push({ role: 'user', text: content });
  state.queryPending = true; state.trace = null; state.traceEmployee = empId; dom.chatInput.value = ''; renderChat(); renderExecution();
  const payload = { employee_id: empId, question: content }; if (state.sessions.get(empId)) payload.session_id = state.sessions.get(empId);
  try {
    const result = await api('/api/query', { method: 'POST', body: JSON.stringify(payload) });
    if (gen !== state.generation || employeeId(state.employee) !== empId) return;
    if (!result || typeof result.answer !== 'string') throw new ApiError('查询接口未返回答复正文。', 200, 'INVALID_QUERY_RESPONSE');
    if (result.session_id) state.sessions.set(empId, result.session_id);
    messages.push({ role: 'assistant', text: result.answer, citations: result.citations, coverage: result.coverage, risk: result.risk, mode: result.mode });
    state.trace = result; state.traceEmployee = empId;
  } catch (error) {
    if (gen !== state.generation || employeeId(state.employee) !== empId) return;
    messages.push({ role: 'error', message: errorText(error), code: error && error.code, details: error && error.details, question: content }); state.trace = null;
  } finally {
    if (gen === state.generation && employeeId(state.employee) === empId) { state.queryPending = false; renderChat(); renderExecution(); }
  }
}

function stepStatus(step) { if (step && step.status) return statusInfo(step.status); if (step && step.ok === false) return { label: '失败', tone: 'danger' }; return { label: '状态未返回', tone: 'muted' }; }
function buildTrace(trace) {
  const wrap = el('div', 'trace'); const meta = el('div', 'trace-meta');
  if (trace.execution_id) meta.append(el('span', '', `执行 ${trace.execution_id}`));
  if (trace.mode) meta.append(el('span', '', modeLabel(trace.mode)));
  const durationValue = totalDuration(trace.steps); if (durationValue !== null) meta.append(el('span', '', `总耗时 ${duration(durationValue)}`));
  if (trace.coverage !== undefined) meta.append(el('span', '', `覆盖度 ${coverageSummary(trace.coverage)}`));
  if (meta.childElementCount) wrap.append(meta);
  if (trace.coverage && typeof trace.coverage === 'object') wrap.append(jsonDetails('覆盖度详情', trace.coverage));
  const plan = Array.isArray(trace.plan) ? trace.plan : []; const planBlock = el('section', 'trace-section'); planBlock.append(el('h3', '', 'Planner 计划'));
  if (!plan.length) planBlock.append(el('p', 'muted-note', '接口未返回 Planner 计划。'));
  else plan.forEach((step, index) => {
    const details = el('details', 'trace-step'); const summary = el('summary');
    add(summary, el('span', 'step-index', String(index + 1).padStart(2, '0')), el('span', 'step-summary-main', label(step.name || step.capability_id || step.step_id)), el('span', 'step-type', label(step.type, 'step')));
    const inner = el('div', 'step-body'); const row = el('div', 'step-facts');
    if (step.capability_id) row.append(el('span', '', `能力：${step.capability_id}`));
    if (step.depends_on && step.depends_on.length) row.append(el('span', '', `依赖：${[].concat(step.depends_on).join('、')}`));
    if (step.expected_output) row.append(el('span', '', `预期：${step.expected_output}`));
    if (row.childElementCount) inner.append(row);
    if (step.input !== undefined) inner.append(jsonDetails('输入', step.input));
    if (step.expected_output !== undefined) inner.append(jsonDetails('预期输出', step.expected_output));
    add(details, summary, inner); planBlock.append(details);
  });
  const steps = Array.isArray(trace.steps) ? trace.steps : []; const stepsBlock = el('section', 'trace-section'); stepsBlock.append(el('h3', '', '执行步骤'));
  if (!steps.length) stepsBlock.append(el('p', 'muted-note', '接口未返回执行步骤。'));
  else steps.forEach((step, index) => {
    const info = stepStatus(step); const details = el('details', 'trace-step'); const summary = el('summary'); const right = el('span', 'step-summary-right');
    right.append(step.status ? statusChip(step.status) : el('span', `status-pill tone-${info.tone}`, info.label), el('span', 'duration', duration(step.duration_ms) || '耗时未返回'));
    add(summary, el('span', 'step-index', String(index + 1).padStart(2, '0')), el('span', 'step-summary-main', label(step.name || step.step_id)), right);
    const inner = el('div', 'step-body'); const row = el('div', 'step-facts');
    if (step.type) row.append(el('span', '', `类型：${step.type}`)); if (step.step_id) row.append(el('span', '', `步骤：${step.step_id}`));
    if (row.childElementCount) inner.append(row);
    if (step.input !== undefined) inner.append(jsonDetails('输入', step.input)); if (step.output !== undefined) inner.append(jsonDetails('输出', step.output));
    add(details, summary, inner); stepsBlock.append(details);
  });
  wrap.append(planBlock, stepsBlock);
  wrap.append(trace.risk ? buildRisk(trace.risk) : el('p', 'muted-note', '接口未返回风险审核结果。'));
  return wrap;
}

function renderExecution() {
  clear(dom.execution);
  const empId = employeeId(state.employee);
  if (!state.employee) { dom.traceState.textContent = '待选择员工'; dom.execution.append(emptyBlock('等待员工', '选择演示员工后开始提问。')); return; }
  if (state.queryPending) { dom.traceState.textContent = '执行中'; dom.execution.append(skeleton(4), el('p', 'muted-note', '本次请求的执行计划与步骤会在接口返回后展示，不预填占位步骤。')); return; }
  if (!state.trace || state.traceEmployee !== empId) { dom.traceState.textContent = '待提问'; dom.execution.append(emptyBlock('执行链路尚未开始', '提交问题后，这里会展示真实的 Planner 步骤、Skill / Tool 输入输出、状态、耗时与风险审核。')); return; }
  dom.traceState.textContent = '已完成'; dom.execution.append(buildTrace(state.trace));
}

function taskId(task) { return String(task.task_id || task.id || ''); }
function taskPhase(task) { return task.phase || task.phase_id || 'other'; }
function phaseInfo(phase) { return PHASES[phase] || { name: label(phase, '其他阶段'), order: 99, due: null }; }
function taskStatus(task) { const info = task.status ? statusInfo(task.status) : null; if (info && ['completed', 'done'].includes(info.key)) return info; if (task.blocked || (Array.isArray(task.blocked_by) && task.blocked_by.length)) return statusInfo('blocked'); if (info) return info; if (task.completed) return statusInfo('completed'); if (task.rejected) return statusInfo('rejected'); if (task.available) return statusInfo('available'); if (task.overdue) return statusInfo('overdue'); return { key: 'unknown', label: '状态未返回', tone: 'muted' }; }
function needsDemoConfirmation(task) { return Boolean(task && task.type !== 'sign' && DEMO_CONFIRM[task.type]); }
function taskSubmitText(task, rejected) { if (!DEMO_CONFIRM[task.type]) return rejected ? '重新提交' : '提交完成'; return rejected ? `重新${DEMO_CONFIRM[task.type].action}` : DEMO_CONFIRM[task.type].action; }
function taskDependencies(task) { return [...new Set([].concat(task.depends_on || [], task.blocked_by || []).filter(Boolean).map(String))]; }
function taskById(id) { return (Array.isArray(state.tasks) ? state.tasks : []).find((task) => taskId(task) === String(id)); }
function rejectionFeedbackBlock(task) {
  const reason = typeof task.hr_reason === 'string' ? task.hr_reason.trim() : '';
  const wrap = el('section', 'dialog-section rejection-feedback'); const head = el('div', 'feedback-head');
  add(head, el('h3', '', 'HR 驳回反馈'), el('span', 'status-pill tone-danger', '当前反馈'));
  wrap.append(head, el('p', reason ? 'feedback-reason' : 'feedback-empty', reason || '未记录具体原因。'));
  wrap.append(el('p', 'muted-note', '仅展示当前接口返回的已脱敏驳回原因；任务重提或批准后不再作为当前反馈展示。'));
  return wrap;
}
function signEvidenceBlock(task) {
  const name = typeof task.signed_name === 'string' ? task.signed_name.trim() : '';
  const rawTime = typeof task.signed_at === 'string' ? task.signed_at.trim() : '';
  const time = rawTime && !Number.isNaN(new Date(rawTime).getTime()) ? formatDate(rawTime) : '';
  const wrap = el('section', 'dialog-section sign-evidence'); wrap.append(el('h3', '', '演示签收记录 · 最近一次提交（只读）'));
  if (!name && !rawTime) wrap.append(el('p', 'evidence-empty', '暂无可展示的演示签收证据。'));
  const facts = el('div', 'dialog-facts');
  [['演示姓名', name || '未记录演示姓名'], ['签收时间', time || (rawTime ? '未记录有效的签收时间' : '未记录签收时间')]].forEach(([title, value]) => {
    const item = el('div'); add(item, el('span', '', title), el('strong', '', value)); facts.append(item);
  });
  wrap.append(facts, el('p', 'demo-note', '以上仅为接口实际返回的合成演示证据，不代表身份核验、真实签章或 HR 权限。'));
  return wrap;
}
function validateTasks(data) { if (!data || !Array.isArray(data.tasks)) throw new ApiError('任务接口未返回 tasks 数组。', 200, 'INVALID_TASKS'); return data; }

async function loadTasks() {
  if (!state.employee) return;
  const emp = state.employee; const empId = employeeId(emp); const gen = state.generation; const seq = ++state.taskSeq;
  state.taskLoading = true; state.taskError = null; renderPlan();
  try {
    const data = validateTasks(await api(`/api/tasks?employee_id=${encodeURIComponent(empId)}`));
    if (seq !== state.taskSeq || gen !== state.generation || employeeId(state.employee) !== empId) return;
    state.tasks = data.tasks; state.progress = data.progress || null; state.taskLoading = false; renderPlan();
  } catch (error) {
    if (seq !== state.taskSeq || gen !== state.generation || employeeId(state.employee) !== empId) return;
    state.taskError = error; state.tasks = null; state.progress = null; state.taskLoading = false; renderPlan();
  }
}

function renderPlanProgress() {
  clear(dom.planProgress);
  if (state.taskLoading) { dom.planProgress.append(skeleton(2)); return; }
  if (!state.progress) { dom.planProgress.append(el('p', 'muted-note', '接口未返回 progress，页面不自行推算总体完成率。')); return; }
  const progress = state.progress; const percent = Math.max(0, Math.min(100, count(progress.percent) || 0));
  const summary = el('div', 'progress-summary'); const text = el('div');
  add(text, el('span', 'panel-kicker', 'OVERALL PROGRESS'), el('strong', '', `${label(progress.completed, '—')} / ${label(progress.total, '—')} 项已完成`));
  summary.append(text, el('span', 'progress-percent', `${percent}%`));
  const bar = el('div', 'progress-bar'); bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(percent)); bar.setAttribute('aria-label', '入职计划完成进度');
  const fill = el('span'); fill.style.width = `${percent}%`; bar.append(fill);
  const metrics = el('div', 'plan-metrics');
  [['待 HR 确认', label(progress.pending_hr_confirmation, '—')], ['已逾期', label(progress.overdue, '—')]].forEach(([name, value]) => { const item = el('span', 'plan-metric'); add(item, el('strong', '', value), document.createTextNode(` ${name}`)); metrics.append(item); });
  dom.planProgress.append(summary, bar, metrics);
}

function taskRow(task) {
  const info = taskStatus(task); const row = button('', 'task-row', () => openTask(taskId(task))); row.setAttribute('aria-haspopup', 'dialog');
  const main = el('span', 'task-main'); const top = el('span', 'task-top');
  add(top, el('strong', '', label(task.title, taskId(task))), el('span', `type-badge type-${label(task.type, 'other')}`, TYPE_LABELS[task.type] || label(task.type, '任务')));
  const meta = el('span', 'task-meta'); const deps = taskDependencies(task);
  if (task.due_day !== undefined) meta.append(el('span', '', `D+${task.due_day}`)); if (deps.length) meta.append(el('span', '', `依赖 ${deps.join('、')}`));
  if (task.requires_hr_confirmation) meta.append(el('span', 'demo-mini', 'HR 演示确认'));
  main.append(top, el('span', 'task-desc', label(task.description, '暂无说明')), meta);
  row.append(el('span', `task-dot tone-${info.tone}`), main, statusChip(info.key), el('span', 'row-arrow', '›')); return row;
}

function renderPlan() {
  renderPlanProgress(); clear(dom.planContent);
  if (state.taskLoading) { dom.planContent.append(skeleton(5)); return; }
  if (state.taskError) { dom.planContent.append(errorBlock(state.taskError, () => loadTasks(), '入职计划加载失败')); return; }
  if (!Array.isArray(state.tasks)) { dom.planContent.append(skeleton(4)); return; }
  if (!state.tasks.length) { dom.planContent.append(emptyBlock('暂无任务', '当前员工的任务接口返回为空。')); return; }
  const groups = new Map(); state.tasks.forEach((task) => { const phase = taskPhase(task); if (!groups.has(phase)) groups.set(phase, []); groups.get(phase).push(task); });
  [...groups.entries()].sort((a, b) => phaseInfo(a[0]).order - phaseInfo(b[0]).order).forEach(([phase, tasks]) => {
    const section = el('section', 'phase-block'); const complete = tasks.filter((task) => ['completed', 'done'].includes(taskStatus(task).key)).length;
    const head = el('div', 'phase-head'); const title = el('div');
    add(title, el('span', 'phase-index', String(phaseInfo(phase).order).padStart(2, '0')), el('h2', '', phaseInfo(phase).name));
    head.append(title, el('span', 'phase-count', `${complete} / ${tasks.length} 完成`));
    const list = el('div', 'task-list'); tasks.forEach((task) => list.append(taskRow(task)));
    section.append(head, list); dom.planContent.append(section);
  });
}

function referenceBlock(task) {
  const refs = []; ['policy_refs', 'section_refs', 'citations'].forEach((key) => { if (Array.isArray(task[key])) task[key].forEach((ref) => refs.push(ref)); });
  const wrap = el('section', 'dialog-section'); wrap.append(el('h3', '', '制度引用'));
  if (!refs.length) { wrap.append(el('p', 'muted-note', '该任务未返回制度引用。')); return wrap; }
  const chips = el('div', 'reference-list'); refs.forEach((ref) => chips.append(ref && typeof ref === 'object' ? citationCard(ref) : el('span', 'reference-chip', label(ref))));
  wrap.append(chips); return wrap;
}

function quizQuestionText(question) { return label(question && (question.question || question.title || question.text), '题目未返回'); }
function quizOptionText(option) { return option && typeof option === 'object' ? label(option.text || option.label || option.option || option.value) : label(option); }
function quizBlock(task) {
  const questions = task.quiz && Array.isArray(task.quiz.questions) ? task.quiz.questions : []; if (!questions.length) return null;
  const form = el('form', 'quiz-form'); form.id = 'task-quiz-form';
  form.append(el('h3', '', `测验 · ${label(task.quiz.pass_score, '—')} 分及格 · ${label(task.quiz.max_attempts, '—')} 次机会`));
  questions.forEach((question, qIndex) => {
    const fs = el('fieldset', 'quiz-question'); fs.append(el('legend', '', `${qIndex + 1}. ${quizQuestionText(question)}`));
    const questionId = question && question.question_id !== undefined && question.question_id !== null ? String(question.question_id) : '';
    const groupName = `quiz-${taskId(task)}-${qIndex}-${questionId || 'q'}`;
    (Array.isArray(question.options) ? question.options : []).forEach((option, optionIndex) => {
      const wrap = el('label', 'quiz-option'); const radio = input('radio', null, { name: groupName, value: String(optionIndex) }); radio.required = true;
      add(wrap, radio, el('span', '', `${String.fromCharCode(65 + optionIndex)}. ${quizOptionText(option)}`)); fs.append(wrap);
    });
    form.append(fs);
  });
  return form;
}

function renderTaskDialog(task) {
  if (!task) return; clear(dom.taskDialogMeta); clear(dom.taskDialogBody); clear(dom.taskDialogActions);
  dom.taskDialogTitle.textContent = label(task.title, '任务详情'); const info = taskStatus(task); const rejected = info.key === 'rejected';
  dom.taskDialogMeta.append(statusChip(info.key), el('span', '', `${TYPE_LABELS[task.type] || label(task.type, '任务')} · ${phaseInfo(taskPhase(task)).name}`));
  if (task.due_day !== undefined) dom.taskDialogMeta.append(el('span', '', `D+${task.due_day}`));
  if (task.requires_hr_confirmation) dom.taskDialogMeta.append(el('span', 'demo-mini', 'HR 演示环节'));
  const description = el('section', 'dialog-section'); description.append(el('p', 'dialog-description', label(task.description, '暂无任务说明。')));
  const facts = el('div', 'dialog-facts');
  if (task.expected_output) { const item = el('div'); add(item, el('span', '', '预期产出'), el('strong', '', task.expected_output)); facts.append(item); }
  const deps = taskDependencies(task); if (deps.length) { const item = el('div'); add(item, el('span', '', '前置依赖'), el('strong', '', deps.join('、'))); facts.append(item); }
  if (facts.childElementCount) description.append(facts);
  dom.taskDialogBody.append(description);
  if (rejected) dom.taskDialogBody.append(rejectionFeedbackBlock(task));
  if (task.type === 'sign') dom.taskDialogBody.append(signEvidenceBlock(task));
  dom.taskDialogBody.append(referenceBlock(task));
  if (task.requires_hr_confirmation && !['pending_hr_confirmation', 'pending_hr'].includes(info.key)) dom.taskDialogBody.append(el('p', 'demo-note', '该签收为演示流程：提交后进入 HR 待确认，不在本地产生真实电子签章。'));
  const quiz = quizBlock(task); if (quiz) dom.taskDialogBody.append(quiz);
  const error = el('div', 'form-error'); error.setAttribute('role', 'alert'); error.hidden = true;
  if (['pending_hr_confirmation', 'pending_hr'].includes(info.key)) {
    const panel = el('div', 'hr-panel'); const head = el('div', 'hr-panel-head'); add(head, el('strong', '', 'HR 待确认'), el('span', 'demo-badge', '演示操作'));
    const reason = el('textarea'); reason.rows = 2; reason.placeholder = '驳回必填，至少 2 个字符'; reason.maxLength = 500;
    add(panel, head, el('p', 'muted-note', '此处的确认或驳回只更新本地演示任务，不代表真实 HR 审批。'), field('驳回原因（驳回必填，至少 2 个字符）', reason, '仅驳回时需要填写；确认通过时可留空。')); dom.taskDialogBody.append(panel);
    reason.addEventListener('input', () => { if (reason.value.trim().length >= 2) error.hidden = true; });
    dom.taskDialogActions.append(error, button('驳回', 'button danger-outline', () => {
      if (state.taskPending) return;
      const value = reason.value.trim();
      if (value.length < 2) { error.hidden = false; error.textContent = '驳回原因必填，去掉首尾空白后至少 2 个字符。'; reason.focus(); return; }
      performTaskAction(task, 'reject', { reason: value });
    }), button('确认通过', 'button primary', () => performTaskAction(task, 'approve', {})));
  } else if (['completed', 'done'].includes(info.key)) dom.taskDialogActions.append(el('span', 'completed-note', '该任务已完成。'));
  else if (['blocked', 'locked'].includes(info.key)) dom.taskDialogActions.append(el('span', 'muted-note', `任务当前不可操作${deps.length ? `，请先完成：${deps.join('、')}` : ''}。`));
  else if (task.type === 'quiz') {
    if (rejected) dom.taskDialogBody.append(el('p', 'demo-note', '上次提交被驳回，请重新作答后再提交。'));
    dom.taskDialogActions.append(error, button(rejected ? '重新提交答案' : '提交答案', 'button primary', () => {
      if (state.taskPending) return; const answers = []; const form = $('#task-quiz-form'); const questions = task.quiz && Array.isArray(task.quiz.questions) ? task.quiz.questions : []; const fieldsets = form ? [...form.querySelectorAll('.quiz-question')] : [];
      for (const [index] of questions.entries()) {
        const checked = fieldsets[index] && fieldsets[index].querySelector('input:checked');
        if (!checked) { error.hidden = false; error.textContent = `请先回答第 ${index + 1} 题。`; return; }
        answers.push({ question_id: questions[index].question_id, answer_index: Number(checked.value) });
      }
      if (!answers.length) { error.hidden = false; error.textContent = '测验题目为空，未提交。'; return; }
      performTaskAction(task, 'complete', { answers });
    }));
  } else if (task.type === 'sign') {
    if (rejected) dom.taskDialogBody.append(el('p', 'demo-note', '上次提交被驳回，请重新核对内容、填写演示姓名并提交。'));
    const copy = DEMO_CONFIRM.sign;
    dom.taskDialogBody.append(el('p', 'demo-note', `演示签收：合法提交只生成合成签收证据${task.requires_hr_confirmation ? '并进入待 HR 确认' : '并完成该演示任务'}；不进行真实身份核验、电子签章或 OA 办理，姓名也不会从员工档案自动填入。`));
    const signedName = input('text', '', { id: 'task-sign-name', name: 'signed_name', maxlength: '80', autocomplete: 'off', placeholder: '请输入合成演示姓名', 'aria-describedby': 'task-sign-name-hint', 'aria-required': 'true' });
    const nameField = field('演示姓名（仅填合成姓名）', signedName, '默认留空；仅保存在本地演示任务状态中，不代表真实签名。');
    nameField.classList.add('sign-name-field');
    const hint = $('small', nameField); if (hint) hint.id = 'task-sign-name-hint';
    const check = input('checkbox', null, { id: 'task-demo-confirm' });
    const checkLabel = el('label', 'confirm-check'); add(checkLabel, check, el('span', '', copy.check), el('span', 'demo-badge', '演示确认'));
    dom.taskDialogBody.append(nameField, checkLabel, el('p', 'demo-note', task.requires_hr_confirmation ? '勾选与姓名仅用于本地演示流程；提交后状态为“待 HR 确认”，HR 操作同样是演示，不代表真实审批。' : '勾选与姓名仅用于本地演示流程；提交后完成该演示任务，但仍不代表真实签署或审批。'));
    const submit = button(taskSubmitText(task, rejected), 'button primary', () => {
      if (state.taskPending) return;
      const value = signedName.value.trim();
      if (!check.checked) { error.hidden = false; error.textContent = '请先勾选演示确认后再提交。'; check.focus(); return; }
      if (!value) { error.hidden = false; error.textContent = '请输入合成演示姓名，空白不能提交。'; signedName.focus(); return; }
      if (Array.from(value).length > 80) { error.hidden = false; error.textContent = '演示姓名不能超过 80 个字符。'; signedName.focus(); return; }
      performTaskAction(task, 'complete', { confirmed: true, signed_name: value });
    });
    submit.disabled = true;
    const syncSubmit = () => { submit.disabled = state.taskPending || !check.checked; };
    check.addEventListener('change', () => { syncSubmit(); if (check.checked) error.hidden = true; });
    signedName.addEventListener('input', () => { if (signedName.value.trim()) error.hidden = true; });
    dom.taskDialogActions.append(error, submit);
  } else if (needsDemoConfirmation(task)) {
    if (rejected) dom.taskDialogBody.append(el('p', 'demo-note', '上次提交被驳回，请核对内容后重新勾选并提交。'));
    const copy = DEMO_CONFIRM[task.type];
    const check = input('checkbox', null, { id: 'task-demo-confirm' });
    const checkLabel = el('label', 'confirm-check'); add(checkLabel, check, el('span', '', copy.check), el('span', 'demo-badge', '演示确认'));
    dom.taskDialogBody.append(checkLabel, el('p', 'demo-note', '该勾选仅用于本地演示，不产生真实电子签章或 OA 办理结果。'));
    const submit = button(taskSubmitText(task, rejected), 'button primary', () => {
      if (state.taskPending) return;
      if (!check.checked) { error.hidden = false; error.textContent = '请先勾选演示确认后再提交。'; check.focus(); return; }
      const extra = task.type === 'training' ? { attended: true } : { confirmed: true };
      performTaskAction(task, 'complete', extra);
    });
    submit.disabled = true;
    check.addEventListener('change', () => { submit.disabled = !check.checked || state.taskPending; if (check.checked) error.hidden = true; });
    dom.taskDialogActions.append(error, submit);
  } else {
    if (rejected) dom.taskDialogBody.append(el('p', 'demo-note', '上次提交被驳回，请修正后重新提交。'));
    dom.taskDialogActions.append(error, button(taskSubmitText(task, rejected), 'button primary', () => performTaskAction(task, 'complete', {})));
  }
}

function openTask(id) { const task = taskById(id); if (!task) { toast('任务数据已变化，请刷新计划。', 'error'); return; } state.dialogTaskId = id; renderTaskDialog(task); if (!dom.taskDialog.open) dom.taskDialog.showModal(); }
function setDialogError(message) { const error = $('.dialog-actions .form-error', dom.taskDialog); if (error) { error.hidden = false; error.textContent = message; } }
function finishCopy(task, action) {
  if (action === 'approve') return '已确认该演示签收。'; if (action === 'reject') return '已驳回该演示签收。';
  if (taskStatus(task).key === 'rejected') return '接口返回已驳回，请核对后重新提交。';
  if (task.type === 'read') return '已记录阅读状态。'; if (task.type === 'training') return '培训完成状态已提交。';
  if (task.type === 'quiz') return '测验答案已提交，结果以接口返回为准。'; if (task.type === 'sign') return task.requires_hr_confirmation ? '签收已提交，等待 HR 确认。' : '签收已提交。';
  if (task.type === 'confirm') return '确认结果已提交。'; return '任务已提交。';
}

async function performTaskAction(task, action, extra) {
  if (state.taskPending || !state.employee) return;
  const gen = state.generation; const empId = employeeId(state.employee); state.taskPending = true;
  $$('button', dom.taskDialogActions).forEach((btn) => { btn.disabled = true; });
  const primary = $$('button', dom.taskDialogActions).find((btn) => btn.classList.contains('primary')); if (primary) primary.textContent = '提交中…';
  try {
    const data = validateTasks(await api(`/api/tasks/${encodeURIComponent(taskId(task))}`, { method: 'POST', body: JSON.stringify({ employee_id: empId, action, ...extra }) }));
    if (gen !== state.generation || employeeId(state.employee) !== empId) return;
    state.tasks = data.tasks; state.progress = data.progress || null; const updated = taskById(taskId(task)); state.taskPending = false;
    renderPlan(); if (updated && dom.taskDialog.open) { renderTaskDialog(updated); $('#task-dialog-close').focus(); } toast(finishCopy(updated || task, action), updated && taskStatus(updated).key === 'rejected' ? 'error' : 'success');
  } catch (error) {
    if (gen !== state.generation || employeeId(state.employee) !== empId) return;
    state.taskPending = false; $$('button', dom.taskDialogActions).forEach((btn) => { btn.disabled = false; });
    const submit = $$('button', dom.taskDialogActions).find((btn) => btn.classList.contains('primary')); const rejected = taskStatus(task).key === 'rejected';
    if (submit) { submit.textContent = action === 'approve' || action === 'reject' ? '确认通过' : task.type === 'quiz' ? (rejected ? '重新提交答案' : '提交答案') : taskSubmitText(task, rejected); const check = $('#task-demo-confirm', dom.taskDialog); if (check) submit.disabled = !check.checked; }
    if (dom.taskDialog.open) setDialogError(errorText(error)); else toast(errorText(error), 'error');
  }
}

function renderAbout() {
  const summary = (state.boot && state.boot.policy_summary) || {}; const stats = $('#about-stats'); clear(stats);
  [['制度文档', summary.documents, '份'], ['唯一条文', summary.sections, '条'], ['原始问答评测', summary.qa, '题']].forEach(([name, value, unit]) => {
    const item = el('div', 'about-stat'); add(item, el('span', '', name), el('strong', '', label(value, '—')), el('small', '', unit)); stats.append(item);
  });
  setText('#about-data-copy', `本地制度库统计为 ${label(summary.documents, '—')} 份制度、${label(summary.sections, '—')} 条可回查条文、${label(summary.qa, '—')} 道原始问答题。数据规模来自服务端返回；不做泛化题库或虚构指标。`);
}

const TASK_EVENT_ACTIONS = { submit: '提交', resubmit: '驳回后重新提交', approve: 'HR 演示批准', reject: 'HR 演示驳回', quiz_attempt: '测验尝试' };
function isTaskEvent(log) { return Boolean(log && log.type === 'task' && log.task_id); }
function taskEventAction(value) { return TASK_EVENT_ACTIONS[value] || label(value, '动作未返回'); }
function logTime(log) { return log && (log.at || log.created_at || log.time); }
function actorRoleLabel(value) { return ({ employee_demo: '员工（演示）', hr_demo: 'HR（演示）' })[value] || label(value, '角色未返回'); }
function eventResultLabel(value) { if (value === 'success') return '成功'; if (value === 'failed') return '失败'; return label(value, '结果未返回'); }
function eventStatusLabel(value) { return value ? statusInfo(value).label : '状态未返回'; }
function buildTaskEventDetail(log) {
  const wrap = el('div', 'task-event-detail'); const facts = el('div', 'dialog-facts');
  const fact = (name, value) => { const item = el('div'); add(item, el('span', '', name), el('strong', '', value)); facts.append(item); };
  fact('动作', taskEventAction(log.action));
  fact('任务', label(log.task_id, '任务未返回'));
  fact('前后状态', `${eventStatusLabel(log.from_status)} → ${eventStatusLabel(log.to_status)}`);
  fact('结果', eventResultLabel(log.result));
  fact('时间', formatDate(logTime(log)));
  fact('演示角色', `${actorRoleLabel(log.actor_role)} · ${label(log.actor_id, '演示标识未返回')}`);
  fact('演示员工', label(log.employee_id, '员工未返回'));
  if (log.trace_id) fact('追踪 ID', log.trace_id);
  if (log.event_id) fact('事件 ID', log.event_id);
  if (log.reason) fact('原因（已脱敏）', log.reason);
  wrap.append(facts, el('p', 'demo-note', '任务审计来自本地演示状态变更；actor_role / actor_id 只是演示标签，不是真实登录身份、授权或 RBAC。签收不产生真实电子签章。'), jsonDetails('任务事件字段', log));
  return wrap;
}

function renderLogs() {
  clear(dom.logsLayout);
  if (state.logsLoading) { dom.logsLayout.append(skeleton(6)); return; }
  if (state.logsError) { dom.logsLayout.append(errorBlock(state.logsError, () => loadLogs(true), '日志加载失败')); return; }
  const logs = Array.isArray(state.logs) ? state.logs : [];
  if (!logs.length) { dom.logsLayout.append(emptyBlock('暂无执行日志', '接口返回为空。完成一次问答或任务操作后，可在此回看执行链路与任务审计。')); return; }
  const list = el('div', 'logs-list panel'); const head = el('div', 'logs-list-head'); head.append(el('span', 'panel-kicker', 'RECENT RUNS'), el('span', 'muted-note', `${logs.length} 条`)); list.append(head);
  const rows = el('div', 'log-rows');
  logs.forEach((log) => {
    const taskEvent = isTaskEvent(log);
    const row = button('', 'log-row', () => { state.selectedLog = log; renderLogs(); }); if (log === state.selectedLog) row.classList.add('is-active');
    const title = taskEvent ? `任务 ${label(log.task_id)} · ${taskEventAction(log.action)}` : label(log.question, '未返回问题');
    const meta = taskEvent
      ? `${formatDate(logTime(log))} · ${log.employee_id || '员工未返回'} · ${actorRoleLabel(log.actor_role)} ${label(log.actor_id, '')}`.trim()
      : `${formatDate(log.created_at)} · ${log.employee_id || '员工未返回'} · ${label(log.mode, '模式未返回')}`;
    const sub = taskEvent
      ? `任务审计 · ${eventResultLabel(log.result)} · ${eventStatusLabel(log.from_status)} → ${eventStatusLabel(log.to_status)} · ${log.event_id || '无事件 ID'}`
      : `${log.execution_id || log.id || '无执行 ID'} · ${Array.isArray(log.steps) ? log.steps.length : 0} 步`;
    add(row, el('strong', '', title), el('span', 'log-meta', meta), el('span', 'log-sub', sub));
    rows.append(row);
  });
  list.append(rows);
  const detail = el('div', 'log-detail panel'); const log = state.selectedLog || logs[0]; state.selectedLog = log; const taskEvent = isTaskEvent(log); const detailHead = el('div', 'log-detail-head');
  add(detailHead, el('div'), el('span', 'status-pill tone-success', taskEvent ? '只读任务审计' : '只读回看')); detailHead.firstChild.append(el('p', 'panel-kicker', taskEvent ? 'TASK AUDIT EVENT' : 'EXECUTION REPLAY'), el('h2', '', taskEvent ? '任务审计详情' : '执行详情')); detail.append(detailHead);
  if (taskEvent) {
    detail.append(buildTaskEventDetail(log));
  } else {
    const question = el('section', 'dialog-section'); add(question, el('h3', '', '用户问题'), el('p', 'dialog-description', label(log.question, '未返回问题'))); detail.append(question);
    const answer = el('section', 'dialog-section'); add(answer, el('h3', '', '员工答复'), el('div', 'answer-copy', label(log.answer, '该记录未返回答复正文。'))); detail.append(answer, buildCitations(log.citations), buildTrace(log));
  }
  dom.logsLayout.append(list, detail);
}

async function loadLogs(force = false) {
  if (state.logsLoading) return;
  if (!force && Array.isArray(state.logs)) { renderLogs(); return; }
  const seq = ++state.logsSeq; state.logsLoading = true; state.logsError = null; renderLogs();
  try {
    const data = await api('/api/logs'); if (seq !== state.logsSeq) return;
    if (!data || !Array.isArray(data.logs)) throw new ApiError('日志接口未返回 logs 数组。', 200, 'INVALID_LOGS');
    state.logs = data.logs; if (!state.selectedLog || !data.logs.includes(state.selectedLog)) state.selectedLog = data.logs[0] || null; state.logsLoading = false; renderLogs();
  } catch (error) { if (seq !== state.logsSeq) return; state.logsLoading = false; state.logsError = error; renderLogs(); }
}

function capabilityNote() {
  const app = (state.boot && state.boot.app) || {}; const offline = app.mode === 'offline-rule' || !String(app.mode || '').includes('online');
  return offline ? '当前离线规则模式（未配置模型）：编辑 Prompt 会保存到本地配置，但不会调用模型；在 .env 配置 LLM_API_KEY 并重启后进入混合模式，仅问题结构化与沟通话术两个 Skill 调用模型，失败自动回退。' : '当前为混合模式（hybrid-online）：Prompt 保存后在下一次模型调用中生效；模型只用于问题结构化与沟通话术，制度事实、任务状态与风险审核仍在本地，失败自动回退。';
}
function switchTab(tab) {
  if (!['skills', 'tools'].includes(tab)) return; state.capTab = tab;
  const skillsTab = $('#tab-skills'), toolsTab = $('#tab-tools'), selected = tab === 'skills';
  skillsTab.setAttribute('aria-selected', String(selected)); skillsTab.tabIndex = selected ? 0 : -1;
  toolsTab.setAttribute('aria-selected', String(!selected)); toolsTab.tabIndex = selected ? -1 : 0;
  dom.capPanel.setAttribute('aria-labelledby', selected ? 'tab-skills' : 'tab-tools'); renderCapabilities();
  if ((selected ? state.skills : state.tools) === null && !state.capLoading) loadCapabilities();
}
function renderCapabilities() {
  setText('#capability-note', capabilityNote()); clear(dom.capPanel);
  if (state.capLoading && state.skills === null && state.tools === null) { dom.capPanel.append(skeleton(6)); return; }
  const currentError = state.capErrors[state.capTab]; if (currentError) { dom.capPanel.append(errorBlock(currentError, () => loadCapabilities(true), `${state.capTab === 'skills' ? 'Skills' : 'Tools'} 加载失败`)); return; }
  if (state.capTab === 'skills') {
    if (!Array.isArray(state.skills)) { dom.capPanel.append(skeleton(4)); return; } if (!state.skills.length) { dom.capPanel.append(emptyBlock('暂无 Skill', '接口返回的 skills 为空。')); return; }
    const list = el('div', 'capability-list'); state.skills.forEach((skill, index) => list.append(skillCard(skill, index))); dom.capPanel.append(list);
  } else {
    if (!Array.isArray(state.tools)) { dom.capPanel.append(skeleton(4)); return; } if (!state.tools.length) { dom.capPanel.append(emptyBlock('暂无 Tool', '接口返回的 tools 为空。')); return; }
    const list = el('div', 'capability-list'); state.tools.forEach((tool, index) => list.append(toolCard(tool, index))); dom.capPanel.append(list);
  }
}

function skillCard(skill, index) {
  const id = String(skill.skill_id || skill.id || ''); const card = el('article', 'cap-card skill-card'); const head = el('div', 'cap-card-head'); const title = el('div');
  add(title, el('h2', '', label(skill.name, id || '未命名 Skill')), el('p', 'cap-desc', label(skill.description, '暂无描述')));
  head.append(title, el('span', `status-pill tone-${skill.enabled ? 'success' : 'muted'}`, skill.enabled ? '已启用' : '已禁用'));
  const form = el('form', 'cap-form'); form.id = `skill-form-${index}`;
  const name = input('text', skill.name || '', { required: '', maxlength: '120' });
  const description = el('textarea'); description.rows = 2; description.maxLength = 1000; description.value = skill.description || '';
  const prompt = el('textarea'); prompt.rows = 5; prompt.maxLength = 12000; prompt.value = skill.prompt || '';
  const model = skill.model || {}; const modelName = input('text', model.name || '', { maxlength: '120', placeholder: '留空表示未指定模型' });
  const temperature = input('number', model.temperature ?? 0, { min: '0', max: '2', step: '0.1' }); const maxTokens = input('number', model.max_tokens ?? 500, { min: '1', max: '200000', step: '1' });
  const enabled = input('checkbox', null); enabled.checked = Boolean(skill.enabled); const enabledLabel = el('label', 'check-field'); add(enabledLabel, enabled, el('span', '', '启用此 Skill'));
  const grid = el('div', 'form-grid');
  add(grid, field('名称', name), field('模型名称', modelName), field('Temperature', temperature, '0.0–2.0'), field('Max tokens', maxTokens, '正整数'), field('描述', description), field('Prompt', prompt, '只保存配置；离线规则模式不会执行 LLM 生成'));
  const error = el('div', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert'); const save = button('保存更改', 'button primary', null, 'submit');
  if (!id) { save.disabled = true; error.hidden = false; error.textContent = '接口未返回技能 ID，无法保存。'; }
  const foot = el('div', 'form-foot'); foot.append(enabledLabel, el('span', 'form-hint', `ID：${id || '未返回'}`), save); form.append(grid, error, foot);
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); if (state.skillSaving) return; error.hidden = true;
    if (!id) { error.hidden = false; error.textContent = '接口未返回技能 ID，无法保存。'; return; }
    const temp = Number(temperature.value), tokens = Number(maxTokens.value);
    if (!name.value.trim() || !prompt.value.trim()) { error.hidden = false; error.textContent = '名称与 Prompt 不能为空。'; return; }
    if (!Number.isFinite(temp) || temp < 0 || temp > 2) { error.hidden = false; error.textContent = 'Temperature 必须是 0 到 2 之间的数字。'; return; }
    if (!Number.isInteger(tokens) || tokens < 1) { error.hidden = false; error.textContent = 'Max tokens 必须是正整数。'; return; }
    const payload = { name: name.value.trim(), description: description.value.trim(), prompt: prompt.value, model: { name: modelName.value.trim(), temperature: temp, max_tokens: tokens }, enabled: enabled.checked };
    state.skillSaving = id; save.disabled = true; save.textContent = '保存中…';
    try {
      const response = await api(`/api/skills/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      const saved = response && (response.skill || response.data) && typeof (response.skill || response.data) === 'object' ? (response.skill || response.data) : {};
      state.skills = state.skills.map((item, itemIndex) => itemIndex === index ? { ...item, ...payload, ...saved } : item);
      toast('Skill 配置已保存。', 'success'); if (state.capTab === 'skills') renderCapabilities();
    } catch (err) { error.hidden = false; error.textContent = errorText(err); save.disabled = false; save.textContent = '保存更改'; } finally { state.skillSaving = null; }
  });
  const test = el('section', 'test-block'); const testHead = el('div', 'test-head'); testHead.append(el('h3', '', '单 Skill 测试'), el('span', 'muted-note', '使用当前演示员工上下文'));
  const question = input('text', '', { placeholder: '输入一个用于真实测试的问题', maxlength: '2000' }); const testError = el('div', 'form-error'); testError.hidden = true; testError.setAttribute('role', 'alert'); const result = el('div', 'test-result');
  const testForm = el('form', 'test-form'); const testButton = button('运行测试', 'button ghost', null, 'submit'); testForm.append(field('测试问题', question), testButton); if (!id) { testButton.disabled = true; question.disabled = true; }
  testForm.addEventListener('submit', async (event) => {
    event.preventDefault(); if (state.skillTesting) return; testError.hidden = true;
    if (!id) { testError.hidden = false; testError.textContent = '接口未返回技能 ID，无法测试。'; return; }
    if (!question.value.trim()) { testError.hidden = false; testError.textContent = '请输入测试问题。'; return; }
    if (!state.employee) { testError.hidden = false; testError.textContent = '请先选择演示员工。'; return; }
    state.skillTesting = id; testButton.disabled = true; testButton.textContent = '测试中…'; clear(result);
    const testGeneration = state.generation; const testEmployee = employeeId(state.employee);
    try {
      const response = await api(`/api/skills/${encodeURIComponent(id)}/test`, { method: 'POST', body: JSON.stringify({ employee_id: testEmployee, question: question.value.trim() }) });
      if (testGeneration !== state.generation || employeeId(state.employee) !== testEmployee) { testError.hidden = false; testError.textContent = '员工已切换，本次测试结果未展示，请重新运行。'; return; }
      const inputNode = el('div', 'test-io'); const inputLabel = el('h4', '', '输入'); const inputPre = el('pre', 'json-block'); inputPre.textContent = response && response.input !== undefined ? pretty(response.input) : '接口未返回 input'; add(inputNode, inputLabel, inputPre);
      const outputNode = el('div', 'test-io'); const outputLabel = el('h4', '', '输出'); const outputPre = el('pre', 'json-block'); outputPre.textContent = response && response.output !== undefined ? pretty(response.output) : '接口未返回 output'; add(outputNode, outputLabel, outputPre);
      add(result, el('p', 'panel-kicker', 'LIVE RESULT'), inputNode, outputNode);
    } catch (err) { testError.hidden = false; testError.textContent = errorText(err); } finally { state.skillTesting = null; testButton.disabled = false; testButton.textContent = '运行测试'; }
  });
  add(test, testHead, testForm, testError, result); add(card, head, form, test); return card;
}

function toolCard(tool, index) {
  const id = String(tool.tool_id || tool.id || ''); const card = el('article', 'cap-card tool-card'); const head = el('div', 'cap-card-head'); const title = el('div');
  add(title, el('h2', '', label(tool.name, id || '未命名 Tool')), el('p', 'cap-desc', label(tool.description, '暂无描述')));
  const toggle = button(tool.enabled ? '禁用 Tool' : '启用 Tool', `button ${tool.enabled ? 'danger-outline' : 'primary'} small`, null); if (!id) toggle.disabled = true;
  head.append(title, el('span', `status-pill tone-${tool.enabled ? 'success' : 'muted'}`, tool.enabled ? '已启用' : '已禁用'));
  const facts = el('div', 'tool-facts'); if (tool.handler) facts.append(el('code', '', tool.handler)); facts.append(el('span', 'muted-note', `ID：${id || '未返回'}`));
  const error = el('div', 'form-error'); error.hidden = true; error.setAttribute('role', 'alert');
  toggle.addEventListener('click', async () => {
    if (state.toolPending || !id) return; state.toolPending = id; toggle.disabled = true; toggle.textContent = '保存中…';
    try {
      const response = await api(`/api/tools/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled: !tool.enabled }) });
      const saved = response && response.tool && typeof response.tool === 'object' ? response.tool : {};
      state.tools = state.tools.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: !item.enabled, ...saved } : item);
      toast('Tool 状态已保存。', 'success'); if (state.capTab === 'tools') renderCapabilities();
    } catch (err) { error.hidden = false; error.textContent = errorText(err); toggle.disabled = false; toggle.textContent = tool.enabled ? '禁用 Tool' : '启用 Tool'; } finally { state.toolPending = null; }
  });
  const actions = el('div', 'cap-card-actions'); actions.append(toggle); add(card, head, facts, error, actions); return card;
}

async function loadCapabilities(force = false) {
  if (state.capLoading) return;
  if (!force && Array.isArray(state.skills) && Array.isArray(state.tools)) { renderCapabilities(); return; }
  const seq = ++state.capSeq; state.capLoading = true; state.capErrors = { skills: null, tools: null }; renderCapabilities();
  const [skillsResult, toolsResult] = await Promise.allSettled([api('/api/skills'), api('/api/tools')]);
  if (seq !== state.capSeq) return; state.capLoading = false;
  if (skillsResult.status === 'fulfilled') { if (!skillsResult.value || !Array.isArray(skillsResult.value.skills)) state.capErrors.skills = new ApiError('skills 接口未返回数组。', 200, 'INVALID_SKILLS'); else state.skills = skillsResult.value.skills; } else state.capErrors.skills = skillsResult.reason;
  if (toolsResult.status === 'fulfilled') { if (!toolsResult.value || !Array.isArray(toolsResult.value.tools)) state.capErrors.tools = new ApiError('tools 接口未返回数组。', 200, 'INVALID_TOOLS'); else state.tools = toolsResult.value.tools; } else state.capErrors.tools = toolsResult.reason;
  renderCapabilities();
}

function routeFromHash() { const route = window.location.hash.replace(/^#/, ''); return ROUTES[route] ? route : 'workbench'; }
function closeNav() { dom.sidebar.classList.remove('is-open'); dom.navScrim.classList.remove('is-open'); dom.navToggle.setAttribute('aria-expanded', 'false'); dom.navToggle.setAttribute('aria-label', '打开导航'); document.body.classList.remove('nav-open'); syncNavInert(); }
function navigate(route) { if (!state.boot || !ROUTES[route]) return; closeNav(); if (window.location.hash !== `#${route}`) window.location.hash = route; else applyRoute(route); }
function applyRoute(route) {
  state.route = route; const [title, eyebrow] = ROUTES[route]; setText('#page-title', title); setText('#page-eyebrow', eyebrow); document.title = `${title} · Onboard Studio`;
  ['workbench', 'plan', 'capabilities', 'logs', 'about'].forEach((key) => { const view = $(`#view-${key}`); if (view) view.hidden = key !== route; });
  $$('.nav-item').forEach((item) => { const active = item.dataset.route === route; item.classList.toggle('is-active', active); if (active) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current'); });
  if (route === 'plan' && !state.tasks && !state.taskLoading) loadTasks(); if (route === 'capabilities') loadCapabilities(); if (route === 'logs') loadLogs(true); if (route === 'about') renderAbout();
  closeNav(); window.scrollTo({ top: 0, behavior: 'auto' }); dom.main.focus({ preventScroll: true });
}

function bindEvents() {
  dom.select.addEventListener('change', async () => {
    const emp = state.employees.find((item) => employeeId(item) === dom.select.value); if (!emp || employeeId(emp) === employeeId(state.employee)) return;
    state.employee = emp; state.generation += 1; state.queryPending = false; state.taskPending = false; state.trace = null; state.traceEmployee = null; state.tasks = null; state.progress = null; state.taskError = null; state.taskSeq += 1; state.dialogTaskId = null;
    if (dom.taskDialog.open) dom.taskDialog.close(); $$('.test-result', dom.capPanel).forEach(clear); dom.chatInput.value = ''; setEmployeeContext(); renderChat(); renderExecution(); renderPlan(); toast(`已切换至 ${emp.name || employeeId(emp)}，会话按员工隔离。`); await loadTasks();
  });
  dom.chatForm.addEventListener('submit', (event) => { event.preventDefault(); sendQuestion(dom.chatInput.value); });
  dom.chatInput.addEventListener('input', updateComposer);
  dom.chatInput.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); dom.chatForm.requestSubmit(); } });
  $$('.nav-item').forEach((item) => item.addEventListener('click', () => navigate(item.dataset.route)));
  dom.navToggle.addEventListener('click', () => {
    const open = !dom.sidebar.classList.contains('is-open'); dom.sidebar.classList.toggle('is-open', open); dom.navScrim.classList.toggle('is-open', open); document.body.classList.toggle('nav-open', open);
    dom.navToggle.setAttribute('aria-expanded', String(open)); dom.navToggle.setAttribute('aria-label', open ? '关闭导航' : '打开导航'); syncNavInert(); if (open) $('.nav-item', dom.sidebar).focus();
  });
  mobileNavQuery.addEventListener('change', () => { if (!mobileNavQuery.matches) closeNav(); else syncNavInert(); });
  dom.navScrim.addEventListener('click', closeNav);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && dom.sidebar.classList.contains('is-open')) { closeNav(); dom.navToggle.focus(); } });
  $('#plan-refresh').addEventListener('click', () => loadTasks()); $('#logs-refresh').addEventListener('click', () => loadLogs(true)); $('#cap-refresh').addEventListener('click', () => loadCapabilities(true));
  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    tab.addEventListener('keydown', (event) => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); const next = tab.dataset.tab === 'skills' ? 'tools' : 'skills'; switchTab(next); $(`#tab-${next}`).focus(); });
  });
  $('#task-dialog-close').addEventListener('click', () => dom.taskDialog.close()); dom.taskDialog.addEventListener('close', () => { state.dialogTaskId = null; });
  window.addEventListener('hashchange', () => { if (state.boot) applyRoute(routeFromHash()); });
}

bindEvents();
syncNavInert();
bootApp();

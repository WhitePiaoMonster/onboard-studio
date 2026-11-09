# Onboard Studio 前端契约（本地演示）

## 范围与文件

本工作区仅实现前端，不包含后端、数据库或真实公司配置。

- `public/index.html`：应用外壳、导航、Workbench / Plan / Capability / Logs / About 视图与任务对话框。
- `public/app.js`：原生 ESM SPA，无外部依赖、无 CDN，所有动态文本用 `textContent` 写入。
- `public/styles.css`：本地视觉系统与响应式布局。
- 本文件：前后端联调约定与已知边界。

## 启动与失败

页面启动只请求 `GET /api/bootstrap`。成功后用返回的 `employees` 动态生成员工选择器，不使用固定 `E001`；实际 ID（例如 `E-001`）原样保存和回传。`skills`、`tools`、`policy_summary` 只展示接口返回值。

首次加载失败时显示 **“本地服务尚未就绪”** 与重试按钮。前端不会读取 `config/` 或 `data/` 兜底，也不会把静态 JSON 伪装成接口成功。

## 接口使用

| 方法 | 路径 | 前端用途 |
|---|---|---|
| GET | `/api/bootstrap` | 应用元信息、员工、制度摘要 |
| GET | `/api/tasks?employee_id=…` | 当前员工任务与 `progress` |
| POST | `/api/tasks/:task_id` | complete / approve / reject |
| GET | `/api/skills` | Skill 列表 |
| PATCH | `/api/skills/:id` | 名称、描述、Prompt、model、enabled |
| POST | `/api/skills/:id/test` | 单 Skill 真实测试 |
| GET | `/api/tools` | Tool 列表 |
| PATCH | `/api/tools/:id` | `{ enabled }` |
| POST | `/api/query` | 问答、计划、步骤、引用、风险 |
| GET | `/api/logs` | 执行日志回看 |

ID 兼容约定：Skill 支持 `skill_id` / `id`，Tool 支持 `tool_id` / `id`；任务支持 `task_id` / `id`。PATCH 成功响应可为更新后的对象、`{ skill }` 或 `{ tool }`；接口只要返回 2xx，前端以提交字段与返回对象的合并结果更新视图。

错误统一按 `{ error: { code, message, details? } }` 读取；`details` 只在错误卡片中以可折叠 JSON 展示。所有请求失败都保留当前输入，并显示内联错误，不伪造成功。

### 任务

任务以 `phase` 分组，展示 `title`、`description`、`type`、状态、依赖、`due_day`，并优先使用接口返回的 `status` / `blocked` / `blocked_by` / `progress`。前端不推算总体完成率；接口缺失 `progress` 时明确提示。

任务详情：

- `read` / `sign` / `confirm` / `training` 显示明确的“演示确认”复选框；用户勾选前提交按钮禁用，前端不后台假定完成。
- `read` / `sign` / `confirm` 的 `complete` 请求携带 `confirmed: true`；`training` 携带 `attended: true`。
- `quiz` 渲染 `quiz.questions[].options`，题目文本优先读取 `question`，并兼容 `title` / `text`；要求全部作答后提交：`answers: [{ question_id, answer_index }]`。
- 状态 `pending_hr_confirmation` 显示“演示操作”标记，提供 `approve` / `reject`；`reject` 可附 `reason`。
- 状态 `available` 显示为可操作；`rejected` 显示“已驳回 · 需重提”，并提供重新提交入口。
- 任务 POST 统一带 `employee_id`，返回同 `/api/tasks` 响应；成功后会刷新计划，不使用前端假状态。
- 提交中禁用按钮；失败保留测验选项 / 驳回原因并显示错误。员工切换时关闭对话框，旧响应按 generation 丢弃。

### 查询与执行追踪

`POST /api/query` 请求体为 `{ employee_id, question, session_id? }`。前端只接受真实 `answer`、`citations`、`plan`、`steps`、`risk`、`mode`、`coverage`：

- 回答文本按纯文本渲染，并显示引用卡（制度名、条号、来源、生效日期、可选摘录）。
- `coverage` 若为对象，聊天与执行追踪只展示简明百分比 / `covered` 状态，不在正文打印大段 JSON；完整对象放在可折叠的“覆盖度详情”中。
- 右侧执行追踪展示 Planner 计划与执行步骤，Skill / Tool 的 `input`、`output` 使用可折叠 JSON；状态与 `duration_ms` 直接来自接口。
- 未返回计划、步骤或风险时显示“未返回”，不生成占位步骤。
- `risk.passed === false` 或错误 envelope 会明确显示风险 / 失败，不显示成功态。
- 无外部网络请求，无假模型调用。

### 会话、员工切换与并发

- 最近对话按 `employee_id` 保存在内存 Map 中，`session_id` 也按员工隔离；切换员工立即清空输入、待处理提示和当前执行追踪，恢复该员工自己的历史。
- 所有查询和任务请求捕获 `generation` 与员工 ID；切换后旧响应不写入新员工视图。
- 查询按钮、任务提交、Skill 保存 / 测试、Tool 启停均有并发保护。
- 每次查询成功后才更新该员工 `session_id`。

### 能力配置

Skill 编辑表单覆盖 `name`、`description`、`prompt`、`model.name`、`model.temperature`、`model.max_tokens`、`enabled`。保存成功即时更新列表；失败保留全部输入。单 Skill 测试把真实接口的 `input` 与 `output` 分块展示，缺失字段显示“接口未返回”。

默认离线规则模式会明确说明：Prompt 只保存到本地配置，接入在线适配器后才参与生成；规则模式不调用、不伪装 LLM。Tool 只通过 PATCH 切换 enabled，失败恢复原开关文案并显示错误。

### 日志

`GET /api/logs` 返回的每条记录按“列表 + 详情回看”展示，包括问题、创建时间、员工、模式、回答、引用、计划和步骤。进入日志视图会刷新列表；不缓存为假日志。

## 可访问性与安全

- 页面包含 skip link、语义化标题、原生 button/select/label、可见焦点、`aria-live` 状态区与 `aria-current` 导航。
- 对话框使用原生 `<dialog>`，支持 Escape；移动导航支持 Escape 关闭与 inert 隐藏。
- 全部动态内容（回答、JSON、引用、员工名、错误、模拟字段）均通过 `textContent` 或 DOM 属性写入，不拼接未信任 HTML。
- 使用合成数据标识；不显示真实公司、联系人电话或邮箱，不承诺真实签章、开通或通知。
- 前端零依赖、零 CDN，仅访问同源 `/api/*`。

## 已知边界

- 前端不计算测验分数，结果必须由任务接口返回。
- 任务引用若只有 `DOC-*` 字符串，只能显示编号；完整引用卡需要接口提供制度名、生效日期等字段。
- 在线适配器是否启用由服务端 `app.mode` 与真实调用结果决定，前端不探测模型或环境变量。

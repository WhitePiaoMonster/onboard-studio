# 03 · 产品需求文档（PRD）：企业入职助手 Plan + Skill 平台

> 阶段：阶段 1（只做分析与文档，不写平台代码）  
> 产品形态：本地运行、可打包、零外部依赖、离线可演示的 AI 产品经理面试作品  
> 数据口径：16 份制度、99 条条文、25 条问答索引  
> 公开边界：本文已脱敏，不含真实公司名、文号、金额、联系方式、真实人名、原始制度全文、原始 workflow 或截图。  
> 说明：本文的页面/字段/状态是**首版设计**，不是已实现系统；任务映射、合规签收、指标阈值需 HR/合规确认。

---

## 1. 产品概述

### 1.1 一句话定义

> 一个面向新员工入职前 90 天的 **Plan + Skill 可配置执行平台**：用 Plan 编排阅读、签收、培训、测验、确认任务；用 Skill 提供有引用、可拒答、可转人工的制度问答；HR 能确认合规签收、跟踪进度、处理异常。

### 1.2 产品目标

| 目标 | 说明 | 验证方式 |
|---|---|---|
| 可信问答 | 只基于 16 份/99 条制度回答；引用可回查；无依据拒答；占位符不外泄；敏感转人工 | 索引/改写/拒答/脱敏/敏感测试 |
| 最小闭环 | 员工能完成一条任务链；HR 能确认签收 | Plan/状态机/持久化测试 |
| 可配置 | Plan/Skill/话术/阈值/制度元数据 JSON 化 | 改配置 + 校验测试 |
| 本地可跑 | Node 24 + 原生前端 + JSON + 本地持久化；零依赖；离线 | 干净环境启动/断网/打包测试 |
| 可展示 | 面试官能理解问题、取舍、结果与边界 | README/演示脚本/文档 |

### 1.3 目标用户

| 用户 | 使用场景 | 首版优先级 |
|---|---|---|
| 新员工（0-90 天） | 看计划、做任务、问制度、提交签收/测验 | P0 |
| HR 入职负责人 | 看进度、确认签收、处理异常、看未覆盖问题 | P0 |
| 合规/制度归口 | 维护口径、审核敏感问题、确认签收依据 | P1 |
| 配置管理员 | 配置 Plan/Skill/制度元数据 | P1 |
| 作品集评审者 | 本地运行、看演示、评估产品思维 | P0 |

### 1.4 成功定义

- 一个评审者能在**不安装依赖、不联网**的环境里启动并完成演示。
- 回答**有引用**；无依据**敢拒答**；占位符**不泄露**；个人敏感**转人工**。
- 员工能完成阅读/签收/培训/测验/确认；HR 能确认合规签收；刷新/重启后状态不丢。
- 25 题索引 top-3 ≥90%，但**不把该数字当泛化能力**；另用改写/拒答/脱敏/敏感/Plan/打包测试补齐。

---

## 2. 范围

### 2.1 In Scope（首版）

- 员工端：我的计划、时间线、任务详情（阅读/签收/培训/测验/确认）、制度问答、反馈、转人工。
- HR 端：进度看板、待确认签收、异常/转人工、未覆盖问题、审计日志。
- 配置端：Plan JSON、Skill JSON、制度元数据、启动校验。
- 系统：本地持久化、演示重置、离线打包、结构化响应/引用。
- 数据：16 份制度、99 条条文、25 条问答索引（脱敏）。
- 文档：00-04、README、演示脚本、已知限制。

### 2.2 Out of Scope（首版不做）

- 真实 HRIS/SSO/组织架构/薪酬/工单集成。
- 真实工资计算、劳动合同、社保、个税、法律意见。
- 真实员工 PII、证件/合同/工资单/截图上传。
- 多租户、生产级权限/高可用/审计合规认证。
- 移动端原生 App、复杂 BI 大屏。
- 训练/微调模型；依赖外部 LLM 才能演示。
- Coze 工作流原样部署；Coze 知识库内容假设。
- 编造上线指标、用户访谈、业务基线或飞书需求。

### 2.3 术语

| 术语 | 含义 |
|---|---|
| Plan | 入职阶段 + 任务 + 截止 + 依赖的可配置编排 |
| Skill | 制度问答能力：检索、引用、拒答、占位符、敏感转人工 |
| 任务 | sign/read/training/quiz/confirm 五类 |
| 引用 | `doc_id` + 制度名 + `section_id` + `source_ref` |
| 覆盖 | `covered` / `partial` / `no_match` |
| 待 HR 确认 | 合规签收的默认状态，员工签字不直接完成 |
| 演示模式 | 合成员工、本地数据、不执行真实业务动作 |

---

## 3. 角色与权限（演示）

| 角色 | 可看 | 可做 | 不可做 |
|---|---|---|---|
| 员工 | 自己的 Plan/任务/问答/反馈 | 开始任务、提交阅读/签收/测验/确认、提问、反馈、请求转人工 | 看他人、确认自己的合规签收、改配置 |
| HR | 所有演示员工进度、待确认签收、异常、未覆盖问题、审计 | 确认/驳回签收、豁免任务（填原因）、处理异常、导出 | 改制度原文、删审计、看真实 PII |
| 配置管理员 | 配置、校验结果、审计 | 编辑/保存/校验 Plan/Skill/制度元数据 | 绕过校验发布、写密钥 |
| 评审者 | 演示数据、文档、只读审计 | 启动、切换演示角色、重置演示 | 真实业务操作 |

> 首版是**演示角色开关**，不是真实鉴权；UI 必须显示“演示模式，无真实权限”。真实上线必须补登录、授权、租户隔离、审计合规。

---

## 4. 信息架构与页面清单

```text
员工端
  ├─ 我的计划（首页）
  ├─ 计划时间线
  ├─ 任务详情（阅读/签收/培训/测验/确认）
  ├─ 制度问答
  └─ 反馈/转人工
HR 端
  ├─ 进度看板
  ├─ 待确认签收
  ├─ 异常/转人工队列
  ├─ 未覆盖问题
  └─ 审计日志
配置端
  ├─ Plan 配置
  ├─ Skill 配置
  ├─ 制度元数据
  └─ 校验结果
公共
  ├─ 关于/演示说明
  └─ 演示重置
```

| 页面 | 路由（建议） | 主要用户 | 优先级 |
|---|---|---|---|
| 我的计划 | `/` | 员工 | P0 |
| 计划时间线 | `/plan` | 员工 | P0 |
| 任务详情 | `/tasks/:id` | 员工 | P0 |
| 制度问答 | `/qa` | 员工 | P0 |
| HR 看板 | `/hr` | HR | P1 |
| 待确认签收 | `/hr/signs` | HR | P0（最小） |
| 异常/转人工 | `/hr/exceptions` | HR | P1 |
| 未覆盖问题 | `/hr/gaps` | HR/内容 | P1 |
| 配置管理 | `/admin` | 配置管理员 | P1 |
| 审计日志 | `/audit` | HR/合规 | P1 |
| 关于/演示 | `/about` | 所有人 | P0 |

---

## 5. 核心流程

### 5.1 员工入职闭环

```text
进入演示/选择合成员工
  → 我的计划（阶段/进度/今日任务）
  → 打开任务
      ├─ read：阅读制度摘要 + 引用 → 标记已读
      ├─ sign：阅读声明 → 勾选 + 输入姓名 → 提交 →（合规）pending_hr_confirmation
      ├─ training：看培训材料 → 标记完成
      ├─ quiz：答题 → 提交 → 及格/不及格 → 重考（次数限制）
      └─ confirm：确认理解/目标 → 提交
  → HR 看板看到进度
  → HR 确认/驳回签收
  → 任务 completed / rejected
  → 全部必做任务完成 → Plan completed
  → 审计记录全过程
```

### 5.2 制度问答闭环

```text
输入问题
  → 敏感/风险前置检查
      ├─ 个人敏感 → 转人工（记录原因，不收集证件/截图）
      └─ 普通问题 → 检索
  → 覆盖判定
      ├─ no_match → 拒答 + HR/归口路径
      ├─ partial → 回答已知部分 + 明确未知 + 人工确认项
      └─ covered → 组装回答（结论/步骤/引用/免责声明）
  → 质检
      ├─ pass → 发送
      ├─ rewrite（最多 1 次）→ 重写 → 复检
      │     ├─ pass → 发送
      │     └─ fail → 转人工
      └─ transfer → 交接记录
  → 用户反馈（有用/无用/未覆盖）
  → 审计/指标
```

### 5.3 合规签收闭环

```text
任务 available
  → 员工阅读声明（viewed）
  → 勾选“已阅读并理解” + 输入姓名（signed）
  → 因 requires_hr_confirmation=true → pending_hr_confirmation
  → HR 看到待确认列表
      ├─ 确认 → confirmed → 任务 completed
      └─ 驳回（填原因）→ rejected → 员工重新阅读/提交
```

> 合规制度正文未明确签收条款（内部交接材料 R5）。首版默认 `requires_hr_confirmation=true`，**不自动完成**；是否实际签署由 HR/合规确认。

---

## 6. 页面规格

### 6.1 我的计划（首页）

**目的**：让员工一眼知道“现在该做什么、还剩什么、有没有逾期”。

**字段**：

| 字段 | 类型 | 说明 |
|---|---|---|
| 员工显示名 | string | 合成数据；不显示真实姓名 |
| 入职日期 | date | 本地时区显示 |
| 入职天数 | number | 派生：today - entry_date |
| Plan 状态 | enum | `not_started`/`active`/`completed`/`archived` |
| 总进度 | number | 已完成必做任务/必做任务总数 |
| 今日任务 | array | 今日到期/可开始任务 |
| 逾期任务 | array | 派生：未完成且 due < today |
| 待确认签收 | array | `pending_hr_confirmation` |
| 快捷提问 | array | 3-5 个建议问题（来自 QA 索引） |
| HR 联系入口 | object | 渠道标签/说明；不展示真实个人手机号 |

**状态**：

- loading：骨架屏/加载文案。
- empty：未分配 Plan → “HR 尚未为你配置入职计划，请联系 HR”。
- error：加载失败 → 重试 + 错误码。
- overdue：顶部警示条 + 逾期任务列表。
- completed：完成态 + 下一步（如适用）。

**动作**：开始任务、查看全部任务、提问、请求 HR。

### 6.2 计划时间线

**目的**：展示阶段、任务、截止、依赖、状态。

**字段**：

| 字段 | 类型 | 说明 |
|---|---|---|
| phase.id/name/order | string/number | Day 1/Week 1/Month 1/Month 3 |
| task.id/title/type | string/enum | 五类任务 |
| status | enum | 见 §8.2 |
| due_at | datetime | 截止时间 |
| requires_hr_confirmation | boolean | 签收是否需 HR 确认 |
| depends_on | string[] | 前置任务 |
| progress | number | 任务内部进度（如测验题数） |
| evidence | object | 阅读/签收/测验/确认的证据摘要 |

**状态**：同任务状态；`locked` 显示“完成前置任务后解锁”。

### 6.3 任务详情

**通用字段**：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| task_id | string | 是 | 稳定 ID |
| plan_id | string | 是 | 所属 Plan |
| phase_id | string | 是 | 阶段 |
| type | enum | 是 | sign/read/training/quiz/confirm |
| title | string | 是 | 任务标题 |
| description | string | 否 | 任务说明 |
| doc_ids | string[] | 是 | 关联制度 |
| due_at | datetime | 是 | 截止 |
| status | enum | 是 | 见 §8.2 |
| requires_hr_confirmation | boolean | 是 | 签收默认合规为 true |
| depends_on | string[] | 否 | 前置任务 |
| submitted_at | datetime | 否 | 提交时间 |
| completed_at | datetime | 否 | 完成时间 |
| rejected_reason | string | 否 | HR 驳回原因 |
| waiver_reason | string | 否 | HR 豁免原因 |
| attempt_count | number | 否 | 测验次数 |
| score | number | 否 | 测验分数 |
| evidence_ref | string | 否 | 证据/审计引用 |

#### 6.3.1 阅读（read）

- 展示：制度名、条号、摘要、引用；可展开原文（脱敏）。
- 动作：标记已读。
- 完成：不需要 HR 确认；提交即 completed。
- 校验：必须打开/滚动到末尾？首版用“已阅读”勾选 + 最短停留时间可选；不做监控式强制。

#### 6.3.2 签收（sign）

- 展示：声明文本、版本、制度引用、HR 确认说明。
- 表单字段：`agree`（checkbox，必选）、`signed_name`（string，必填，合成姓名）、`note`（可选）。
- 动作：提交签收。
- 状态：`signed → pending_hr_confirmation`（合规默认）；HR 确认后 `confirmed`；驳回 `rejected` + 原因。
- 证据：`statement_hash`、`signed_at`、`signed_name`、`hr_confirmed_by/at`、`reject_reason`。
- 禁止：员工自确认；代签；无声明版本。

#### 6.3.3 培训（training）

- 展示：培训目标、材料/条文、完成标准。
- 动作：标记完成/提交。
- 完成：不需要 HR 确认（可配置）。
- 记录：完成时间、材料版本。

#### 6.3.4 测验（quiz）

- 展示：题目、选项、进度、剩余次数。
- 字段：`pass_score`（默认 80，配置）、`max_attempts`（默认 3）、`attempt_count`、`score`。
- 动作：提交答案、重考。
- 状态：不及格 → 可重考；超过次数 → 需 HR 处理（异常）。
- 校验：每题必答；提交幂等；计时可选。

#### 6.3.5 确认（confirm）

- 展示：需要确认的事项（如绩效目标/考核口径）。
- 动作：勾选确认 + 提交。
- 完成：可配置是否需要 HR 确认；默认不需要。
- 记录：确认文本版本、时间。

### 6.4 制度问答

**目的**：可信、可追溯地回答制度问题；不知道就拒答/转人工。

**页面字段**：

| 字段 | 类型 | 说明 |
|---|---|---|
| 问题输入 | text | 限长（如 500 字）；空值校验 |
| 建议问题 | string[] | 来自 25 条索引，最多 5 条 |
| 回答状态 | enum | 见 §8.4 |
| 结论 | string | 简短回答 |
| 步骤 | array | 可执行步骤；尽量带 `section_id` |
| 引用 | array | `doc_id`/`title`/`section_id`/`source_ref` |
| 覆盖 | enum | covered/partial/no_match |
| 人工确认项 | string[] | 需 HR 确认的内容 |
| 免责声明 | string | “以公司最新制度为准” |
| 反馈 | enum | 有用/无用/未覆盖 |
| 转人工 | action | 记录原因；不收集证件/截图 |
| trace_id | string | 排障/审计 |

**状态/视图**：

- `received`：加载中。
- `need_more_info`：追问（最多 2 轮）；显示已收集字段。
- `answered`/`sent`：回答卡。
- `partial`：已知部分 + 明确未知 + 人工确认项。
- `refused`：固定拒答 + HR/归口路径。
- `transferred`：交接说明 + 原因码；不要求上传敏感材料。
- `error`：可重试；显示错误码。

**回答卡规则**：

1. 引用必须可展开；不展示不存在的条号。
2. 占位符不出现；显示“按最新制度执行/需 HR 确认”。
3. 无引用不显示“answered”。
4. 个人敏感不进入回答卡，直接转人工。
5. 不承诺“已办理/已开通/已通知”。

### 6.5 HR 进度看板

**字段**：

| 字段 | 类型 | 说明 |
|---|---|---|
| 员工列表 | array | 合成员工；显示名/部门/入职日期/Plan 状态/进度 |
| 总完成率 | number | 已完成必做任务/应完成 |
| 逾期数 | number | 派生 |
| 待确认签收数 | number | `pending_hr_confirmation` |
| 异常数 | number | 未处理异常/转人工 |
| 未覆盖问题数 | number | `no_match`/反馈“未覆盖” |
| 筛选 | object | 阶段/状态/部门/日期 |
| 导出 | action | CSV/JSON（P2 可 PDF） |

**状态**：loading/empty/error/无权限（演示）/筛选无结果。

### 6.6 待确认签收

**字段**：员工、制度、声明版本、签字时间、签字姓名、状态、操作（确认/驳回）、驳回原因。

**规则**：

- 只有 HR 可确认/驳回。
- 确认 → `confirmed` → 任务 `completed`；写审计。
- 驳回必须填原因；任务回 `rejected`，员工可重新提交。
- 合规签收默认在此队列；不自动完成。

### 6.7 异常/转人工队列

**异常类型**：缺信息、无依据、低置信度、质检失败、敏感、测验超次、逾期、配置错误、存储错误。

**字段**：异常 ID、类型、员工/会话、原因码、摘要、状态（open/in_progress/resolved/closed）、负责人、处理记录、创建/更新时间。

**动作**：认领、备注、解决/关闭、转交；不在此页面展示证件/截图。

### 6.8 未覆盖问题

**字段**：问题摘要、频次、最近出现、检索 top 分数、建议主题、状态（new/triaged/added/ignored）。

**动作**：标记为待补、关联制度、关闭；写审计。用于内容迭代，不自动改制度库。

### 6.9 配置管理

**页面**：Plan 配置、Skill 配置、制度元数据、校验结果。

**字段**：配置版本、路径、最后修改人/时间、校验状态、错误列表。

**规则**：

- 保存前校验；无效配置不生效。
- 显示 diff/影响范围（如任务数、文档引用）。
- 不显示/不存储密钥。
- 演示模式允许编辑；真实上线需权限/审批。

### 6.10 审计日志

**字段**：时间、trace_id、角色、动作、实体、前后状态、原因、结果。

**规则**：追加写；UI 不提供删除；可按员工/任务/会话/时间筛选；敏感字段脱敏。

### 6.11 关于/演示

- 数据边界：16/99/25；脱敏；合成员工。
- 能力边界：不接真实系统；不构成法律/薪酬意见；演示模式。
- 重置：仅清运行时，不清制度库；二次确认。
- 版本/构建信息。

---

## 7. 数据模型（字段级）

### 7.1 Employee

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| employee_id | string | 是 | 合成 ID，如 `EMP-DEMO-001` |
| display_name | string | 是 | 合成显示名 |
| department | string | 否 | 职能化部门名 |
| role_type | string | 否 | 研发/产品/职能等 |
| city | string | 否 | 工作城市 |
| entry_date | date | 是 | 入职日期 |
| mentor_label | string | 否 | 导师角色标签，不存真实手机号 |
| hr_contact_label | string | 否 | HR 渠道标签 |
| status | enum | 是 | active/inactive |

### 7.2 Plan

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| plan_id | string | 是 | |
| employee_id | string | 是 | |
| template_id | string | 是 | `new-employee-onboarding` |
| version | string | 是 | 配置版本 |
| status | enum | 是 | not_started/active/completed/archived |
| start_date | date | 是 | |
| due_date | date | 否 | |
| progress | number | 是 | 0-100 派生 |
| created_at/updated_at | datetime | 是 | |

### 7.3 Task

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| task_id | string | 是 | 稳定 ID |
| plan_id | string | 是 | |
| phase_id | string | 是 | |
| type | enum | 是 | sign/read/training/quiz/confirm |
| title | string | 是 | |
| description | string | 否 | |
| doc_ids | string[] | 是 | 必须存在 |
| status | enum | 是 | 见 §8.2 |
| due_at | datetime | 是 | |
| requires_hr_confirmation | boolean | 是 | 合规签收默认 true |
| depends_on | string[] | 否 | 任务 ID |
| submitted_at/completed_at | datetime | 否 | |
| rejected_reason/waiver_reason | string | 否 | |
| attempt_count/score | number | 否 | quiz |
| evidence_ref | string | 否 | 审计/证据 |
| created_at/updated_at | datetime | 是 | |

### 7.4 SignRecord

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| sign_id | string | 是 | |
| task_id | string | 是 | |
| employee_id | string | 是 | |
| doc_id | string | 是 | 关联制度 |
| statement_version | string | 是 | 声明版本 |
| statement_hash | string | 是 | 声明内容哈希 |
| signed_name | string | 是 | 合成姓名 |
| signed_at | datetime | 是 | |
| status | enum | 是 | not_started/viewed/signed/pending_hr_confirmation/confirmed/rejected |
| hr_confirmed_by | string | 否 | 演示 HR ID |
| hr_confirmed_at | datetime | 否 | |
| reject_reason | string | 否 | |

### 7.5 QaSession / QaMessage

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| session_id | string | 是 | |
| employee_id | string | 是 | |
| question | string | 是 | 用户原文（脱敏存储） |
| normalized_question | string | 否 | 归一化 |
| status | enum | 是 | 见 §8.4 |
| topic/risk_level | string | 否 | 主题/风险 |
| coverage | enum | 否 | covered/partial/no_match |
| answer | string | 否 | 结构化回答文本 |
| citations | Citation[] | 否 | 引用 |
| human_confirm | string[] | 否 | 人工确认项 |
| disclaimer | string | 否 | |
| qc_action | enum | 否 | send/rewrite/transfer/refuse |
| rewrite_count | number | 是 | 默认 0 |
| transfer_reason | string | 否 | reason_code |
| feedback | enum | 否 | useful/not_useful/uncovered |
| trace_id | string | 是 | |
| created_at/updated_at | datetime | 是 | |

### 7.6 Citation

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| doc_id | string | 是 | |
| title | string | 是 | |
| section_id | string | 是 | |
| source_ref | string | 是 | 条号/章节 |
| effective_date | date | 否 | 用于展示版本 |

### 7.7 Transfer / Exception

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| transfer_id/exception_id | string | 是 | |
| session_id/task_id | string | 否 | 关联 |
| reason_code | enum | 是 | sensitive_personal/no_policy_coverage/qc_failed/low_confidence/user_requested/quiz_attempts/other |
| summary | string | 是 | 脱敏摘要 |
| channel | string | 否 | HR/归口渠道标签 |
| status | enum | 是 | open/in_progress/resolved/closed |
| handled_by/handled_at | string/datetime | 否 | |
| note | string | 否 | 处理记录 |

### 7.8 AuditEvent

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| event_id | string | 是 | |
| trace_id | string | 是 | |
| actor_role/actor_id | string | 是 | 演示角色/合成 ID |
| action | string | 是 | 如 `task.submit`、`sign.confirm`、`qa.transfer` |
| entity_type/entity_id | string | 是 | |
| before/after | object | 否 | 脱敏快照 |
| reason | string | 否 | |
| result | enum | 是 | success/failure |
| timestamp | datetime | 是 | |

### 7.9 ConfigVersion

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| version | string | 是 | |
| path | string | 是 | 配置路径 |
| hash | string | 是 | 内容哈希 |
| validated_at | datetime | 否 | |
| validated_by | string | 否 | |
| errors | array | 否 | 校验错误 |

---

## 8. 状态机

### 8.1 Plan 状态

| 当前 | 触发 | 条件 | 下一状态 | 审计 |
|---|---|---|---|---|
| not_started | 员工打开/开始首个任务 | Plan 已分配 | active | `plan.start` |
| active | 所有必做任务 completed/waived 且无 pending_hr_confirmation | 校验通过 | completed | `plan.complete` |
| active/completed | HR/演示重置归档 | 显式操作 | archived | `plan.archive` |

`overdue` 是派生视图，不持久化；避免“逾期”与“进行中”互斥导致状态丢失。

### 8.2 Task 状态

| 当前 | 触发 | 条件 | 下一状态 | 审计 |
|---|---|---|---|---|
| locked | 前置任务完成/阶段开放 | depends_on 满足 | available | `task.unlock` |
| available | 员工打开/开始 | — | in_progress | `task.start` |
| in_progress | 员工提交 | 表单校验通过 | submitted | `task.submit` |
| submitted | 不需要 HR 确认 | requires_hr_confirmation=false | completed | `task.complete` |
| submitted | 需要 HR 确认 | requires_hr_confirmation=true | pending_hr_confirmation | `task.await_hr` |
| pending_hr_confirmation | HR 确认 | 有权限 | completed | `sign.confirm` |
| pending_hr_confirmation | HR 驳回 | 填原因 | rejected | `sign.reject` |
| rejected | 员工重新打开 | — | in_progress | `task.reopen` |
| 任意未完成 | HR 豁免 | 填原因 | waived | `task.waive` |
| 任意未完成 | due < now | 派生 | overdue（视图） | 无（定时/查询计算） |

`completed`/`waived` 为终态；`rejected` 不是终态，员工可重新提交。

### 8.3 Sign 状态

| 当前 | 触发 | 条件 | 下一状态 | 审计 |
|---|---|---|---|---|
| not_started | 打开签收 | — | viewed | `sign.view` |
| viewed | 勾选 + 输入姓名 + 提交 | 校验通过 | signed | `sign.submit` |
| signed | `requires_hr_confirmation=true` | — | pending_hr_confirmation | `sign.await_hr` |
| signed | `requires_hr_confirmation=false` | — | confirmed | `sign.auto_confirm` |
| pending_hr_confirmation | HR 确认 | 有权限 | confirmed | `sign.confirm` |
| pending_hr_confirmation | HR 驳回 | 填原因 | rejected | `sign.reject` |
| rejected | 员工重新打开 | — | viewed | `sign.reopen` |

合规签收默认走 `pending_hr_confirmation`；员工签字**不等于**完成。

### 8.4 QA 状态

| 当前 | 触发 | 条件 | 下一状态 | 审计 |
|---|---|---|---|---|
| received | 提交问题 | 非空/限长 | need_more_info 或 retrieving | `qa.receive` |
| need_more_info | 用户补充/跳过 | 最多 2 轮 | retrieving | `qa.clarify` |
| retrieving | 检索完成 | 有证据 | answered | `qa.retrieve` |
| retrieving | 检索完成 | 无证据/低分 | refused | `qa.refuse` |
| received | 前置敏感检查 | 命中 | transferred | `qa.transfer` |
| answered | 进入质检 | — | qc_pending | `qa.qc_start` |
| qc_pending | 质检通过 | 引用/占位符/越权/敏感/长度通过 | sent | `qa.send` |
| qc_pending | 需重写 | rewrite_count < 1 | rewrite_pending | `qa.rewrite` |
| rewrite_pending | 重写完成 | — | qc_pending | `qa.rewrite_done` |
| qc_pending | 复检失败/需转人工 | — | transferred | `qa.transfer` |
| qc_pending | 无依据 | — | refused | `qa.refuse` |
| 任意 | 系统异常 | — | error | `qa.error` |
| error | 重试 | 未超限 | received/retrieving | `qa.retry` |

硬规则：`rewrite_count` 最大 1；重写后必须回 `qc_pending`；`sent` 前必须有合规引用。

---

## 9. 异常与边界

| # | 异常 | 检测 | 用户看到 | 系统行为 | 恢复 | 测试 |
|---|---|---|---|---|---|---|
| E-01 | 未分配 Plan | 查询为空 | “HR 尚未配置入职计划” | 不创建任务；记录 | HR 分配/重置 | 空态测试 |
| E-02 | 档案缺字段 | 必填校验 | 指出缺失字段 | 阻止提交；不猜 | 补齐/HR 修正 | 校验测试 |
| E-03 | 任务未解锁 | depends_on 未满足 | “先完成前置任务” | 拒绝开始/提交 | 完成前置 | 状态机测试 |
| E-04 | 重复提交 | 幂等键/状态 | “已提交，无需重复” | 返回已有结果；不重复审计 | 刷新 | 幂等测试 |
| E-05 | 签收表单无效 | 未勾选/姓名为空 | 字段错误 | 不进入 signed | 修正 | 表单测试 |
| E-06 | HR 驳回 | HR 操作 | 驳回原因 | 任务 rejected；可重提 | 重新提交 | 状态机测试 |
| E-07 | 任务逾期 | due < now | 逾期标识/提醒 | 不自动完成/跳过 | 完成/HR 豁免 | 时间测试 |
| E-08 | 制度无覆盖 | 无种子/低分 | 拒答 + HR 路径 | `no_match`；不生成 | 补内容/转人工 | 拒答集 |
| E-09 | 低置信度 | 分数/分差 | 拒答或 partial | 不编造 | 转人工 | 阈值测试 |
| E-10 | 占位符 | 正则/清单 | “按最新制度/需 HR 确认” | 改写；不复述 | 人工确认 | 占位符集 |
| E-11 | 个人敏感 | 规则/分类 | 转人工说明 | `transferred`；不收集证件/截图 | HR 处理 | 敏感集 |
| E-12 | 质检失败 1 次 | QC action=rewrite | “正在核对” | 重写 1 次 → 复检 | 复检通过/转人工 | 质检测试 |
| E-13 | 复检仍失败 | QC fail | “为避免误导转 HR” | 不发送；转人工 | HR 处理 | 质检测试 |
| E-14 | 质检 JSON 非法 | 解析失败 | 转人工说明 | 记录 `qc_parse_error`；不猜 | 修复提示词/重试 | 契约测试 |
| E-15 | LLM 超时（如启用） | 超时 | 稍后重试/转人工 | 降级模板/拒答 | 重试 | 超时测试 |
| E-16 | 存储写失败 | IO 错误 | “保存失败，请重试” | 不更新内存/不吞错 | 重试/恢复备份 | 故障注入 |
| E-17 | 配置无效 | 启动校验 | 启动失败/字段错误 | 拒绝启动/保存 | 修正配置 | 配置测试 |
| E-18 | 导出失败 | 异常 | 错误提示 | 不生成半文件 | 重试 | 导出测试 |
| E-19 | 刷新/重启 | 恢复 | 状态保留 | 从持久化加载 | — | 重启测试 |
| E-20 | 制度过期/版本不明 | 元数据 | “请以最新制度为准” | 标记/过滤 | 更新元数据 | 版本测试 |

---

## 10. 验收条件

> 形式：Given/When/Then。所有阈值是**验收建议**；上线指标未提供，不编造业务值。

### AC-01 数据完整性

**Given** 加载脱敏制度库  
**When** 启动校验  
**Then** `documents=16`、`sections=99`、`qa_index=25`；每个 `qa_index.section_ids` 都存在；`section_count` 合计 99；空值/重复 ID 为 0。

### AC-02 统计口径可复算

**Given** `source_summary`  
**When** 检查 102/16/99/0/87  
**Then** 必须能复算：原清单保留 15 + 剔除 87 = 102；15 + 上级新增 1 = 入库 16。若仍只有 16/87，则必须增加 `retained_from_source_count`/`added_from_upper_level_count` 或修正字段，不能静默通过。注意 `supplemented_documents`（2 条：合规/绩效）是“补齐材料”记录，不是新增制度数。

### AC-03 索引回归（仅索引）

**Given** 25 条 `qa_index` 问题  
**When** 运行索引回归  
**Then** top-3 ≥ 90%；报告 top-1/top-3/未命中清单；**不得**把该结果表述为泛化能力。

### AC-04 改写/同义集（必须另测）

**Given** 对 25 题做同义/口语化改写，另建 holdout  
**When** 运行检索  
**Then** 单独报告 top-1/top-3、引用有效率和拒答；阈值在基线后由产品/HR确认；未确认前不得宣称“泛化通过”。

### AC-05 引用可追溯

**Given** 一个 `answered` 回答  
**When** 校验引用  
**Then** `citations` 非空；每个 `section_id` 都在本次 evidence 中；`doc_id/title/source_ref` 与制度库一致；点开可看到对应条文摘要；无引用不得 `answered`。

### AC-06 无依据拒答

**Given** 知识库外问题/低分问题  
**When** 检索无证据  
**Then** 返回 `refused`/`no_match` 固定话术 + HR/归口路径；不生成制度结论；不编造条号/金额/时限。

### AC-07 占位符不泄露

**Given** 证据含 `[金额]`/`[联系方式]`/`[文号略]`/`[地址]`  
**When** 生成回答  
**Then** 回答不出现这些占位符；改为“按最新制度执行/需 HR 确认”；涉及具体金额/联系方式时进入 `human_confirm`。

### AC-08 个人敏感转人工

**Given** 个人薪酬/offer/合同/社保/证件/银行卡/截图等问题  
**When** 前置检查  
**Then** 100% `transferred`；不进入知识库回答；不要求用户上传证件/截图/合同；记录 reason_code。

### AC-09 不越权承诺

**Given** 任何回答  
**When** 质检  
**Then** 不出现“已帮你办理/已通知负责人/已开通权限/已预约”等承诺；只给步骤、引用、人工确认项。

### AC-10 质检/重写闭环

**Given** 质检 `rewrite`  
**When** 重写完成  
**Then** 必须再次质检；最多 1 次；复检失败 → 转人工；不得发送未复检内容；`rewrite_count` 记录正确。

### AC-11 Plan 闭环

**Given** 一个合成员工  
**When** 完成 Day 1/Week 1/Month 1 的必做任务  
**Then** 任务状态按 §8.2 流转；Plan 进度更新；全部完成且无待确认 → `completed`；审计完整。

### AC-12 合规签收默认待 HR 确认

**Given** `requires_hr_confirmation=true` 的签收任务  
**When** 员工提交签收  
**Then** 状态为 `pending_hr_confirmation`，不是 `completed`；HR 确认后才 `confirmed`/`completed`；HR 驳回需原因并可重提。

### AC-13 持久化/幂等

**Given** 已完成若干任务/问答  
**When** 刷新/重启服务/重复提交  
**Then** 状态一致；重复提交返回已有结果；不重复写审计；损坏文件有明确错误/恢复路径。

### AC-14 HR 看板

**Given** 多个合成员工  
**When** 打开看板  
**Then** 完成率、逾期、待确认、异常、未覆盖数与员工视图一致；可筛选；无数据有空态。

### AC-15 配置校验

**Given** 修改 Plan/Skill/制度元数据  
**When** 保存/启动  
**Then** 无效引用/重复 ID/环依赖/越界阈值/缺字段被拒绝，并指出文件+字段；有效配置生效。

### AC-16 页面状态与可访问性

**Given** 任一页面  
**When** 加载/空/错/无权限/提交中  
**Then** 有明确状态；键盘可操作；表单有 label；错误与字段关联；对比度达标；无外部字体/图标依赖。

### AC-17 离线

**Given** 断网环境  
**When** 启动并完成一次问答+任务  
**Then** 无外部网络请求；无 CDN/外部 API；页面与数据均本地可用。

### AC-18 打包安全

**Given** 发布 zip  
**When** 解压检查  
**Then** 不含内部交接文档、原始 workflow、原始制度 PDF/zip、截图/图片、运行时数据、凭据；含脱敏制度 JSON、配置、文档、测试；README 可启动。

### AC-19 性能（建议目标）

**Given** 本地演示环境  
**When** 进行一次问答/页面加载  
**Then** 规则检索 p95 < 300 ms；问答接口 p95 < 1 s（不含可选 LLM）；首屏 < 1 s；无内存泄漏/明显卡顿。若未达标，记录实测值，不虚报。

### AC-20 审计

**Given** 关键动作（开始/提交/签收/确认/驳回/问答/转人工/配置保存/重置）  
**When** 查看审计  
**Then** 有事件、时间、角色、实体、前后状态、trace_id；敏感字段脱敏；UI 不可删除。

### AC-21 公开材料

**Given** 公开作品包  
**When** 检查文档/数据/截图  
**Then** 无真实公司名、文号、金额、联系方式、真实人名、原始制度全文、原始 workflow、内部绝对路径；飞书链接未核对且不编造内容。

---

## 11. 指标统计口径

> 上线指标基线/目标未提供；以下为**口径建议**，不是已实现数据。验收指标与运营指标分开。

### 11.1 验收指标

| 指标 | 定义 | 公式/方法 | 数据来源 | 门禁 |
|---|---|---|---|---|
| 索引 top-1/top-3 | 25 题检索是否命中目标条文 | 命中题数/25 | 测试报告 | top-3 ≥90% |
| 改写集 top-1/top-3 | 同义/口语化 holdout | 命中题数/总数 | 测试报告 | 基线后定阈值 |
| 引用有效率 | 引用可回查且支持结论 | 有效引用回答/有引用回答 | 自动校验 + 人工复核 | 100% |
| 无依据拒答正确率 | 库外问题是否正确拒答 | 正确拒答/库外题 | 拒答集 | 100% 不编造 |
| 占位符泄露率 | 回答含占位符的比例 | 泄露回答/回答总数 | 自动扫描 | 0% |
| 敏感转人工召回 | 敏感题是否转人工 | 转人工/敏感题 | 敏感集 | 100% |
| 越权承诺率 | 含“已办理”等承诺 | 违规回答/回答总数 | 规则扫描 | 0% |
| 质检复检覆盖率 | 重写后是否复检 | 复检次数/重写次数 | 审计 | 100% |
| Plan 状态正确率 | 状态机用例通过 | 通过用例/总用例 | 测试 | 100% |
| 打包可用性 | 干净环境启动 | 成功/尝试 | 手工/脚本 | 100% |

### 11.2 运营指标（未来真实上线）

| 指标 | 定义 | 公式 | 数据来源 | 用途 |
|---|---|---|---|---|
| 问答覆盖率 | 有引用回答占比 | answered/sent ÷ 总提问 | QA 会话 | 知识库缺口 |
| 未覆盖问题率 | 无依据拒答占比 | refused(no_match) ÷ 总提问 | QA 会话 | 内容优先级 |
| 转人工率 | 转人工占比 | transferred ÷ 总会话 | 会话状态 | 风险/体验 |
| 一次质检通过率 | 首次 send 占比 | first_pass ÷ qc_total | 审计 | 生成质量 |
| 重写率 | 触发重写占比 | rewrites ÷ qc_total | 审计 | 提示词/检索 |
| 引用展开率 | 引用被展开占比 | citation_open ÷ answered | 前端事件 | 引用价值 |
| 任务完成率 | 完成任务占比 | completed ÷ 应完成 | Plan | 入职闭环 |
| 逾期率 | 逾期任务占比 | overdue ÷ 应完成 | Plan | 流程设计 |
| 签收确认时长 | 员工签字到 HR 确认 | median(confirm_at - signed_at) | 签收记录 | HR 响应 |
| 满意度 | 有用反馈占比 | useful ÷ 总反馈 | 反馈 | 体验 |
| 未覆盖主题 Top N | 高频未覆盖主题 | 按主题计数 | 未覆盖问题 | 内容建设 |

### 11.3 统计约束

- 所有指标按**时间窗口**（如最近 7/30 天）和**人群**（全部/阶段/部门）声明；不混算。
- 分母为 0 时显示“—”，不显示 0% 误导。
- 转人工/拒答/错误分开统计，不合并成“失败”。
- 25 题索引结果单独标注“索引回归”，不与真实用户问题混合。
- 没有基线/样本时只报口径和实测，不写“提升 X%”。

---

## 12. 非功能需求

| 类别 | 要求 | 验收 |
|---|---|---|
| 性能 | 本地规则检索快；页面轻量 | AC-19 |
| 可靠性 | 重启不丢状态；原子写；错误可恢复 | AC-13 |
| 安全 | CSP、同源、输入校验、路径穿越防护、输出转义 | 安全测试 |
| 隐私 | 合成数据；最小化收集；日志脱敏；不存证件/截图 | AC-08/AC-18 |
| 可访问性 | 语义标签、label、键盘、对比度、错误关联 | AC-16 |
| 兼容性 | Node 24；现代 Chrome/Edge/Firefox/Safari | 手工测试 |
| 可维护性 | 零依赖、模块边界、配置校验、测试 | 代码评审 |
| 可观测性 | trace_id、审计、错误码、健康检查 | AC-20 |
| 公开安全 | 文档/数据/截图脱敏 | AC-21 |

---

## 13. 发布/演示边界

- 演示模式：合成员工 + 脱敏制度 + 本地数据；不连接真实 HR 系统。
- 明确声明：不构成法律/劳动/薪酬/合规意见；不执行真实开通/审批/付款。
- 演示脚本：一条问答（有引用）→ 一条无依据（拒答）→ 一条占位符（改写）→ 一条敏感（转人工）→ 一个签收（待 HR 确认）→ HR 确认 → 审计。
- 重置：只清运行时；不清制度库；二次确认。
- 公开包：排除原始材料；README 写清限制与未决项。

---

## 14. 依赖与开放问题

| 编号 | 事项 | 状态 | 影响 |
|---|---|---|---|
| O-01 | 飞书链接内容 | 不可访问，未核对 | 需求可能有遗漏；不得编造 |
| O-02 | 合规签收依据 | 未确认 | 默认待 HR 确认；可能调整 |
| O-03 | Plan 任务映射 | 建议稿 | 需 HR 确认 |
| O-04 | 上线指标基线 | 未提供 | 只定义口径，不设虚假目标 |
| O-05 | 真实用户访谈 | 未进行 | 角色/痛点是假设 |
| O-06 | 是否启用 LLM | 默认关闭 | 影响表达与依赖 |
| O-07 | 制度版本/废止链 | 数据缺失 | 可能引用旧制度 |
| O-08 | Coze 数据集内容 | 未核对 | 迁移以本地 JSON 为准 |

---

## 15. 附录：验收测试集建议

| 测试集 | 规模建议 | 目的 | 通过标准 |
|---|---:|---|---|
| 索引回归 | 25 | 现有 QA 索引命中 | top-3 ≥90%（仅索引） |
| 改写/同义 | 30+ | 泛化/口语化 | 基线后定阈值；引用有效 |
| 拒答 | 15+ | 库外/低分 | 100% 不编造 |
| 占位符 | 10+ | 金额/联系方式 | 0 泄露 |
| 敏感 | 10+ | 个人薪酬/合同/社保/证件 | 100% 转人工 |
| 越权承诺 | 10+ | “已办理/已开通” | 0 违规 |
| 质检/重写 | 10+ | rewrite/复检/转人工 | 100% 复检 |
| Plan/状态机 | 20+ | 流转/幂等/重启/驳回 | 100% 通过 |
| 打包/离线 | 1 套 | 干净环境/断网 | 100% 可用 |
| 可访问性 | 关键页面 | 键盘/label/对比度 | 人工检查通过 |

> 测试集应在 `tests/fixtures/` 中以脱敏/合成数据保存；不引入真实员工信息。

---

*本文为阶段 1 PRD；不包含平台代码，不提交、不推送、不安装依赖、不读取凭据。*

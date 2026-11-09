# 02 · 方案设计：从 Coze Chatflow 到本地 Plan + Skill 平台

> 阶段：阶段 1（只做分析与文档，不写平台代码）  
> 目标：把现有“有限追问的问答 Chatflow”迁移为可本地运行、可打包、零外部依赖、离线可演示的 **Plan + Skill 可配置执行平台**。  
> 技术基线：Node.js 24 内置 `http` + 原生 HTML/CSS/JS + JSON 配置 + 本地文件持久化。  
> 公开边界：本文不含真实公司信息、金额、联系方式、真实人名、原始制度全文、原始 workflow 或截图。

---

## 1. 设计目标与原则

### 1.1 目标

1. **可信优先**：回答必须基于本地制度库，引用可回查；无依据拒答；占位符不外泄；个人敏感转人工。
2. **闭环**：新员工能按阶段完成任务（阅读/签收/培训/测验/确认），HR 能确认合规签收、处理异常。
3. **可配置**：Plan、Skill、话术、阈值、制度元数据用 JSON 配置，代码只负责执行和校验。
4. **本地可跑**：Node 24 内置 HTTP，无 npm 依赖；原生前端无构建步骤；离线可用。
5. **可打包**：解压即用，包含脱敏数据、配置、文档、测试；不包含原始敏感材料。
6. **可验证**：每个关键能力都有可执行测试或明确的人工验收步骤。

### 1.2 设计原则

| 原则 | 含义 | 反例 |
|---|---|---|
| Local-first | 默认不联网、不调用外部 API | 依赖在线 LLM 才能回答 |
| Evidence-first | 先检索证据，再生成表达 | 让模型自由发挥再找引用 |
| Safe-by-default | 不确定就拒答/转人工 | 低分也硬答 |
| Config over code | 业务规则在 JSON，代码只做通用能力 | 把制度/任务写死在 JS |
| Small surface | 少依赖、少模块、少魔法 | 引入大框架和构建链 |
| Public-safe | 演示数据/日志/文档默认脱敏 | 把原始 PDF/截图打进包 |
| Testable | 每个门禁有命令/证据 | 只靠“看起来能用” |

---

## 2. 从 Coze 迁移：保留什么、重做什么

### 2.1 迁移判断

Coze Chatflow 是**编排工件**，不是可本地运行的代码；不能直接导出为 Node 服务。迁移不是“照搬节点”，而是把节点背后的行为契约拆出来，用本地模块实现，并修掉审计发现的问题。

| 现有能力（Coze 节点） | 迁移决策 | 本地实现 | 必须修掉的问题 |
|---|---|---|---|
| `135397` 意图识别 | **重做** | 主题/风险路由器 + 可选 LLM 分类 | 8 类硬路由、敏感/其他直接转人工、按数组顺序映射 |
| `120528` 参数提取 | **保留思想，重做** | 槽位提取（日期/城市/岗位/系统）+ 校验 | `risk_level` 死字段、重复意图、无 schema |
| `104876` 是否追问 | **重做** | 缺口检测 + 最多 2 轮追问 + 每轮复评 | 语义反转、只追问一次、无再评估 |
| `174327` 追问 | **重做** | 逐字段追问/可跳过/格式校验 | 一次问 4 项、空 options、无校验 |
| `121756` / `121757` 检索 | **合并重做** | 单一检索服务 + 原问题与补充信息合并 | 两个数据集、追问丢原问题、无空结果分支 |
| `130528` / `140528` 生成 | **重做** | 证据约束的回答组装器 | 无引用、无拒答、无占位符、用“内置知识” |
| `172370` / `172371` 质检 | **重做** | 规则质检优先 + 可选 LLM 质检 + schema | 变量在 systemPrompt、无 JSON 校验、检查项缺失 |
| `145027` / `145028` 选择器 | **重做** | 决策器：send/rewrite/transfer/refuse | 精确字符串、解析失败静默转人工 |
| `108546` / `108547` 重写 | **重做** | 受约束重写 + 强制复检 + 最多 1 次 | 无复检、允许内置知识、转人工话术被当回答 |
| `158615` / `197793` / `197794` 转人工 | **重做** | 受控交接：原因码、工单/记录、HR 渠道 | 收集姓名/日期/城市/截图、无工单/SLA |
| `197789`-`197792` 输出 | **重做** | 结构化响应包 | 只有字符串，无 citations/coverage/trace_id |
| `900001` 结束 | **重做** | 统一收口 + 审计/指标事件 | 无审计、无指标 |
| Plan / 签收 / 培训 / 考试 / 确认 | **新增** | Plan 引擎 + 任务状态机 | 现有 Chatflow 完全没有 |

### 2.2 迁移不做什么

- 不复制 Coze 的 `datasetList` ID，不从 Coze 知识库直接读数据；迁移后以本地脱敏 JSON 重建索引。
- 不假设 `isPersonalOnly`、`strategy`、`responseFormat` 的语义；本地用显式配置替代。
- 不把 Coze 的模型/提示词原样搬进代码；提示词属于配置/模板，且默认不调用外部模型。
- 不保留“意图节点决定一切”的前置硬路由；先做主题/风险识别，再让检索覆盖判定决定回答/拒答/转人工。

---

## 3. 总体架构

```text
┌──────────────────────────────────────────────────────────────┐
│ 浏览器（原生 HTML/CSS/ES Modules，无构建）                    │
│  员工端：我的计划 / 任务详情 / 制度问答 / 反馈                 │
│  HR 端：进度看板 / 待确认签收 / 异常 / 未覆盖问题              │
│  配置端：Plan / Skill / 制度元数据 / 校验                      │
└───────────────────────────────┬──────────────────────────────┘
                                │ 同源 HTTP / JSON
┌───────────────────────────────▼──────────────────────────────┐
│ Node 24 内置 http 服务                                        │
│  router / static / body parser / security headers / errors    │
├──────────────────────────────────────────────────────────────┤
│ 应用服务层                                                     │
│  QaService  PlanService  TaskService  SignService             │
│  HrService  AdminService  AuditService  DemoService            │
├──────────────────────────────────────────────────────────────┤
│ 领域层                                                         │
│  PolicyIndex  Retriever  AnswerComposer  GuardrailEngine      │
│  QcEngine  DecisionPolicy  PlanStateMachine  TaskStateMachine │
├──────────────────────────────────────────────────────────────┤
│ 基础设施层                                                     │
│  JsonStore（原子写/快照）  AuditLog（JSONL）  ConfigStore       │
│  Clock  IdGenerator  Redactor  FilePolicy                      │
└───────────────────────────────┬──────────────────────────────┘
                                │
        ┌───────────────────────┴───────────────────────┐
        ▼                                               ▼
  config/*.json                                  data/
  app / plan / skill / guardrails                policies/*.json（脱敏）
  policy metadata                                runtime/（本地状态，gitignore）
                                                 audit/（本地审计，gitignore）
```

### 3.1 建议目录（后续实现，不在阶段 1 创建）

```text
app/
  server.mjs                 # 启动、端口、优雅退出
  http/
    router.mjs               # 路由表 + 方法/路径匹配
    static.mjs               # 静态文件、路径穿越防护
    respond.mjs              # 统一响应包/错误码
  services/
    qa-service.mjs
    plan-service.mjs
    task-service.mjs
    sign-service.mjs
    hr-service.mjs
    admin-service.mjs
    audit-service.mjs
  domain/
    policy-index.mjs
    retriever.mjs
    answer-composer.mjs
    guardrail-engine.mjs
    qc-engine.mjs
    decision-policy.mjs
    plan-state.mjs
    task-state.mjs
  infra/
    json-store.mjs
    audit-log.mjs
    config-store.mjs
    clock.mjs
    ids.mjs
    redactor.mjs
web/
  index.html
  app.js
  styles.css
  views/ …
config/
  app.json
  plan.json
  skills/policy-qa.json
  guardrails.json
  policies.meta.json
data/
  policies/onboarding_policy_db.json   # 打包用脱敏副本
  runtime/                             # 本地状态，gitignore
  audit/                               # 审计日志，gitignore
tests/
  unit/ integration/ e2e/ fixtures/
docs/
  00-workflow-audit.md … 04-execution-plan.md
README.md
package.json            # 仅 scripts/type，不声明外部依赖
```

> 现有 `公司制度/onboarding_policy_db.json` 是数据源；打包时复制到 `data/policies/`，避免同时维护两份。开发期可通过配置指向原路径，但发布包只带脱敏副本。

### 3.2 运行时边界

- **单进程**：Node 24 HTTP 服务 + 静态文件 + 本地 JSON 存储；不引入数据库/消息队列。
- **单用户/单租户演示**：员工端与 HR 端通过演示角色切换；不是真实鉴权。
- **默认无外部调用**：模型适配器关闭；所有回答由规则/模板/检索组装。
- **可选 LLM 适配器**：仅在显式配置开启时使用；必须经过引用校验和质检；离线演示不启用。

---

## 4. 配置模型

### 4.1 设计原则

- 所有配置在启动时做 schema 校验；错误信息包含文件、字段、期望类型/取值。
- 配置有 `version`；不兼容变更时拒绝启动或执行迁移。
- 业务人员可读：字段名用英文，说明/话术用中文；不把 HTML/JS 塞进配置。
- 敏感信息不进入配置：无 API key、无数据库密码、无真实员工数据。

### 4.2 `config/app.json`（示例）

```json
{
  "version": "0.1.0",
  "mode": "demo",
  "locale": "zh-CN",
  "server": { "host": "127.0.0.1", "port": 3000 },
  "paths": {
    "policyDb": "data/policies/onboarding_policy_db.json",
    "runtime": "data/runtime",
    "audit": "data/audit",
    "web": "web"
  },
  "features": {
    "llm": { "enabled": false },
    "hrConsole": true,
    "adminConfig": true
  },
  "demo": { "resetOnStart": false, "roleSwitch": true }
}
```

说明：`llm.enabled=false` 是默认值；开启时必须另行配置适配器，且不能把密钥写入仓库。

### 4.3 `config/plan.json`（示例，任务映射待 HR 确认）

```json
{
  "version": "0.1.0",
  "plan_id": "new-employee-onboarding",
  "name": "新员工入职计划",
  "phases": [
    {
      "id": "day_1",
      "name": "入职首日",
      "order": 1,
      "tasks": [
        {
          "id": "day1-sign-compliance",
          "type": "sign",
          "title": "合规承诺签收",
          "doc_ids": ["DOC-15"],
          "due": "3_workdays",
          "requires_hr_confirmation": true,
          "note": "示例映射；合规制度是否要求签署待 HR 确认"
        },
        {
          "id": "day1-read-security",
          "type": "read",
          "title": "阅读保密与治安要求",
          "doc_ids": ["DOC-09", "DOC-10"],
          "due": "3_workdays",
          "requires_hr_confirmation": false
        }
      ]
    },
    {
      "id": "week_1",
      "name": "入职首周",
      "order": 2,
      "tasks": [
        {
          "id": "week1-read-reimburse",
          "type": "read",
          "title": "阅读报销与网络使用要求",
          "doc_ids": ["DOC-07", "DOC-11"],
          "due": "7_calendar_days",
          "requires_hr_confirmation": false
        },
        {
          "id": "week1-training-safety",
          "type": "training",
          "title": "安全入职培训",
          "doc_ids": ["DOC-13"],
          "due": "14_calendar_days",
          "requires_hr_confirmation": false
        }
      ]
    },
    {
      "id": "month_1",
      "name": "入职首月",
      "order": 3,
      "tasks": [
        {
          "id": "month1-quiz-safety",
          "type": "quiz",
          "title": "安全培训测验",
          "doc_ids": ["DOC-13"],
          "due": "30_calendar_days",
          "pass_score": 80,
          "max_attempts": 3
        },
        {
          "id": "month1-confirm-performance",
          "type": "confirm",
          "title": "确认绩效目标与考核口径",
          "doc_ids": ["DOC-16"],
          "due": "30_calendar_days",
          "requires_hr_confirmation": false
        }
      ]
    }
  ]
}
```

> 这只是**建议映射**，不是最终业务规则；`requires_hr_confirmation=true` 的签收任务默认进入 `pending_hr_confirmation`，员工签字不等于完成。示例只列 Day 1/Week 1/Month 1 三个阶段；Month 3 可按同一结构追加（如转正/考核确认），具体阶段/任务/文档映射需 HR 确认。

### 4.4 `config/skills/policy-qa.json`（示例）

```json
{
  "version": "0.1.0",
  "skill_id": "policy-qa",
  "name": "新员工制度问答",
  "data": "data/policies/onboarding_policy_db.json",
  "retrieval": {
    "strategy": "lexical",
    "top_k": 3,
    "min_score": 0.35,
    "candidate_k": 10,
    "filters": { "active_only": true, "effective_on_or_before_today": true },
    "weights": { "question": 0.35, "keywords": 0.25, "topic": 0.2, "text": 0.2 }
  },
  "answer": {
    "must_cite": true,
    "max_chars": 500,
    "no_match": "制度库暂未覆盖这个问题，建议咨询 HR 或制度归口部门。",
    "placeholder_notice": "制度原文此处为占位符，具体标准请按公司最新制度执行。",
    "disclaimer": "本回答仅依据当前制度库，具体执行以公司最新制度为准。"
  },
  "guardrails": {
    "placeholders": ["[金额]", "[联系方式]", "[文号略]", "[地址]"],
    "sensitive_topics": [
      "个人薪酬", "offer差异", "劳动合同争议", "社保个案",
      "身份证", "银行卡", "个人隐私", "特殊审批"
    ],
    "forbidden_claims": ["已帮你办理", "已通知负责人", "已开通权限"]
  },
  "qc": {
    "max_rewrites": 1,
    "recheck_after_rewrite": true,
    "max_chars": 300,
    "require_citation": true
  }
}
```

`min_score`/`top_k` 是示例值，必须用测试集校准；不得把示例值当已调优结论。

### 4.5 `config/guardrails.json`（示例）

```json
{
  "version": "0.1.0",
  "handoff": {
    "channel_label": "负责入职的 HR",
    "collect_fields": ["问题主题", "期望回复方式"],
    "forbidden_fields": ["身份证号", "银行卡号", "工资单", "合同全文", "证件照片"],
    "sla_hours": null,
    "note": "演示模式只记录交接原因，不接真实工单"
  },
  "overpromise_patterns": ["已办理", "已开通", "已预约", "已通知", "保证", "一定"],
  "pii_patterns": ["身份证", "银行卡", "手机号", "工资条", "合同编号"]
}
```

### 4.6 配置校验

启动/保存时至少检查：

- JSON 可解析、字段类型正确、枚举值合法。
- `plan.phases[].tasks[].doc_ids` 都存在于制度库。
- 任务 ID 唯一；阶段 order 唯一；依赖不形成环。
- `skill.data` 路径存在且可读；制度库 `section_id` 唯一；`qa_index.section_ids` 都有效。
- `top_k`、`min_score`、`max_chars`、`max_rewrites` 在合理范围。
- 签收任务若 `requires_hr_confirmation=true`，状态机必须存在 `pending_hr_confirmation`。
- 禁止把密钥/令牌写入配置（简单模式扫描）。

---

## 5. 检索与回答设计

### 5.1 索引

从本地 JSON 构建内存索引：

```text
DocIndex: doc_id -> {title, category, level, effective_date, status, sections[]}
SectionIndex: section_id -> {doc_id, title, topic, source_ref, text, keywords, redacted}
QaIndex: normalized question -> section_ids[]
TopicIndex / CategoryIndex: 用于粗筛/加权
```

启动时校验：

- `documents[]` 16 份、`sections[]` 99 条、`qa_index[]` 25 条。
- 每个 `qa_index[].section_ids` 存在。
- `section_count` 与 sections 数量一致。
- 占位符清单可扫描（不是拒绝入库，而是标记）。

### 5.2 检索流程

```text
用户问题
  → 归一化（全半角/标点/空白/大小写）
  → 敏感/风险前置检查
  → QA 精确/别名匹配（命中则种子条文）
  → 条文打分：问题相似度 + keywords + topic + 正文 + 类别
  → 过滤：active / 生效日期 / 适用人群
  → topK + 分数/分差 → 置信度
  → 证据包 evidence[]
  → 覆盖判定：covered / partial / no_match
```

打分建议（可配置，非最终值）：

```text
score = w_q * question_sim
      + w_k * keyword_hit
      + w_t * topic_sim
      + w_x * text_sim
      + w_c * category_boost
```

- 中文不引入分词依赖：字符 bigram + 关键词 + 主题词；对短问题足够，且离线、确定。
- 不做向量检索；后续可加适配器，但不作为首版依赖。
- `top_k=3` 与验收口径一致；`candidate_k=10` 用于重排/分差。
- 低分/无种子 → `no_match`，不调用生成。

### 5.3 回答组装

回答不是一段自由文本，而是结构化对象：

```json
{
  "status": "answered",
  "coverage": "covered",
  "conclusion": "……",
  "steps": [
    { "text": "……", "section_id": "DOC-02-S03" }
  ],
  "citations": [
    {
      "doc_id": "DOC-02",
      "title": "员工休息休假管理办法（上级制度）",
      "section_id": "DOC-02-S03",
      "source_ref": "第十条"
    }
  ],
  "human_confirm": ["具体天数/标准以公司最新制度为准"],
  "disclaimer": "本回答仅依据当前制度库，具体执行以公司最新制度为准。",
  "trace_id": "qa_…"
}
```

规则：

1. **无引用不回答**：`citations` 为空 → 不得返回 `answered`。
2. **引用必须来自本次 evidence**：不能引用未召回条文；不能编造条号。
3. **结论/步骤与引用绑定**：每个步骤尽量带 `section_id`；无法绑定的事实性内容不输出。
4. **占位符**：如果证据含占位符，回答用 `placeholder_notice` 改写；不复述 `[金额]` 等；涉及具体金额/联系方式时加 `human_confirm`。
5. **无依据**：固定拒答话术 + HR/归口部门路径；不调用 LLM。
6. **敏感**：前置转人工；不在聊天中索要证件/截图/合同。
7. **长度**：默认 500 字；质检 300 字；两者都配置化，避免漂移。

### 5.4 可选 LLM 适配器（默认关闭）

如果未来开启：

- 输入只包含 evidence + 用户问题 + 回答约束；不包含“内置知识”授权。
- 输出必须是结构化 JSON；解析失败 → 降级到模板回答或转人工。
- 生成后必须过同一套引用/占位符/越权/敏感校验；不过则重写，最多 1 次，再不过转人工。
- 离线演示不启用；不在仓库保存密钥。

---

## 6. 质检、重写与转人工

### 6.1 质检分层

```text
第一层：确定性规则（必须）
  - citations 非空且都在 evidence 中
  - 无 [金额]/[联系方式]/[文号略]/[地址]
  - 无“已办理/已开通/已通知”等越权承诺
  - 无个人敏感信息
  - 长度/格式/免责声明

第二层：可选 LLM 质检（开启 LLM 时）
  - 编造/不支持结论
  - 语气/可读性
  - 是否应转人工
```

规则层失败 → 直接 rewrite/transfer，不依赖模型“自觉”。

### 6.2 决策状态机

```text
生成回答
  → QC
    ├─ pass → send
    ├─ rewrite（且 rewrite_count < max_rewrites）→ 重写 → QC（强制复检）
    │     ├─ pass → send
    │     └─ fail → transfer
    ├─ transfer → 交接记录/HR 渠道
    └─ refuse → 无依据拒答（不转人工，除非用户要求）
```

硬约束：

- `max_rewrites = 1`（配置可改，但默认 1）；重写后**必须**复检。
- 复检失败不得发送；转人工。
- 质检 `action` 必须是枚举；解析失败按 `transfer` 处理，并记录 `qc_parse_error`。
- 转人工不是一段静态话术：记录 `reason_code`、`trace_id`、用户问题摘要、期望回复方式；不收集证件/截图。
- 所有状态变化写审计事件。

### 6.3 交接设计

| 触发 | reason_code | 用户看到 | 系统记录 |
|---|---|---|---|
| 个人薪酬/offer/合同/社保个案 | `sensitive_personal` | “这类问题需要 HR 结合个人情况确认” | 会话、原因、是否已给 HR 渠道 |
| 无制度依据 | `no_policy_coverage` | 固定拒答 + HR/归口路径 | 问题、检索 top 分数、未覆盖主题 |
| 质检失败 | `qc_failed` | “为避免误导，转 HR 确认” | 质检问题、重写次数、trace |
| 低置信度 | `low_confidence` | “制度库没有足够依据” | topK/分数 |
| 用户要求人工 | `user_requested` | 交接说明 | 会话、时间 |

演示模式只记录，不接真实工单；README/UI 明确标注“演示，不执行真实操作”。

---

## 7. Plan 与任务引擎

### 7.1 Plan 结构

- 阶段：Day 1 / Week 1 / Month 1 / Month 3（配置可改）。
- 任务类型：`sign`、`read`、`training`、`quiz`、`confirm`。
- 每个任务：`id`、`type`、`title`、`doc_ids`、`due`、`requires_hr_confirmation`、`pass_score`/`max_attempts`（quiz）、`depends_on`（可选）。
- 任务内容从制度库取摘要/条文；不复制原文全文到配置。

### 7.2 状态机

**员工 Plan**：

```text
not_started → active → completed
                  ↘ archived（HR/演示重置）
```

`overdue` 是派生视图（有未完成任务且超过 due），不作为持久状态，避免状态爆炸。

**任务**：

```text
locked → available → in_progress → submitted
                                  ├─（不需要 HR 确认）→ completed
                                  └─（需要 HR 确认）→ pending_hr_confirmation
                                                          ├─ confirmed → completed
                                                          └─ rejected → in_progress
available/in_progress/submitted/pending_hr_confirmation → overdue（派生）
任意未完成 → waived（仅 HR，需原因）
```

**签收**：

```text
not_started → viewed → signed → pending_hr_confirmation → confirmed
                                                        └→ rejected → viewed
```

合规签收默认 `requires_hr_confirmation=true`；员工点击“已阅读并同意”只进入 `signed`，随后自动进入 `pending_hr_confirmation`，**不会**直接 `completed`。HR 确认后才完成；驳回需填写原因。

**QA 会话**：

```text
received → need_more_info → retrieving → answered → qc_pending
  ├→ sent
  ├→ rewrite_pending → qc_pending（最多 1 次）
  ├→ transferred
  ├→ refused
  └→ error
```

### 7.3 规则

- 先修前置任务：`locked` 任务不可提交；依赖未完成时提示。
- 幂等：同一任务重复提交返回已有状态，不重复写审计。
- 逾期：只影响展示/提醒，不自动完成、不自动跳过。
- 豁免：仅 HR 可操作，必须填原因，写审计。
- 重置：演示重置只清 `data/runtime`，不清制度库/审计（或按配置清空演示审计）。
- 所有时间用 ISO 8601；本地时区显示；服务端存 UTC 或带偏移。

---

## 8. 本地持久化

### 8.1 方案

- **快照**：`data/runtime/state.json`，包含 employees/plans/tasks/signs/qa_sessions。
- **审计**：`data/audit/audit.jsonl`，追加写，每行一个事件。
- **原子写**：写临时文件 → `fsync`（可选）→ rename；避免半写。
- **并发**：单进程内用 Promise 队列/互斥锁串行化写；演示单用户足够。
- **版本**：`schema_version`；启动时迁移或拒绝。
- **备份**：每次快照前保留上一版 `.bak`；演示重置前可导出。

### 8.2 为什么不用 SQLite

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| JSON 快照 + JSONL | 零依赖、可读、易打包、易重置 | 并发/查询弱、全量写 | 首版单用户演示足够 |
| Node 内置 `node:sqlite` | 事务/查询/并发更好 | API/版本差异、打包/迁移复杂 | 留作多用户升级路径 |
| 外部数据库 | 生产级 | 违背零依赖/离线 | 不做 |

### 8.3 数据边界

- 运行时只存合成员工/演示数据；不存真实身份证、银行卡、合同、工资单。
- 日志脱敏：问题文本可存，但手机号/身份证/银行卡模式要打码；不存截图/附件。
- `data/runtime`、`data/audit` 加入 `.gitignore`；打包排除。
- 审计只追加，不提供 UI 删除；演示重置是显式操作并记录。

---

## 9. HTTP API 与前端

### 9.1 API 约定

统一响应：

```json
{
  "ok": true,
  "data": {},
  "error": null,
  "trace_id": "req_…"
}
```

错误：

```json
{
  "ok": false,
  "data": null,
  "error": { "code": "VALIDATION_ERROR", "message": "……", "fields": {} },
  "trace_id": "req_…"
}
```

建议端点：

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/health` | 健康检查/版本 |
| GET | `/api/me/plan` | 当前演示员工的 Plan |
| GET | `/api/tasks/:id` | 任务详情 + 制度摘要/引用 |
| POST | `/api/tasks/:id/submit` | 提交阅读/签收/培训/测验/确认 |
| POST | `/api/qa` | 制度问答 |
| POST | `/api/qa/feedback` | 有用/无用/未覆盖反馈 |
| POST | `/api/qa/:id/transfer` | 用户主动转人工 |
| GET | `/api/hr/overview` | 进度/异常/待确认 |
| POST | `/api/hr/signs/:id/confirm` | HR 确认签收 |
| POST | `/api/hr/signs/:id/reject` | HR 驳回签收 |
| GET | `/api/admin/config` | 查看配置（演示） |
| PUT | `/api/admin/config` | 保存并校验（演示） |
| POST | `/api/demo/reset` | 重置演示状态 |

约束：

- JSON body 限制大小（如 64 KB）；拒绝非 JSON/超长输入。
- 路径参数白名单/ID 格式校验；静态文件防路径穿越。
- 同源、无 cookie；演示角色通过请求头/查询参数切换，并在 UI 明确“非真实鉴权”。
- 响应头：`Content-Type: application/json; charset=utf-8`、`X-Content-Type-Options: nosniff`、CSP（`default-src 'self'`）、`Referrer-Policy: no-referrer`。
- 错误不泄露堆栈/绝对路径。

### 9.2 前端页面

| 页面 | 核心内容 | 关键状态 |
|---|---|---|
| 我的计划 | 入职倒计时、进度、今日任务、逾期、快捷提问 | loading/empty/error/overdue/completed |
| 计划时间线 | 阶段、任务卡、截止、依赖、状态 | locked/available/in_progress/submitted/pending_hr_confirmation/completed/rejected/overdue/waived |
| 任务详情 | 阅读/签收/培训/测验/确认五种形态；引用条文 | 同上 + 表单校验/提交中/失败 |
| 制度问答 | 输入、建议问题、回答卡（结论/步骤/引用/免责声明）、反馈、转人工 | 回答/追问/拒答/转人工/错误 |
| HR 看板 | 完成率、逾期、待确认、异常、未覆盖问题 | loading/empty/error/筛选 |
| 配置管理 | Plan/Skill/制度元数据；校验结果 | 只读/编辑/校验失败/保存成功 |
| 审计日志 | 事件列表、筛选、详情 | loading/empty/error |
| 关于/演示 | 数据边界、演示声明、重置 | — |

前端原则：

- 原生 ES Modules；无构建、无 CDN、无外部字体/图标；用系统字体和内联 SVG。
- 所有用户内容用 `textContent` 渲染，避免 XSS；不把 HTML 字符串拼进 DOM。
- 引用可展开查看 `doc_id`/`source_ref`/`section_id`；不展示原始敏感文本。
- 移动端可用（单列布局），但不做原生 App。
- 可访问性：语义标签、label、键盘焦点、对比度、错误提示与字段关联。

---

## 10. 迁移步骤（概念级）

| 步骤 | 产出 | 退出条件 |
|---|---|---|
| M0 | 本审计 + 发现/方案/PRD/计划 | 文档评审通过；未决项清单明确 |
| M1 | 数据/配置加载 + 校验 | 16/99/25 校验通过；配置错误可读 |
| M2 | 检索 + 引用 + 拒答 + 占位符 + 敏感 | 索引 25 题 top3 ≥90%；拒答/占位符/敏感集全过 |
| M3 | Plan/任务/签收/持久化 | 状态机/幂等/重启/HR 确认测试通过 |
| M4 | 前端/HR 看板/审计 | 关键页面可用；异常状态可见 |
| M5 | 离线/打包/性能/可访问性 | 干净环境启动；断网；包内无敏感文件 |
| M6 | 作品集材料 | README/演示脚本/截图（合成）/限制说明 |

每一步都按 `04-execution-plan.md` 的门禁执行，不跳步。

---

## 11. 关键权衡

| 决策 | 选择 | 理由 | 代价 | 何时改 |
|---|---|---|---|---|
| 运行时 | Node 24 | 用户建议；内置 HTTP/测试；与前端同语言 | 数据管线仍是 Python，双语言 | 若团队只维护 Python，可换标准库 HTTP |
| HTTP | 原生 `node:http` | 零依赖；路由面小；可控 | 手写路由/解析/校验 | 路由复杂到难维护时再评估框架 |
| 前端 | 原生 HTML/CSS/JS | 无构建、离线、易打包 | 组件化/状态管理弱 | 页面复杂到不可维护时再引入构建 |
| 配置 | JSON | 零依赖、可读、易校验 | 无注释/ schema 需自写 | 需要更强 schema 时可加 JSON Schema 文件 |
| 持久化 | JSON 快照 + JSONL | 零依赖、易读、易重置 | 并发/查询弱 | 多用户/大数据时换 SQLite |
| 检索 | 词法/关键词 | 离线、确定、可解释 | 同义/口语召回弱 | 评测证明不足时加向量适配器 |
| 回答 | 规则/模板优先 | 可信、可引用、可测试 | 表达生硬、覆盖窄 | 需要更自然表达时加受约束 LLM |
| 租户 | 单租户演示 | 聚焦作品集 | 不能直接商用 | P2 再做多租户 |
| 鉴权 | 演示角色 | 不引入账号体系 | 不是生产安全模型 | 真实上线必须补 |

---

## 12. 离线与打包

### 12.1 本地运行（目标）

```bash
# 仅需 Node 24，无需 npm install
node app/server.mjs
# 打开 http://127.0.0.1:3000
```

测试（目标）：

```bash
node --test
```

> 以上是后续实现的目标命令；阶段 1 尚未创建平台代码，未执行。

### 12.2 打包内容

**包含**：

- `app/`、`web/`、`config/`、`tests/`、`docs/`、`README.md`、`package.json`（无依赖）。
- `data/policies/onboarding_policy_db.json`（脱敏）。
- 合成演示数据/初始状态（如有）。
- 许可证/第三方说明（如有；首版无外部依赖）。

**排除**：

- 内部交接文档、原始 workflow 目录/导出、截图/图片文件。
- `公司制度/*.pdf`、`*.zip`、`build/`、原始制度文本。
- `data/runtime/`、`data/audit/`、`node_modules/`、`.git/`、任何凭据/环境文件。
- 真实员工数据、截图、合同、工资单。

### 12.3 打包验收

1. 在干净目录解压；仅安装 Node 24；断网。
2. `node app/server.mjs` 启动；浏览器打开；完成一条问答 + 一条任务 + 一次 HR 确认。
3. 检查包内无原始敏感文件（按文件名/内容关键词扫描）。
4. 检查运行时无外部网络请求（代码扫描 + 浏览器 Network）。
5. 运行 `node --test` 全绿。
6. 删除 `data/runtime` 后可重新初始化；重置不破坏制度库。

---

## 13. 安全、隐私与合规

| 风险 | 设计 |
|---|---|
| 真实 PII | 演示只用合成员工；不收集证件/银行卡/合同/截图；日志脱敏 |
| 越权承诺 | 禁止“已办理/已开通/已通知”；只给步骤和引用 |
| 无依据回答 | 无引用不发送；低分/空结果拒答 |
| 占位符 | 检测 + 改写 + 人工确认提示；测试 0 泄露 |
| 敏感问题 | 前置转人工；最小化收集；记录原因 |
| 审计 | 关键动作追加写；不可 UI 删除 |
| Web 安全 | CSP、nosniff、同源、输入校验、路径穿越防护、输出转义 |
| 凭据 | 仓库无密钥；配置无密钥；不读取环境凭据 |
| 公开材料 | 文档/演示数据脱敏；原始材料不进包 |

免责声明：本产品是面试作品/演示，不构成法律、劳动、薪酬或合规意见；真实执行以企业最新制度和 HR 确认为准。

---

## 14. 风险与缓解

| 风险 | 概率/影响 | 缓解 |
|---|---|---|
| 词法检索召回不足 | 中/高 | 25 题 + 改写集评测；同义词/别名；必要时加适配器 |
| 规则回答太生硬 | 中/中 | 模板多样化；引用展开；可选 LLM 受约束生成 |
| 制度版本过期 | 中/高 | 生效日期/版本/废止链；过期提示；内容维护流程 |
| 配置错误 | 中/中 | 启动校验；错误定位；示例配置 |
| JSON 并发写损坏 | 低/高 | 单进程互斥；原子写；备份；异常恢复测试 |
| 零依赖限制 | 中/中 | 先做 vertical slice；P2 评估依赖 |
| 公开数据不真实 | 中/低 | 合成演示数据 + 明确标注；不引入真实敏感信息 |
| 评审者环境不兼容 | 低/中 | Node 24 检查；README；无构建步骤 |

---

## 15. 开放决策

| 编号 | 决策 | 当前建议 | 需要确认 |
|---|---|---|---|
| D-01 | 首版是否启用 LLM | 默认关闭，规则/模板 | 评审目标/离线要求 |
| D-02 | Plan 任务映射 | 按文档主题建议，待 HR 确认 | HR |
| D-03 | 合规签收 | 默认 `pending_hr_confirmation` | HR/合规 |
| D-04 | 数据副本 | 打包复制脱敏 JSON | 数据维护者 |
| D-05 | 持久化 | JSON 快照 + JSONL | 技术评审 |
| D-06 | 多租户/鉴权 | 首版不做 | 产品范围 |
| D-07 | 指标阈值 | 先测基线，再定 | 产品/HR |
| D-08 | 飞书需求 | 未核对，不纳入假设 | 需求方 |

---

*本文为阶段 1 方案文档；不包含平台代码，不提交、不推送、不安装依赖、不读取凭据。*

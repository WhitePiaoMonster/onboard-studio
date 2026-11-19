# HR / 新员工真人形成性走查 v1

状态：**未来人类走查的空白模板；未执行真人走查，未采集任何真人数据**。本轮用户已选 `agent-rehearsal` 并完成独立AI预演（记录见 `.verification/user-walkthrough-v1/agent-rehearsal.json`，范围见 `owner-scope.json`）；真人参与者、时间、HR/制度确认者均未安排/待确认。

- 测试对象：`交付/本地展示包-20261117/onboard-studio-0.2.0.zip`
- SHA256：`f302ce53b71eedcd0c97791768453017436c2e4b7cd25eb19af15d8890388609`
- 版本对应：HEAD `8a695d1` + 未提交改动；不是新 commit。
- 包哈希来源：任务/交接给定；本轮未重算、未重打 ZIP，也不修改原 ZIP。
- 产品形态：离线规则、6 Skill / 6 Tool、合成数据、脱敏制度摘录；无真实 RBAC/OA/签章/线上模型。

## 1. 文件与用途

| 文件 | 用途 | 谁看 |
|---|---|---|
| `../../docs/18-hr-employee-walkthrough.md` | 本轮假设、角色、范围、结果边界 | 负责人/主持人 |
| `README.md` | 使用说明、模式隔离、字段与统计口径 | 主持人/负责人 |
| `participant-tasks.md` | 中立业务目标；不含任务 ID、按钮导航、政策答案或测验选项答案 | 员工/HR 参与者 |
| `facilitator-guide.md` | 准备、执行顺序、已实现入口、合成 ID、预期与核验标准；含答案 | 主持人/观察者 |
| `observation-template.json` | 空白观察记录；`schema_version: 1`；`participants: []`、`observations: []` | 观察者 |
| `hr-confirmation.md` | 制度版本、适用范围、任务映射、签收依据、转人工归口、公开授权等待确认项 | HR/制度确认者 |
| `decision-template.md` | 发现 → 严重度 → 证据 → 假设/PRD → Issue 草稿 → 最小改动 → 验收/回归 → 负责人；Go/NoGo 门槛 | 产品负责人 |

历史文件 `validation/walkthrough.md` 是旧版空白表，作为历史保留，**本包不修改它**。本包复用已冻结应用，不重新打包，不把新模板写进原 ZIP。

## 2. 模式必须分开

每个 JSON 文件只能使用一种模式，不能把三种记录混在同一文件或同一完成率里：

| 模式 | 含义 | 能说明什么 |
|---|---|---|
| `human-study` | 真实员工/HR 在知情同意下参与 | 唯一可作为真人形成性反馈的数据来源 |
| `owner-self-review` | 用户/负责人自己先走查 | 只能作自评/预演；**不是独立 HR 反馈，不是人类 UAT 通过** |
| `agent-rehearsal` | 独立 AI 预走查 | 只能发现流程/表述问题；必须另存文件，**不得填入人类模板，不得计入真人完成率** |

若三种都做，分别建文件，例如 `agent-rehearsal-20261117.json`，不要复制本模板后把 `mode` 改成 `human-study` 冒充真人。本轮已创建独立的 `.verification/user-walkthrough-v1/agent-rehearsal.json`（`agent-rehearsal`，已实际预演）；本包 `observation-template.json` 仍保持 `mode: null`、`participants: []`、`observations: []`、`human_data_present: false`，用于未来真人模板，不写入该预演记录。

## 3. 空白 JSON 与字段

`observation-template.json` 只有元数据、空参与者数组和空观察数组，没有预填真人、时间、任务结果或访谈内容。缺失、未采集、未运行一律用 `null` 或明确的 `not_run`/`not_assessed`/`not_applicable`，不要用 0 或空字符串冒充。

### 3.1 元数据

- `prepared_on` / `timezone`：准备日期与 IANA 时区；本模板为 `2026-11-17` / `Asia/Shanghai`。
- `mode`：`human-study`、`owner-self-review`、`agent-rehearsal` 三者之一；未选定为 `null`，`mode_status=not_selected`。本包模板保持 `null`；本轮实际 `agent-rehearsal` 记录另存，不写入本模板。
- `package.file/location/sha256/source_ref`：冻结包文件名、相对位置、给定哈希、HEAD + 未提交改动说明；`hash_note` 说明本轮未重算。
- `host_environment`：操作系统、Node 版本、浏览器、host/port、隔离运行目录、隔离方式、演示时钟、解压位置；未记录为 `null`。
- `evidence_custody`：`internal_location`、`accessible_roles`、`custodian_code`、`retention_review_date`、`deletion_date` 均为待确认 `null`；`os_permissions_implemented=false` 只表示未声称已实施 OS 权限，不代表权限控制已验证。不得猜真实人/时间，不收真实 PII。
- `study_session_id`、`session_date`、`facilitator_code`、`observer_code`：现场会话号、日期与代号；未开始为 `null`。
- `human_data_present`：本模板为 `false`；采集真人数据后才改为 `true`。
- `participant_fields` / `observation_fields` / 各枚举值：给填写者的机器可读提示，不是结果。
- `counting_rule` / `timing_rule` / `attempt_unit_rule` / `flow_note`：机器可读口径，与第 4 节一致；不是结果。

### 3.2 参与者记录

- `participant_code`：去标识代号（如 P01、HR01），不写真实姓名/工号/联系方式。
- `role`：`employee`、`hr`、`policy-confirmer`、`admin-technical`。
- `data_mode`：必须是三种模式之一，且与文件 `mode` 一致。
- `inclusion`：`core` 或 `optional-a1`。A1 不得混入员工/HR 核心分母。
- `status`：`planned`、`consented`、`completed`、`withdrawn`、`not_run`；未约不得写 `consented`。
- `synthetic_employee_id`：员工/HR 流程使用的合成 ID；A1 为 `null`。
- `scheduled_at` / `consent_ref`：真实预约与同意记录引用；未发生为 `null`。不保存同意书原文或联系人。
- `project_familiarity` / `policy_familiarity`：`none`/`some`/`high`/`unknown` 或 `null`，分别记录项目、制度熟悉度；未问为 `null`，不要用任务表现反推。
- `baseline_knowledge`：任务前对相关制度/流程的基线判断，与本次执行前材料分开记录；不得用会后答案或主持人答案倒填基线。
- `materials_previewed`：本次执行前实际看过的材料（数组或文本）；`answer_exposure`：`none`/`partial`/`full`/`unknown` 或 `null`，记录是否接触主持人答案、旧结论或标准路径。`unknown` 不等于 `none`。
- `invited_at` / `consented_at` / `participation_started_at` / `withdrawn_at` / `not_started_reason`：邀请、同意、实际开始、退出、从未开始的时点/原因；当前未收集，全部 `null`/待确认。
- `notes`：去标识备注。

### 3.3 观察记录

- `observation_id`：本文件内唯一编号，不对外。
- `study_session_id` / `participant_code` / `role`：与参与者记录一致。
- `task_id`：`E1`–`E8`、`H1`–`H5` 或 `A1`；主任务去重单元见第 4 节。
- `subtask_id`：仅 E8 两问用 `E8-a`/`E8-b` 作子记录；主任务仍按 `task_id=E8` 只算 1 个，不能算两次主任务。
- `task_layer`：`operation`、`knowledge` 或 `mixed`，必须在采集前按任务预分层。本包默认 `operation`=E2/E5/E7/H1/H2/H3，`knowledge`=E1/E3/E4/E6/E8/H4/H5，A1 为可选 `operation` 但不进员工/HR 分母；`mixed` 仅在预注册时使用，并拆开操作/知识指标。
- `scenario`：任务目标的中立摘要。
- `attempted`：参与者是否实际开始。开始后中断仍为 `true`；完全没开始为 `false` 且 `outcome=not_run`。
- `technical_setup`：没有为 `null`；有预置时用 `{performed, actions, counted_as_participant_success:false, notes}`，明确预置不计为参与者成功。
- `started_at` / `ended_at`：带时区偏移的 ISO 时间；未开始为 `null`。
- `pauses`：`{paused_at, resumed_at, reason}` 数组；`reason` 建议 `rest`/`technical`/`help`/`role_switch`/`other`，暂停期间不计入 active。
- `elapsed_ms`：`ended_at - started_at` 的真实总时长，包含休息、技术中断、帮助和其他暂停，不能因为暂停而从总时长消失。
- `rest_ms` / `technical_break_ms` / `help_ms` / `other_pause_ms`：`pauses` 按原因的分项合计；帮助时间必须保留在 `help_ms`，同时仍计入 `elapsed_ms`。
- `active_ms`：`elapsed_ms - rest_ms - technical_break_ms - help_ms - other_pause_ms`。帮助不计入主动操作时间，但不得从 `elapsed_ms`/`help_ms` 消失；计时无效或未开始为 `null`。
- `timing_status`：`not_started`、`valid`、`invalid`、`not_run`。无法恢复的中断、未记录暂停、主持人代操作均应为 `invalid`，但保留原始记录；短暂技术故障已暂停并恢复的可记 `valid`。
- `outcome`（研究任务的操作/提交层）：`completed_unassisted`、`completed_with_help`、`partial`、`failed`、`interrupted`、`not_run`、`not_applicable`。它**不等于应用任务 `completed`**：签收待确认可记为操作目标完成，但 `app_state.task_completed=false`；测验失败也可记为合法提交完成，但 `quiz.task_completed=false`。知识/制度确认类任务可用 `not_applicable`，另填 `knowledge_outcome`。
- `knowledge_outcome`：`correct`、`partial`、`incorrect`、`not_assessed`、`not_applicable`。
- `help_count`：主持人给出的实质提示次数；0 表示观察到无帮助。未观察为 `null`。`completed_unassisted` 要求 `help_count=0`；`completed_with_help` 要求 `help_count>=1`。任何提示都不能算无帮助完成。
- `blocker`：去标识阻塞原因；无阻塞为 `null`。
- `evidence`：去标识原话、界面状态、日志/事件引用、引用卡片字段等；不存联系人、证件、合同、工资或截图。
- `app_state`：`employee_id`、`task_id`、`task_status_before/after`、`task_completed`（应用任务是否 completed，布尔或 `null`）、`plan_progress`、演示时钟、合成入职日期、是否逾期、是否发生角色切换等。`task_completed` 与 `outcome` 必须分开填。
- `citation_support`：`supports`、`partially_supports`、`does_not_support`、`not_checked`、`not_applicable`。只命中引用不算正确，须同时看摘录是否支持结论。
- `applicability`：`conditions_checked`（布尔或 `null`）、`conditions`（已核对/待核对的适用条件）、`notes`。引用支持但适用条件未核对，不能记为完整正确。
- `refusal_type`：`correct_refusal`、`false_refusal`、`over_answer`、`not_assessed`、`not_applicable`。合理拒答、误拒、越界作答分开统计，不合并成“失败”。
- `quiz`：`submitted`、`passed`、`score`、`attempt_count`、`task_completed`。合法提交但未及格时，`submitted=true`、`passed=false`、`task_completed=false`。
- `issue_ref`：内部 Issue 草稿编号；不写外部 issue URL。未创建为 `null`。
- `notes`：其他去标识观察。

## 4. 计数、分层与计时口径

1. **主任务去重单元**：`study_session_id + participant_code + role + task_id`。同一单元无论产生多少行（刷新、重试、同一任务多事件）都只算 1 个主任务；多行时指定一条主记录计入，其他作子记录/证据，不得因重试重复计分子或分母；E8 两问只用 `subtask_id=E8-a`/`E8-b` 作子记录，不能算两次主任务。
2. **先分层，再计数**：采集前把任务标为 `task_layer=operation` 或 `knowledge`；`mixed` 仅在预注册时使用，并拆开操作/知识两个指标（操作分量按 operation 计入，知识判断按 knowledge 原始数报）。本包默认 operation：E2、E5、E7、H1、H2、H3（A1 为 operation，但不进员工/HR 分母）；knowledge：E1、E3、E4、E6、E8、H4、H5。
3. **操作完成率分母**：只含实际 `attempted=true` 的预定 `operation` 研究任务主单元。`knowledge` 任务即使 `attempted=true`、`outcome=not_applicable`，也不进入操作分母；它只报知识判断原始数。开始后中断在该层 `attempted` 计入分母；完全没开始 `not_run` 单列，不进分母。A1 永不进入员工/HR 分母。
4. **另报全部尝试与知识原始数**：全部层 `attempted` 去重主单元数；知识层 `knowledge_outcome` 各值原始数（correct/partial/incorrect/not_assessed/not_applicable）；两层 interrupted/not_run 原始数。
5. **流量分列**：邀请、同意、实际开始、退出、从未开始分别按去重 `participant_code` 报数，不把会议场次、任务行数或角色数当真实人数。当前未收集，全部 `null`/待确认；同一人既做员工又做 HR 时，流量按人去重，任务分母仍按 role 分开。
6. **计时**：`elapsed_ms` 是 `ended_at - started_at` 的总时间，包含休息、技术中断、帮助和其他暂停；`rest_ms`/`technical_break_ms`/`help_ms`/`other_pause_ms` 是分项。`active_ms = elapsed_ms - rest_ms - technical_break_ms - help_ms - other_pause_ms`，即帮助不计入 active，但仍保留在 `elapsed_ms`/`help_ms`，不得消失。只对 `timing_status=valid` 且操作层成功的可靠样本报 `elapsed_ms` 与 `active_ms` 各自中位数并带 n；其他记录保留；无有效计时记 `null`，不声称效率。
7. **完成率**：无帮助完成率分子只含 `completed_unassisted`；分母是第 3 条的操作层 attempted 主单元数。它只表示**研究任务的操作目标**，不是业务任务 `completed`、测验通过率或整条入职完成率。帮助完成、部分、失败、中断分别报原始数，不合并成“成功率”；分母为 0 写 N/A。

### 4.1 纯算术校验例（合成假设，非研究数据，不填模板）

以下只校验公式，不是本轮观察、不是真人数组，也不产生实际指标。

| 校验 | 假设输入 | 算法与结果 |
|---|---|---|
| 空数据 | 无 participant、无 observation | 操作分母 0 → 完成率 N/A；中位数 n=0 → N/A；知识原始数 0；不得写 0%/100%。 |
| 成功 + 中断 | 3 个 operation 主单元：1 个 `completed_unassisted`、1 个 `completed_with_help`、1 个 `interrupted` | 操作分母 3；无帮助完成率 1/3；中断已计入分母；帮助/中断原始数各 1。若仅 2 个成功样本有 valid 计时，中位数 n=2。 |
| E8 两行去重 | 同一 `study_session_id+participant_code+role+task_id=E8` 下 `subtask_id=E8-a`、`E8-b` 两行，均 attempted | 主任务仅 1 个，不是 2 个；知识判断原始数 2 条子记录；操作分母不因 E8 增加。 |
| 知识 N/A 分层 | 2 个 operation 主单元（1 成功、1 中断）+ 1 个 knowledge 主单元（attempted=true、outcome=not_applicable、knowledge_outcome=correct） | 操作分母 2（不是 3）；无帮助完成率 1/2；全部层 attempted=3；知识判断原始数 1（correct）；知识 N/A 不拉低操作率。 |
| 计时 | elapsed=600000ms，rest=60000，technical=30000，help=120000，other=0 | active=600000-60000-30000-120000-0=390000ms；elapsed 与 help 仍保留，帮助未消失。 |

## 5. 结果边界

- 95/95、18/18 等是入口技术证据，不是真人完成率或满意度。
- 前轮 28/36 严格与 33/36 语义完整等契约差异，不在本包重算或混算。
- 签收 `pending_hr_confirmation` 可作为研究阶段提交目标成功，但不是整条入职完成。
- 测验提交、及格、任务完成三件事分开；未及格不写 `completed`。
- 引用支持、适用条件、正确拒答/误拒分开；不把“有引用”直接等同“回答正确”。
- 没有真人数据就不写“人类 UAT 通过”，也不编造 ROI、节省时长、满意度或已批准阈值。
- 本轮文档 NoGo 只针对准备包口径，不表示产品不能演示，也不是 HR 制度确认、真人 UAT、真实数据试点或生产批准。
- 所有发现只形成内部 Issue 草稿；不创建 GitHub issue、不发布、不对外发邀请、不联系任何人。

## 6. 当前安排与待补信息

- 本轮模式：用户已选 `agent-rehearsal`，独立AI预演已完成；记录见 `.verification/user-walkthrough-v1/agent-rehearsal.json`，范围/授权见 `owner-scope.json`。没有真人安排。
- 真人参与者与时间、HR/制度确认者、公开演示授权、飞书提示词需求：**待确认**。
- 演示时钟、隔离运行目录和端口：由主持人在现场记录；未运行即 `null`。
- 本包 `observation-template.json` 保持空白未来模板，不写入本轮 AI 记录；未来真人观察才填该模板。

本轮未运行任何真人走查；未安装依赖、未提交/推送、未读取凭据、未修改既有应用、配置、数据、测试或旧验证文件。本轮文档修订未运行代码测试。

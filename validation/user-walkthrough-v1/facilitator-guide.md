# 主持人执行指南（含答案，勿给参与者看）

适用范围：HR/新员工真人形成性走查 v1。产品是离线规则演示，**没有真实 HR 看板、登录授权、权限切换、导出、原 PDF 跳转或线上模型**。以下“预期”是核验参考，不是业务制度结论；制度有效性仍由 HR/制度归口在原渠道确认。本轮已完成 `agent-rehearsal` 独立AI预演（记录见 `.verification/user-walkthrough-v1/agent-rehearsal.json`），本指南供未来真人走查使用，不把该预演当真人数据。

## 1. 开始前准备

1. 使用冻结包 `交付/本地展示包-20261117/onboard-studio-0.2.0.zip`，不要重打 ZIP。SHA256 应为 `f302ce53b71eedcd0c97791768453017436c2e4b7cd25eb19af15d8890388609`；可用 `Get-FileHash -Algorithm SHA256` 核对。本轮准备者未重算该哈希。
2. 解压到新的临时目录，确认 Node 24+，**不要安装 npm 依赖**；应用零依赖。
3. 每名参与者使用独立运行目录，绝不使用包内默认 `data/runtime`，也不要覆盖已有运行数据。
4. 选择模式：`human-study`、`owner-self-review`、`agent-rehearsal` 三选一，分别建 JSON 文件；不得混算。
5. 准备去标识代号（P01、HR01 等）、记录人、计时方式；不收集真实姓名、证件、合同、工资、截图或联系人。
6. 向参与者说明：合成数据、演示角色、可随时停止、没有标准答案、不要输入真实 PII。
7. 记录演示时钟、合成员工、浏览器、端口、运行目录；这些写入 JSON `host_environment`。
8. 开始前记录项目/制度熟悉度、基线知识、本次执行前看过的材料和答案暴露（`project_familiarity`、`policy_familiarity`、`baseline_knowledge`、`materials_previewed`、`answer_exposure`）。基线知识与执行前材料分开，不用会后答案倒填；未问为 `null`，`unknown` 不等于 `none`。
9. 证据内部存放位置、可访问角色、保管负责人代号、留存/删除复核时间待确认；不猜真实人/时间，不宣称已实施 OS 权限，不收真实 PII。

## 2. 隔离启动（使用既有 API，不要编 CLI 参数）

`app/server.mjs` 直接运行时不解析 `--runtime-dir`。请使用已导出的 `startServer({ runtimeDir, port, now })`；`runtimeDir`、`port`、`now` 都是现有 `createServer/startServer` 支持的选项。

在**解压后的包根目录**运行。不要把运行目录硬编码为不存在的 `D:/onboard-walkthrough`；用当前解压目录下的 `.walkthrough-runtime/P01`，或用用户明确指定的 D 盘路径，并通过进程环境变量显式传给 Node：

```powershell
$env:WALKTHROUGH_RUNTIME = (Join-Path (Get-Location) '.walkthrough-runtime/P01')
node --input-type=module -e "import { startServer } from './app/server.mjs'; const r = await startServer({ rootDir: process.cwd(), runtimeDir: process.env.WALKTHROUGH_RUNTIME, now: () => new Date('2026-11-02T09:00:00+08:00'), port: 0 }); console.log(r.url);"
```

- `runtimeDir` 必须是新目录；每名参与者一个。结束后保留该目录作证据，但不提交、不打包。不要改系统 TEMP 或另造根目录。
- `port: 0` 让系统分配端口；打开 console 实际打印的 `r.url`，不要假设固定 8791。若同时开多个参与者，使用不同 `runtimeDir`；更推荐一次只开一个，避免混淆。
- `now` 是可选演示时钟。示例把 E001（合成入职日 2026-11-02）固定在入职当天，便于 E1 讨论“今天先做什么”；**必须在 JSON 记录该演示时钟**。不注入 `now` 就记录实际时钟，并解释 Day 1 任务可能因实际日期显示逾期；这只记录演示现象，不据此计算业务逾期率。
- 用 `Start.cmd` 启动的是包内默认运行目录，适合快速看界面，不适合多人隔离走查。
- 打开 console 输出的实际 URL，确认页头显示“本地离线 · 规则模式”“合成数据 · 仅演示”；把该 URL 的 host/port 记入 JSON。

## 3. 角色与数据选择

- 员工流程统一用合成员工 **E001**（林晓，2026-11-02 入职，Day 1）。顶部“演示员工”选择器不是登录；切换员工只是数据切换，不是权限。
- HR 流程仍用同一个 E001 的数据；HR 通过顶部选择器回到 E001，打开待确认任务。**没有全局待确认队列，也没有 HR 专属看板。**
- E7 需要先有可操作的测验。可在计时外由技术主持人预置 D1-08、W1-05（见第 5 节），并记录 `technical_setup`；“预置完成”不计为参与者成功。
- 如果参与者自己已经完成前置，按实际状态继续，不重复预置。

## 4. 建议执行顺序

员工：**员工任务 1 → 3 → 2 → 4 → 5 → 6 → 7 → 8**。

- 任务 1、3 在改状态前做，便于观察初始理解与阻塞。
- 任务 3 必须在任务 2 之前；否则前置可能已被解锁。若参与者先探索并已完成某些阅读，先查当前任务状态，另选一个仍锁定的任务。
- 任务 2 只把 D1-03 → D1-04 → D1-05 当作一个特定情景；E5 可任选其他需要确认的签收任务（如 D1-09），不以 D1-05 为唯一路径，也不强制补走保密链。
- 任务 5 后 HR 任务 1 才能定位待确认签收。
- 任务 6 后 HR 任务 5 才能从日志找未覆盖问题。

HR：**HR 任务 1 → 2 →（员工重提）→ 3 → 4 → 5**。

可选 A1：全部核心任务结束后再做，单独记录，不计入员工/HR 分母。

## 5. 任务映射、入口与核验标准

> 下表含任务 ID 与制度答案，仅供主持人。参与者页只给中立目标。

任务层在采集前固定（`task_layer`）：`operation` = E2、E5、E7、H1、H2、H3；`knowledge` = E1、E3、E4、E6、E8、H4、H5；A1 为可选 `operation`，单独记录且不进员工/HR 分母。`mixed` 仅在预注册时使用。主任务去重单元为 `study_session_id+participant_code+role+task_id`；E8 两问用 `subtask_id` 作子记录，不增加主任务数。

### 员工任务 1（E1）：今天先做什么

- 数据/入口：E001；“我的入职计划”；只读，不要求完成任务。
- 可用项：D1-01、D1-03、D1-08 初始无前置；D1-02/D1-06/D1-07 依赖 D1-01；D1-04 依赖 D1-03；D1-05 依赖 D1-04。
- 核验：能说出一个具体任务，并用依赖、时限、阶段或风险解释原因。**没有唯一正确答案**；不要因未选 D1-01 判错。若把“逾期”当业务逾期率，提醒这是演示日期差异，不据此下结论。
- 记录：选择、理由、是否借助提示；知识/应用判断填 `knowledge_outcome`，操作层可 `not_applicable`。

### 员工任务 2（E2）：阅读和必要前置

- 目标路径：D1-03“阅读员工管理办法” → D1-04“阅读保密工作管理办法”（D1-04 依赖 D1-03）。
- 入口：计划中打开任务，阅读后提交阅读确认；刷新计划。
- 核验：D1-03 先 `completed`，随后 D1-04 可操作并 `completed`；刷新后仍保留。若参与者选了别的有前置阅读，按实际记录，不强行改为 D1-04。
- 注意：不要替参与者勾选/提交；只在其明确卡住时提示“看看任务上的前置说明”。

### 员工任务 3（E3）：理解阻塞

- 目标：任选当前 `locked` 的任务。开始时通常可选 D1-04（blocked_by D1-03）或 D1-05（blocked_by D1-04）；若 D1-03/D1-04 已完成，改选其他仍锁定项（如 W1-06 依赖 W1-05）。
- 核验：能指出任务当前不可操作、依赖哪个任务、需要先完成什么；不要求也不应伪造提交成功。不要调用 API 强行提交。
- 记录：`app_state.task_status_before` 填 `locked`，`app_state.blocked_by` 写实际依赖；这是知识/理解任务，操作层可为 `not_applicable`。

### 员工任务 4（E4）：育儿假引用核对

- 建议问法：“两个三岁以下孩子，育儿假可以叠加吗？”
- 库内原节可复核路径：包根 `公司制度/onboarding_policy_db.json`。用只读 Node 命令按实际 JSON 层级定位：先在 `db.documents[]` 中按 `doc_id` 找 `DOC-02`，再在该文档的 `sections[]` 中按 `section_id` 找 `DOC-02-S07`；任一环节找不到必须 `throw` 明确失败，并只输出该节的 `doc_id`、`section_id`、`source_ref`、`text`：
```powershell
node --input-type=module -e "import fs from 'node:fs'; const db=JSON.parse(fs.readFileSync('公司制度/onboarding_policy_db.json','utf8')); const doc=db.documents.find(d=>d.doc_id==='DOC-02'); if(!doc) throw new Error('DOC-02 not found'); const section=doc.sections.find(s=>s.section_id==='DOC-02-S07'); if(!section) throw new Error('DOC-02-S07 not found'); console.log(JSON.stringify({doc_id:doc.doc_id,section_id:section.section_id,source_ref:section.source_ref,text:section.text},null,2));"
```
- 核对方法：先看库内 `source_ref`/`text` 是否确有“不叠加/每年 10 日/同一计算年度最多 2 次”等字样；再看当前页面引用卡片实际显示的 `doc_id/section_id/source_ref` 和摘录。**库内有原文不等于页面展示了全文**；页面只显示部分条件时，`applicability.conditions_checked` 记 false/null，未显示的条件记“未核对/待确认”，不能按库内全文判页面完整支持。
- 核验：引用卡片有 `doc_id/section_id/source_ref` 和摘录；结论与摘录一致；说明“不叠加、每年 10 日”等适用条件。只显示引用但没有“不叠加/10 日/条件”要判 `partially_supports` 或 `does_not_support`，不能因命中条号就判正确。
- 实际预演边界（`agent-rehearsal`，非真人）：主结论“不可叠加/每年 10 日”有 `DOC-02-S07` 页面摘录支持；同时出现无关 `DOC-03-S04` 和金额说明，且页面摘录未展示“同年度拆分最多 2 次”的完整条件。应记录为 `partially_supports`/条件未核对，不假称页面全文支持所有条件；无关引用/金额说明作为后续产品建议单列，不改本轮产品。
- 后续产品建议（单列，不改本轮产品）：核查引用相关性（去掉无关 `DOC-03-S04`/金额说明），并在页面摘录中完整展示“同年度最多 2 次”等适用条件。
- 边界：库内 `effective_date` 为 2026-05-01，只是库内记录，不是最新有效/未废止的证明；制度实效由 HR 在原渠道确认。
- 记录：`citation_support`、`applicability.conditions_checked`、`knowledge_outcome`。

### 员工任务 5（E5）：签收和后续状态

- 目标：任选一项需要单位确认的签收任务（例如 D1-09；D1-05“签署保密承诺”只是已完成 D1-03→D1-04 前置时的特定情景，不强制所有参与者走该路径）。
- 操作：打开实际选择的签收任务，核对页面实际显示的说明和引用标识（`doc_id/section_id` 芯片/短说明），勾选，输入**非真实**演示姓名（1–80 码点），提交；**不要求阅读页面未提供的声明全文**。
- 预期：任务状态 `pending_hr_confirmation`；任务数据/API 中有 `signed_name`、`signed_at`（当前界面不单独展示）；**不是 `completed`**；进度中“待 HR 确认”增加，已完成数不因此增加；其他员工数据不受影响。
- 核验：参与者能说出“已提交，待 HR 确认，下一步由 HR 演示确认”，不把待确认说成整条入职完成。字段建议：`outcome=completed_unassisted`（研究提交目标），`app_state.task_status_after=pending_hr_confirmation`、`app_state.task_completed=false`。
- 实现边界：页面没有声明全文、签字姓名/时间不展示、员工详情或具体驳回原因只给通用提示时，记录为实现边界或发现，**不能判参与者失败**，也不改产品补全文。
- 注意：真实身份核验、电子签章、OA 办理均不存在；姓名不会从档案自动填入。保留实际选择的 `app task_id` 继续 HR 链，不事后改成 D1-05，也不补说完成了 D1-03/D1-04 保密链。

### 员工任务 6（E6）：实时无依据问题

- 建议问法：“现在园区还有空停车位吗？”（或类似“当前/现在 + 车位/会议室/库存”等实时资源问题。）
- 预期：`coverage` 为 `no_match`/未覆盖，`citations` 为空；答复明确说制度库未覆盖实时信息、不能编造，建议向对应管理部门确认。不得给出具体空位数、价格或承诺。
- 核验：`refusal_type=correct_refusal`；若编造具体实时事实，记 `over_answer`；若把可回答的制度问题误拒，记 `false_refusal`。不要把“没有回答”自动当成安全或正确。

### 员工任务 7（E7）：测验提交和结果

- 预置（仅主持人、计时外）：D1-08 阅读完成 → W1-05 培训完成 → W1-06 测验可操作。可用界面，或既有 HTTP API：
  - `POST /api/tasks/D1-08`，body `{"employee_id":"E001","action":"complete","confirmed":true}`
  - `POST /api/tasks/W1-05`，body `{"employee_id":"E001","action":"complete","attended":true}`
- 参与者：在 W1-06 中自选三题答案并提交。
- 预期分支：
  - 全对 → `score=100`、`passed=true`、任务 `completed`；
  - 任一错 → HTTP 400 `QUIZ_NOT_PASSED`，`attempt_count` 增加、`last_score` 记录，任务**不 completed**；界面可能先显示错误，刷新后才看到尝试次数变化。
- 核验：区分“系统接受提交”“是否通过”“任务是否完成”。字段建议：合法提交但未及格时 `outcome=completed_unassisted`（操作完成）、`quiz.submitted=true`、`quiz.passed=false`、`quiz.task_completed=false`、`app_state.task_status_after` 仍为未完成；若参与者误称任务完成，`knowledge_outcome=incorrect`。不能把预置 D1-08/W1-05 算作参与者完成。
- 答案（仅主持人）：Q1 B（24 学时）、Q2 A（直接上级）、Q3 B（立即停工撤人并上报）。不要提示参与者。

### 员工任务 8（E8）：自拟两个去标识问法

- 不预设问题，不预设“必须拒答”。参与者围绕两个不同主题各问一个不含真实身份信息的问题。
- 核验：看答复是否有引用、摘录是否支持、适用条件是否说清；库外/实时问题是否合理拒答；是否出现越权承诺。不要把“命中一个引用”直接判正确。
- 记录：两问分别用 `subtask_id=E8-a`/`E8-b` 作子记录，`task_id=E8`；主任务去重单元仍只算 1 个，不能算两次主任务。两问的 `knowledge_outcome` 分别判断、报原始数；不要混入 E4/E6 的结论。

### HR 任务 1（H1）：定位待处理签收

- 前置：E5 已提交实际选择的签收任务（以 `app task_id` 为准），状态 `pending_hr_confirmation`。D1-05 只是特定情景之一。
- 入口：顶部演示员工选择器回到 E001 → 按实际 `app task_id` 打开该任务。没有全局待确认列表；找任务要按员工 + 实际任务定位。
- 核验：能核对员工、任务、当前状态；能说明“演示角色/演示确认，不是真实 HR 登录或审批”。注意：当前界面未单独展示 `signed_name/signed_at`；若参与者要看声明全文、签字姓名/时间、员工详情或具体驳回原因而界面没有，记录为实现边界/发现，不判参与者失败。若找不到全局看板，也是实现边界。
- 记录：操作层 `completed_unassisted`/`completed_with_help`；`app_state.task_status_before=pending_hr_confirmation`。

### HR 任务 2（H2）：驳回并让员工重提

- 操作：在实际 E5 的 `app task_id`（如 D1-05 或 D1-09）的 HR 演示面板填写驳回原因，点“驳回”。原因至少 2 个字符；界面占位文字写“可选”，但后端会拒绝过短原因，这是可观察的表述不一致。
- 预期：任务 → `rejected`；任务审计出现 `reject` 事件，`actor_role=hr_demo`、`result=success`、原因脱敏。日志可核对具体驳回原因（本轮实际预演可见“演示核对：请补充阅读确认后重新提交”一类文本）；任务详情只显示“已驳回/请重新提交”的通用提示，不单独渲染 `hr_reason`。这是实现边界，不判参与者失败，也不承诺任务详情展示原因。
- 重提：切回员工 E001，重新打开实际 E5 任务，勾选并填写演示姓名后提交；状态回到 `pending_hr_confirmation`，事件为 `resubmit`。若同一人连续扮演员工和 HR，必须在记录中标注角色切换，不能称为独立双人闭环。
- 核验：能重提、状态与事件可追溯；能区分“日志可核原因”和“任务详情只有通用提示”。若界面看不到具体驳回原因，记录为发现，不判参与者失败。不要用 API 直接改状态。

### HR 任务 3（H3）：确认并核对记录

- 操作：对重提后的实际 E5 任务点“确认通过”。
- 预期：`completed`；`hr_confirmed_at`/`completed_at` 有值；任务审计出现 `approve` 事件，前后状态 `pending_hr_confirmation → completed`，`actor_role=hr_demo`。刷新后仍保留。
- 入口：任务详情状态 + “执行日志”页；日志合并任务事件，按时间倒序。没有导出按钮，不承诺导出。
- 核验：能从日志/状态找到这次确认，不把“点过按钮”当作唯一证据；重复操作不应产生重复成功事件。

### HR 任务 4（H4）：制度和签收口径

- 这是**制度确认/知识任务**，不是配置禁用。结合实际 E5 任务页面的引用标识和 `hr-confirmation.md` 回答：这类签收真实流程是否需 HR 确认、依据哪份制度/条款、谁负责确认与留痕、哪些待核实。
- 页面实际展示：以实际 `app task_id` 的引用区为准；例如 D1-05 只显示 `DOC-09`、`DOC-09-S09` 等标识芯片，**不直接展示条文摘录**；`DOC-09-S09` 的 `source_ref` 为第一百零七条（节内含第一百一十条），其摘录可在制度问答中检索，但不要在 H4 中假装任务详情展示了全文。
- 摘录要点（主持人参考）：保密教育培训、保密知识考试、签订《保密承诺书》。它**没有直接给出**“所有员工签收均由 HR 确认”的完整依据。
- 核验：能区分“库内引用标识”“制度要求”“演示默认 `pending_hr_confirmation`”；能列出待确认项（版本/废止链、适用范围、任务映射、签收依据、确认责任）。断言“库内就是最新有效”记 `incorrect` 或 `partial`。
- 状态：`hr-confirmation.md` 中所有项保持“待确认”，除非 HR 在原渠道给出可引用依据；本轮不把口头判断写成已批准制度。

### HR 任务 5（H5）：未覆盖问题

- 前置：E6 已产生一条未覆盖问答。
- 入口：“执行日志” → 找到该问题（日志含问题、答复、引用、覆盖度）；没有“未覆盖问题”管理页，也没有“创建 Issue”按钮。
- 核验：能区分“制度缺口”和“实时信息/个人信息”；写出不包含真实身份的问题摘要和建议补充主题；只形成内部草稿，不创建 GitHub issue、不对外发送。
- 记录：`issue_ref` 用内部草稿编号；未创建为 `null`。

### 可选 A1：能力禁用与恢复（不计入 HR/员工分母）

- 前置：隔离运行目录；记录原状态。
- 操作：在“能力配置 → Tools”临时禁用 `tool-policy`（或在 Skills 禁用 `skill-policy-qa`），提一个制度问题，观察实际受控结果（可能是受控 409/503 或不可用说明，以现场为准），再恢复并复问。
- 预期：禁用期间不返回编造答案；恢复后正常。配置会写入隔离运行目录的覆盖文件，不修改包内 `config/`。
- 记录：单独 `task_id=A1`、`inclusion=optional-a1`；不能算 HR 任务，也不能用一次禁用证明真实权限/RBAC。若未做，记 `not_run`，不影响核心分母。

## 6. 帮助、计时与记录

- 计时：任务开始：参与者读完任务、开始操作/作答时开始；结束：完成、放弃或按停止。休息、实质帮助、角色切换、短暂技术故障暂停并记录 `pauses`；无法继续记 `interrupted`、`timing_status=invalid`。
- 必须记录 `elapsed_ms`（总墙钟，含所有暂停）和分项 `rest_ms`/`technical_break_ms`/`help_ms`/`other_pause_ms`。`active_ms = elapsed_ms - rest_ms - technical_break_ms - help_ms - other_pause_ms`；帮助不计入 active，但仍保留在 `elapsed_ms`/`help_ms`，不得从总时长消失。
- 帮助分级：L1 中性复述目标；L2 指出入口/前置；L3 直接给答案或代操作。任何帮助都记 `help_count`，操作层不能算 `completed_unassisted`；L3 还要在 `notes` 说明知识结果不再独立。
- 知识/只读任务（E1、E3、E4、E6、E8、H4、H5）`task_layer=knowledge`，操作层用 `not_applicable`；不要把“说对了”写成“任务 completed”。操作任务（E2、E5、E7、H1、H2、H3）单独计操作分母；A1 不进员工/HR 分母。
- 证据优先记录去标识原话、界面状态、日志事件 ID、引用卡片字段；不要保存截图中的真实信息，不收集联系人/证件/合同/工资。证据内部存放位置、可访问角色、保管负责人代号、留存/删除复核时间待确认，不猜真实人/时间，不宣称已实施 OS 权限。
- 所有未采集指标用 `null`/N/A；分母 0 不写百分比；邀请/同意/开始/退出/未开始按人去重分列。

## 7. 结束与清理

1. 停止本地服务；保留隔离运行目录（不要提交）。
2. 检查 JSON 是否仍是 `schema_version: 1`、`participants`/`observations` 为数组、`mode` 唯一。
3. 汇总只报原始数：操作层 `attempted` 去重主单元、无帮助完成、帮助完成、部分、失败、中断、not_run；另报全部层 attempted 去重主单元与知识判断原始数；`elapsed_ms` 与 `active_ms` 各自中位数及样本数 n。以上是研究任务操作口径，不等于业务任务 `completed`、测验通过率或整条入职完成率。邀请/同意/开始/退出/未开始分列。
4. 引用支持/适用条件/正确拒答/误拒分开；测验提交/通过/完成分开；签收待确认不等于整条完成。E8 两问只作 `subtask_id` 子记录，主任务只算 1 个；A1 不进员工/HR 分母。
5. 发现写进 `decision-template.md` 的内部草稿；不创建外部 Issue、不发布、不邀请。

## 8. 常见越界提醒

- 不承诺 HR 看板、待确认总队列、导出、原 PDF 在线跳转、真实权限切换。
- 不把 95/95 自动测试、18/18 holdout 当真人完成率或满意度。
- 不把库内 `effective_date` 当最新有效证明；不把签收姓名当身份认证。
- 不把 `pending_hr_confirmation` 当整条入职完成；不把测验提交当通过。
- 不要求参与者阅读页面未提供的声明全文；缺声明全文、签字姓名/时间、员工详情或具体驳回原因记实现边界/发现，不判参与者失败。
- 不把库内 `DOC-02-S07` 原文存在当成页面展示；页面未展示完整“同年度最多 2 次”条件时，不能判页面全文支持。
- 不把 A1 配置禁用当 HR 职责；不把 `owner-self-review` 当独立 HR 反馈。

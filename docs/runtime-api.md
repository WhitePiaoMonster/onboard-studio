# Runtime API（本轮）

## 导出

- `app/runtime.mjs`：`createRuntime({rootDir, runtimeDir, policyService, now})`，异步返回 Runtime。
- Runtime：`bootstrap`、`query`、`listTasks`、`updateTask`、`listSkills`、`updateSkill`、`testSkill`、`listTools`、`updateTool`、`listLogs`。
- `app/server.mjs`：`createServer(options)` 返回未监听的 `http.Server`（同时挂载 `runtime`、`server` 自身与 `publicDir`）；`startServer(options)` 监听并返回 `{server, runtime, host, port, url}`。
- `app/domain/tasks.mjs`：`TaskService`、`shanghaiDateOnly`。

## 策略

- 默认 `mode` 为 `offline-rule`，不发起外部模型请求。配置 `.env` 的 `LLM_API_KEY` 后为 `hybrid-online`，仅 `structure` 与 `communication` 两类 Skill 调用模型；制度问答、任务、联系人事实与风险审核仍由本地代码、检索和 Tool 提供。模型异常一律回退本地规则。详见 [在线模型接入](22-online-model.md)。
- 制度能力通过依赖注入：`policyService.retrieve(question,{top_k:3})` 或 `policyService.answer(question)`，输出 `{answer,citations,coverage,risk,disclaimer}` 风格对象。
- `coverage` 实际枚举为 `covered`、`partial`、`no_match`、`blocked`。`blocked` 表示涉及个人敏感信息、劳动争议/违法判定或本地不具备真实办理能力而停止回答；拒答时 `citations` 为空，不能把它误报为已泄露或已办理。
- 未注入或 `app/domain/policy.mjs`、`app/policy.mjs` 尚不存在时，制度调用返回受控 `503 POLICY_UNAVAILABLE`，不会创建假的 policy 模块。
- `app/server.mjs` 启动时会动态探测上述模块的 `createPolicyService` 或 `PolicyService`；集成时把实现放入对应路径即可，`/api/health` 的 `policy_integrated` 会反映状态。
- Planner 只选择 enabled 且依赖 Tool 均 enabled 的能力；Executor 每步执行前再次校验白名单与 enabled。
- 风险审核 Skill 是必经最后一步；禁用时查询受控 `503`。审核不通过最多修订一次并复审，仍失败则转人工，不返回未经审核的答案。
- 任务状态、会话和审计日志保存在 `runtimeDir`；任务与配置写入使用串行读改写队列，重启可恢复。
- 审计日志与最近 Skill 测试统一使用 `redactValue`，不保存手机号、密钥等敏感值；HTTP 错误与响应不返回内部文件路径。
- 静态文件只从 `public/` 读取；缺失时 `GET /` 返回受控占位 HTML。写请求校验 Origin，无 Origin 的本机 CLI 请求允许。

## 任务签收与审计

- `POST /api/tasks/:task_id` 的 `complete` 仍使用 `confirmed:true` 兼容旧调用；`sign` 类型额外要求 `signed_name` 为字符串，`trim()` 后 1–80 个 Unicode 码点。缺失、空白、非字符串返回结构化 `400`（`SIGNED_NAME_REQUIRED`），超长返回 `400`（`SIGNED_NAME_TOO_LONG`），不会进入 `pending_hr_confirmation`。
- 合法签收会把 `signed_name`（去首尾空白）与 `signed_at` 写入任务状态。`requires_hr_confirmation=true` 时仍为 `pending_hr_confirmation`，HR 演示确认后才 `completed`；这些字段只是合成演示证据，不做真实身份认证、签章验证或电子签署。
- `read`、`training`、`quiz`、`confirm` 不需要 `signed_name`；不要在签收校验中声称已验证真实身份。
- 任务提交（含驳回后重提）、HR 批准/驳回、以及确实写入的测验失败尝试会追加 `task_events`。事件字段：`event_id`、`trace_id`、`at`/`created_at`、`type:"task"`、`action`、`employee_id`、`task_id`、`from_status`、`to_status`、`result`、`reason`、`actor_role`、`actor_id`。`actor_role`/`actor_id` 是演示标签（如 `employee_demo`/员工 ID、`hr_demo`/`demo-hr`），不是真实登录身份、授权或 RBAC。
- 状态与任务事件在同一 `tasks-state.json` 的串行原子 `update` 中写入：状态变更和对应事件一起成功或一起失败，避免状态已写而另一审计文件缺失。并发相同请求由存储队列与状态检查保证只追加一次成功事件；校验失败、依赖失败、无权限状态错误和驳回原因不足不会记成功事件。若测验不及格确实写入了尝试次数，会记录 `result:"failed"`，HTTP 仍返回失败。
- 旧 schema 1 的 `tasks-state.json` 可以没有 `task_events` 字段；启动时按空事件兼容并保留原状态，下一次写入后补齐字段，重启后状态与事件一起恢复。
- 任务事件与任务状态中的驳回原因在写入前使用现有 `redactValue` 脱敏；日志不记录完整请求体、签收姓名或未经脱敏的原因。

## HTTP

- `GET /api/health`
- `GET /api/bootstrap`
- `GET /api/tasks?employee_id=E001`
- `POST /api/tasks/:task_id`
- `GET /api/skills`；`PATCH /api/skills/:id`；`POST /api/skills/:id/test`
- `GET /api/tools`；`PATCH /api/tools/:id`
- `POST /api/query`
- `GET /api/logs`：保持既有查询日志字段，同时合并任务审计事件；按 `at`/`created_at` 时间倒序后应用 `limit`（1–200，默认 50）。任务事件可凭 `type:"task"` 与 `task_id` 识别。

错误统一为 `{error:{code,message,details?}}`。

## 测试

```bash
node --test tests/runtime.test.mjs
```

`tests/runtime.test.mjs` 覆盖签收姓名类型/空白/超长、合法提交仍待 HR、重复与并发幂等、状态与任务事件重启恢复、驳回原因日志脱敏、错误不记成功、测验失败事件、其他员工隔离，以及读任务不需要姓名；HTTP 用例覆盖同样的签收校验和 `/api/logs` 合并任务事件。

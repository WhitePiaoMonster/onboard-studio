# Runtime API（本轮）

## 导出

- `app/runtime.mjs`：`createRuntime({rootDir, runtimeDir, policyService, now})`，异步返回 Runtime。
- Runtime：`bootstrap`、`query`、`listTasks`、`updateTask`、`listSkills`、`updateSkill`、`testSkill`、`listTools`、`updateTool`、`listLogs`。
- `app/server.mjs`：`createServer(options)` 返回未监听的 `http.Server`（同时挂载 `runtime`、`server` 自身与 `publicDir`）；`startServer(options)` 监听并返回 `{server, runtime, host, port, url}`。
- `app/domain/tasks.mjs`：`TaskService`、`shanghaiDateOnly`。

## 策略

- `mode` 固定为 `offline-rule`，不发起外部模型请求。
- 制度能力通过依赖注入：`policyService.retrieve(question,{top_k:3})` 或 `policyService.answer(question)`，输出 `{answer,citations,coverage,risk,disclaimer}` 风格对象。
- 未注入或 `app/domain/policy.mjs`、`app/policy.mjs` 尚不存在时，制度调用返回受控 `503 POLICY_UNAVAILABLE`，不会创建假的 policy 模块。
- `app/server.mjs` 启动时会动态探测上述模块的 `createPolicyService` 或 `PolicyService`；集成时把实现放入对应路径即可，`/api/health` 的 `policy_integrated` 会反映状态。
- Planner 只选择 enabled 且依赖 Tool 均 enabled 的能力；Executor 每步执行前再次校验白名单与 enabled。
- 风险审核 Skill 是必经最后一步；禁用时查询受控 `503`。审核不通过最多修订一次并复审，仍失败则转人工，不返回未经审核的答案。
- 任务状态、会话和审计日志保存在 `runtimeDir`；任务与配置写入使用串行读改写队列，重启可恢复。
- 审计日志与最近 Skill 测试统一使用 `redactValue`，不保存手机号、密钥等敏感值；HTTP 错误与响应不返回内部文件路径。
- 静态文件只从 `public/` 读取；缺失时 `GET /` 返回受控占位 HTML。写请求校验 Origin，无 Origin 的本机 CLI 请求允许。

## HTTP

- `GET /api/health`
- `GET /api/bootstrap`
- `GET /api/tasks?employee_id=E001`
- `POST /api/tasks/:task_id`
- `GET /api/skills`；`PATCH /api/skills/:id`；`POST /api/skills/:id/test`
- `GET /api/tools`；`PATCH /api/tools/:id`
- `POST /api/query`
- `GET /api/logs`

错误统一为 `{error:{code,message,details?}}`。

## 测试

```bash
node --test tests/runtime.test.mjs
```

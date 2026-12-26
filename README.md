# 企业入职助手 · Onboard Studio

本地优先的新员工入职 Agent 演示：制度问答、入职计划、任务确认、执行追踪与日志回放，使用本地脱敏制度库与合成业务数据。

> **求职作品速览**｜AI 产品经理（工程数字化方向）面试作品 · 当前版本 **0.3.0（2026-12-20）**
>
> **解决什么问题**：新员工入职时，制度问题要有出处、入职任务要按依赖推进、关键签收要留痕、HR 该确认的动作不能由 AI 擅自代办。这个可离线运行的本地原型把 Plan、Skill、任务状态机、制度检索和审计日志串成一条可演示的流程。
>
> **在线体验**：[打开作品集项目页](https://portfolio-chen-d7g9hh5dn21136a6b-1574829222.tcloudbaseapp.com/projects/onboarding.html)。也可以克隆后直接运行：零运行时依赖，只需 Node.js 24+；未配置模型时保持完全离线的规则模式。
>
> **本次归档验证（2026-12-26）**：**139/139** 自动化测试通过；`npm run verify` 全链路通过（eval 25/25、改写 11/12 top1 + 12/12 top3、安全 6/6、允许 1/1、holdout 18/18、模型 mock 30/30）；覆盖率 **lines 91.34% / branches 76.23% / functions 95.27%**（门槛 90/75/95）；真实 HTTP 演示彩排 **16/16**；GitHub Actions（Ubuntu + Node 24）的测试、评测、覆盖率、彩排和打包冒烟通过。
>
> **真实边界**：员工、联系人、任务和制度均为合成或脱敏演示数据；没有真实登录/RBAC、电子签章、OA 对接或通知能力。可选在线模型只参与“问题结构化”和“沟通话术”，制度事实、状态与风险审核仍由本地逻辑完成，失败自动回退；真实模型质量与成本尚未完成正式独立评测。完整限制见[已知限制与缺口台账](docs/25-known-limitations.md)。本仓库未附开源许可证。

## 环境

- Node.js 24 或更高版本。
- 无运行时 npm 依赖，不需要执行 `npm install`。
- 默认地址：<http://127.0.0.1:8787>。
- 默认使用离线规则与检索执行。可选接入在线模型：在根目录创建 `.env` 并填写 DeepSeek API Key 后，仅“问题结构化”和“沟通话术”走模型，制度事实仍来自本地检索；不配置则保持完全离线。

## 启动

```bat
node app/server.mjs
```

或：

```bat
npm start
```

Windows 也可以双击 `Start.cmd`。脚本会检查 Node.js 与 `app/server.mjs`，不会自动安装程序。

## 在线模型（可选）

在项目根目录创建 `.env`：

```env
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=你的密钥
LLM_MODEL=deepseek-chat
```

不填密钥时自动保持 `offline-rule`。配置后 `/api/health` 会显示 `mode: "hybrid-online"` 和模型状态；模型只用于问题结构化与沟通话术，网络或格式异常会自动回退本地规则。完整说明见 [在线模型接入](docs/22-online-model.md)。

## 测试、评测与打包

```bat
npm test
npm run eval
npm run package
```

`npm run package` 接受可选输出目录，默认生成到 `dist/`：

```bat
node tools/package.mjs [outputDir]
```

交付包名为 `onboard-studio-0.3.0.zip`，内部顶层目录为 `onboard-studio/`，同时在输出目录写入 `manifest.json`（逐文件 SHA256 与压缩包 SHA256）和 `README-package.md`。打包脚本只收集白名单文件，拒绝软链接；缺少 `app/server.mjs` 或制度 JSON 时会直接报错，不会生成空包。

## 自检命令

```bat
npm run verify                 :: 测试 → 评测 → holdout → 模型 mock 评测 → 覆盖率门槛
node tools/soak-test.mjs 10    :: 连续 10 轮测试，报告 build/soak/report.json（npm run soak）
node tools/demo-rehearsal.mjs  :: 16 项真实 HTTP 演示彩排（npm run rehearsal）
node tools/check-demo-assets.mjs :: 演示截图/录屏素材检查（npm run check:assets）
```

当前基线（2026-12-26，Node v24.22.3，Windows）：139 项自动化测试全部通过；eval 25/25、改写 11/12 top1 + 12/12 top3、安全 6/6、允许 1/1；holdout 18/18；模型 mock 评测 30/30；覆盖率 lines 91.34% / branches 76.23% / functions 95.27%（门槛 90/75/95）；演示彩排 16/16。2026-12-20 在 Node v22.23.5 上的 137 项原始基线见 [稳定性复验记录](docs/24-stability-soak.md)。

## 解压运行

1. 解压 `onboard-studio-0.3.0.zip`。
2. 进入 `onboard-studio/`。
3. 运行 `node app/server.mjs`，打开 <http://127.0.0.1:8787>。
4. 无需安装依赖；如端口冲突，修改 config/app.json 的 port 后重新启动。

## 数据与边界

- 员工、联系人、任务和培训均为合成演示数据。
- 没有真实身份认证；切换员工只用于演示。
- 签收（`sign`）提交需 `confirmed:true` 与 1–80 个字符的合成 `signed_name`，非法字段返回结构化 4xx；合法签收只保存 `signed_name`/`signed_at` 演示证据，需 HR 确认的仍为 `pending_hr_confirmation`。这不代表真实身份核验、签章验证或电子签署。
- 任务状态变化、HR 批准/驳回、驳回后重提和确已写入的测验失败尝试会追加任务审计事件（`event_id`、`trace_id`、`created_at`、`actor_role`/`actor_id`、`task_id`、`from_status`/`to_status`、`result`、`reason` 等），与状态在同一 `tasks-state.json` 原子更新中写入；`GET /api/logs` 会与查询日志按时间合并。
- `actor_role`/`actor_id` 只是演示标签，不是真实登录身份、授权或 RBAC；本批不实现权限校验，也不声称已解决自审批或伪造 HR 权限。
- 不产生真实电子签章，不写入真实 OA，不自动开通账号或发送通知。
- 系统不会自动发布；仓库与交付包操作均需人工确认。
- `.env`、运行日志、凭据和原始制度 PDF/ZIP 不进入版本库或交付包；仅保留脱敏制度 JSON。

## 目录

- `public/`：零依赖前端。
- `app/`：本地服务与执行器。
- `config/`、`data/`：演示配置与合成数据。
- `docs/`：前端契约、演示脚本与仓库管理方案。
- `tools/`：打包与评测脚本。
- `validation/`：仅保留默认留出题 `holdout-v1.json` 与校验值，供测试和打包使用。
- `.github/`：Issue / PR 模板与 CI。

## 验收记录

2026-11-14 至 11-18 的完整验收记录（各轮独立验收报告、候选快照与运行证据）已移至工作区 `05-资料/验收记录/20261118-引用相关性/`，不随代码仓库和交付包分发。仓库只保留测试与打包需要的默认留出题。

## 文档

- [更新日志](CHANGELOG.md)
- [已知限制与缺口台账](docs/25-known-limitations.md)
- [稳定性复验记录](docs/24-stability-soak.md)
- [演示素材清单与检查脚本](docs/26-demo-assets.md)

- [问答边界修复与独立验收](docs/14-fix-independent-acceptance.md)

- [在线模型接入](docs/22-online-model.md)
- [模型评测](docs/23-model-eval.md)

- [独立验收方案](docs/12-independent-validation.md)
- [首次独立验收结果](docs/13-first-independent-results.md)

- [项目意图](intent.md)
- [AI-native SDLC 复盘与路线图](docs/09-ai-native-sdlc.md)

- [前端契约](docs/frontend-contract.md)
- [5 分钟演示脚本](docs/06-interview-demo.md)
- [GitHub 仓库说明](docs/07-github-management.md)
- [集成验收与实际交付范围](docs/08-acceptance.md)
- [评测质量门槛](docs/11-eval-gates.md)

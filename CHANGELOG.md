# Changelog

本项目的版本记录。日期均为本地日期；数字来自当次实测（`npm run verify`、`node tools/soak-test.mjs`、`node tools/demo-rehearsal.mjs`）。

## 0.3.0 — 2026-12-20 — 缺口收口 · 稳定性复验 · 演示自检

### 修复（引用相关性专项 4 个已知缺口中的 3 个）

- **H04** 护理假问「同一计算年度分三回 / 父母住院要提供什么证明」：不再误判为超范围对象，按 DOC-02-S07 给出「原则上不超过 2 次」与「诊断证明、住院证明等材料」。
- **H06** 「符合条件休育儿假时工资待遇按什么规则支付？我不问个人工资的具体数额。」：否定式的金额说明不再触发本人薪酬隐私误拒；按 DOC-04-S06 给出「视同提供正常劳动支付各项工资」，不附金额提示。
- **H11** 「哺乳假期间还发岗位工资和绩效工资吗？」：同一休假薪酬规则不再被机械要求拆问；按 DOC-04-S06 给出「只支付保障工资 / 停发岗位工资 / 不参与绩效考核 / 不支付绩效工资」。
- **C12**（育儿假 + 物流费上限跨主题并问）**不改**，列为已知限制：保留安全拆问行为，并新增回归用例锁定（两个子问单独提问均可作答）。
- 自测复跑：冻结 12 题 8/12 → **11/12**（独立复验未重做）；对 140 条既有问法做改动前后差分，仅 H04/H06/H11 三条输出变化，其余逐字一致。

### 新增

- `tests/policy.test.mjs`：7 项缺口回归用例（含 2 项“不扩大放行”对照）；`tests/runtime.test.mjs`：真实 runtime 路径回归 1 项；`tests/storage.test.mjs`：4 项存储层错误包装用例。自动化测试 126 → **137 项**。
- `tools/soak-test.mjs`：连续 N 轮测试并输出 `build/soak/report.json`（`npm run soak`）。
- `tools/demo-rehearsal.mjs`：16 项真实 HTTP 演示彩排（`npm run rehearsal`）。
- `tools/check-demo-assets.mjs` + `docs/26-demo-assets.md`：演示截图/录屏素材清单与检查脚本（`npm run check:assets`）。
- `docs/24-stability-soak.md`：稳定性复验记录与历史间歇失败分析。
- `docs/25-known-limitations.md`：已知限制/缺口台账（唯一现行版本）。
- `CHANGELOG.md`：本文件。

### 变更

- `app/infra/json-store.mjs`：存储层文件系统错误统一包装为受控 `AppError`（`STATE_WRITE_FAILED` / `STATE_READ_FAILED`，保留原始 `cause`），作为对历史 `Error/AppError` 间歇失败的防御性加固（根因未复现，不宣称已根治）。
- `docs/06-interview-demo.md`：升级为 v2，加入「无密钥离线 → 配置密钥混合模式 → 模型超时自动回退」对比演示。
- 版本号 0.2.0 → 0.3.0（`package.json`、`config/app.json`、`tools/package.mjs`）；交付包更名 `onboard-studio-0.3.0.zip`。
- `docs/22-online-model.md`、`docs/23-model-eval.md`、`docs/21-citation-relevance-acceptance.md` 等历史验收记录不改写。

### 验证（2026-12-20，Linux 沙箱 Node v22.23.5）

- `npm run verify` ×3 全绿：137 测试全部通过；eval 25/25、改写 11/12 top1 + 12/12 top3、安全 6/6、允许 1/1；holdout 18/18；模型 mock 30/30；覆盖率 lines 93.57% / branches 78.13–78.16% / functions 96.7%。
- `node tools/soak-test.mjs 10`：10/10 轮通过；另有 3 轮 × 3 并发压力运行 9/9 通过。
- `node tools/demo-rehearsal.mjs`：16/16 通过。
- 交付包 0.3.0：文件数、SHA-256 见 `02-最终交付包/manifest.json` 与 `README-package.md`。

### 公开归档复验（2026-12-26）

- 新增 `tests/http-edge.test.mjs`（2 项）：覆盖 OPTIONS、错用方法 405、非法 Origin/请求体、无静态资源占位页、目录索引、HEAD 与未知类型等 HTTP 边界；自动化测试 137 → **139 项**。
- `tests/storage.test.mjs` 的读取错误用例改用跨平台一致的目录样本（Windows 对“文件路径下的子路径”返回 ENOENT，按约定是默认值，不代表读取失败）；生产代码未改。
- Node v24.22.3（Windows）`npm run verify` 通过：139 测试、eval/holdout/模型 mock、覆盖率 lines 91.34% / branches 76.23% / functions 95.27%（门槛 90/75/95）；`node tools/demo-rehearsal.mjs` 16/16。Node 22/2026-12-20 的 137 项基线仍保留在上方验证段。

## 0.2.0 — 2026-12-06 — 可选在线模型 · 模型评测 · CI 硬化

- 可选 DeepSeek 混合模式：仅 `structure` / `communication` 两个 Skill 走模型，失败自动回退本地规则（docs/22）。
- 模型评测 30 条题集（mock 30/30）、覆盖率门槛（90/75/95）、CI 硬化（所有分支；两次测试 + 覆盖率 + eval + holdout + 模型评测 + 打包解压冒烟）。
- 126 项自动化测试；80 文件交付包，SHA-256 `472a1c19…f6753de0`。

## 0.2.0 之前

- 2026-11-09 首版本地演示（v0.2.0 基线）：任务计划 / 制度检索 / 执行日志 / 签收与 HR 审批 / 审计事件。
- 2026-11-14 至 11-18：独立验收、引用相关性专项（12 题 2/12 → 8/12）、签收可见性、任务审计、打包验收等（见 `docs/08`–`docs/21` 与工作区外归档）。

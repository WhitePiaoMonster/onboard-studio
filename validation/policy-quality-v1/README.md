# 问答质量候选验证证据

本目录保留2026-11-16至17的失败历史及最终组合r4独立验收。r1/r2/r3没有合入；r4本批通过后，经过独立UI和真实打包验证的13个文件已同步主目录，HEAD仍为8a695d1，尚未提交。

- `acceptance-plan.json`：16条独立对照，实施前冻结；后续只向执行者发送失败题。
- `candidate-hashes.json`、`r2-candidate-hashes.json`：两轮105文件候选manifest。
- `r1-results.json`、`r2-results.json`：逐题语义、对照与HTTP验证结果。
- `r1-review.md`、`r2-review.md`：独立决策与测量限制。
- `r1-failures-for-executor.json`、`r2-failures-for-executor.json`：只包含当轮失败题的派工材料。
- 测试输出和evaluate报告：明确区分自动测试通过与答案内容验收。
- `r3-*`、`r4-*`：保留新误拒及其修复，r4为16/16追加对照、9/9真实HTTP、95/95自动测试通过，旧36题契约差异仍保留。

独立性是同平台角色隔离，不代表外部机构认证。原36题及原始22/36、18/36报告保留在 `../multidim-v1/`。不要用放宽原题预期、将fail_closed改成passed:true、或仅有fake测试来宣布真实链路修复。

r2b任务曾遭遇DeepSeek QUOTA，已核对没有新增文件差异；用户恢复配额后继续，未切换执行者。详见 `../../docs/16-policy-quality-progress.md`。本目录材料尚未追加提交。

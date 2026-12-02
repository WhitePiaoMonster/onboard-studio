# 多维独立测试证据

测试对象是本地检查点 `8a695d1efdf680f0669b26ef6536609d5bd06498`（2026-11-15）。本轮没有修改产品实现、制度库、原始配置或原始运行数据。测试结果尚未提交或推送。

两名未参与实现的独立 AI agent 分别设计问答题集和 API 场景；另一名未参与实现的 agent 逐题核对答案语义。这里的独立性是同平台角色隔离，不是外部机构或其他厂商认证。问答设计阶段不读取算法、旧题或旧结果；API 计划在读取接口实现前冻结。

- `questions.json`：36题，6维各6题；包含事实依据、必需语义、禁止断言。SHA256 见 `questions.sha256`。
- `execution-fixture.json`：仅移除现有 runner 不接受的注释字段，保留所有题面、ID和原始预期。
- `questions-report.json`：首次程序结果22/36；评价引用、检索和coverage，不代表语义完整度。
- `test-design-caveats.md`：题集作者复核3道多意图题的加严要求、4道blocked枚举差异。原始成绩不改，不计算事后加回分数。
- `semantic-review.*`：另一名独立agent的逐题语义复核，全部冻结要求齐全18/36；这是独立口径，不是对22/36的修正。
- `api-plan.json`：冻结14个API场景；SHA256记录在API报告中。
- `api-report.json`：最终实测完整请求与响应，仅含合成员工和测试输入；不包含隔离运行时目录。输入中的手机样例为合成脱敏测试标记。
- `api-summary.json` / `api-review.md`：11通过、3目标缺口，以及实际HTTP证据索引。
- `baseline-tests.json`：负责人重跑既有59项测试的结果，区别于新增独立测试。
- `manifest.json`：上述证据文件的哈希与测试对象。

API首次实际执行为11/14；随后纠正API05的测试员工绑定（E003改回冻结指定的E002）并补齐五种任务类型后重跑，仍为11/14。当前完整API原始响应保存的是最终运行；早期逐请求响应没有另存，首次汇总可追溯至本次执行记录，不能声称当前raw是首次逐请求快照。

在仓库根目录复跑问答，输出写到build，不覆盖首次报告：

```powershell
node tools/validate-holdout.mjs --cases validation/multidim-v1/execution-fixture.json --report build/multidim-v1-rerun.json
```

预期退出1，因为冻结样本存在失败。这不应通过修改原题或放宽预期消除。

复跑API（随机本机端口、隔离配置与运行时）：

```powershell
New-Item -ItemType Directory -Path .verification/multidim-v1 -Force
Copy-Item validation/multidim-v1/api-plan.json .verification/multidim-v1/api-plan.json
node validation/multidim-v1/api-runner.mjs
```

API runner 是测试agent原始脚本，结果写入 `.verification/multidim-v1`；它会继续执行失败用例而不以失败数设置退出码，必须检查报告中的summary。请勿只根据进程退出0认定通过。脚本中环境说明描述本轮沙箱阻断后的授权回环重跑，未来执行应以实际运行环境为准。本轮不含浏览器真人走查、负载测试、生产认证验收或远端CI验证。

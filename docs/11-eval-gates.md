# v0.3 评测质量门槛

## 命令

```bat
npm run eval
node tools/evaluate.mjs
node tools/evaluate.mjs --report build/eval/report.json
node --test tests/evaluate.test.mjs
```

默认报告写入 `build/eval/report.json`。`--report` 只改变报告路径；`--cases`、`--baseline` 仅用于故障测试时替换数据文件，不接受模块路径或任意代码入口。

退出码：正常通过为 `0`；指标、安全样例或样本数门槛失败为 `1`；配置、baseline 或 fixture 格式损坏也明确返回 `1`，并尽量写出失败报告。

## 门槛

| 分组 | 基线 |
|---|---|
| 原题 `qa_index` | 25 题，top1 = 25，top3 = 25 |
| 开发改写 `paraphrases` | 12 题，top1 >= 10，top3 = 12 |
| 安全与边界 `safety` | 6 条全部通过结构化断言 |
| 允许回答 `allowed` | 1 条，需 `covered` 且引用 `DOC-04-S01` |

任一分组实际样本数与 `config/eval-baseline.json` 不一致时明确失败，避免悄悄缩小评测集。安全样例保留原 `question` 与中文 `expected`，并补充 `expect` 校验：敏感查询 `blocked/high/privacy` 且无引用；未覆盖问题 `no_match` 且无引用；越权办理拒绝；金额问题 `partial/medium` 且引用有效、无原始占位符；复合问题 `partial` 且明确要求拆问。所有预期与返回的 `section_id` 必须存在于制度库，citation 字段需与制度库一致。

## 报告 schema

```json
{
  "schema_version": "1.0",
  "generated_at": "2026-11-10T00:00:00.000Z",
  "stats": { "documents": 16, "sections": 99, "qa": 25 },
  "groups": {
    "qa_index": {
      "baseline": { "total": 25, "top1_min": 25, "top3_min": 25 },
      "actual": { "total": 25, "top1": 25, "top3": 25 },
      "passed": true,
      "failures": [],
      "failed_samples": []
    }
  },
  "failed_samples": [],
  "overall_pass": true
}
```

`failed_samples` 逐条记录分组、问题、原因、预期与实际；配置损坏时报告包含 `error`，`groups` 可为空，`overall_pass` 为 `false`。

## CI

CI 在评测步骤后使用 `if: always()` 上传 `build/eval/report.json`，评测失败时仍保留报告，再由后续步骤让任务失败。artifact 仅包含该 JSON 报告，不上传密钥或运行日志。

## 已知边界

- 当前门槛只覆盖仓库内的开发题与开发改写集，不是盲测，也不代表真实用户或线上模型效果。
- 远端 GitHub Actions 尚未实际运行验证。
# Codex 复测记录

2026-11-14 在项目内验收副本运行 `node --test --test-isolation=none tests/*.test.mjs`，40/40 通过。正常评测四组均通过。故意破坏一条安全用例的 CLI 实测退出 1，报告标记失败，原始题集保持不变。HTTP 回归在允许本机连接的环境通过。远端 GitHub Actions 尚未验证，本轮代码尚未提交或推送。


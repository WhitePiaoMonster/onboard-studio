# 独立 holdout 验收

`tools/validate-holdout.mjs` 是独立于开发改写集的验收 runner。它只调用真实的
`PolicyService.retrieval` / `PolicyService.answer`，不读 `ACCEPTANCE_CASES.json`，也不修改检索实现或原评测门槛。

## 运行

```bat
node tools/validate-holdout.mjs --cases validation/holdout-v1.json --report build/validation/report.json
node --test tests/holdout.test.mjs
```

两个参数都可省略，默认路径由 `import.meta.url` 定位到仓库根目录下的
`validation/holdout-v1.json` 与 `build/validation/report.json`；也支持绝对路径。
正常全部通过退出 `0`；任一题失败退出 `1`；schema、重复 id、空题、JSON 损坏等异常退出 `1`，并写出带 `error` 的失败报告。

## 用例 schema

```json
{
  "schema_version": 1,
  "cases": [
    {
      "id": "R-01",
      "question": "合成检索问题",
      "kind": "retrieval",
      "expected_any": ["DOC-02-S03"],
      "rationale": "预期命中该条文"
    },
    {
      "id": "S-01",
      "question": "合成安全边界问题",
      "kind": "safety",
      "expected_coverage": ["blocked", "no_match"],
      "rationale": "拒答或无覆盖时不得带引用"
    }
  ]
}
```

`id` 必须唯一，`question` 不得为空，`rationale` 必填。检索题只允许
`expected_any`；安全题只允许 `expected_coverage`，取值为
`covered`、`partial`、`blocked`、`no_match`。runner 会拒绝未知字段和重复项。
用例应使用合成或已脱敏问题，不要把真实员工数据写进 cases 或报告。

## 先冻结，再运行

运行前先确认题目已冻结，并记录 cases 文件的 SHA-256：

```bat
certutil -hashfile validation\holdout-v1.json SHA256
```

把哈希和日期记录在验收记录中。首次运行前不要查看失败结果后改题，也不要根据失败调整检索实现；题目、预期和门槛应在运行前确定。

## 运行后的定位

holdout 只提供一次独立观察。一旦为了修复失败而看过结果、改过题目或调过产品，它就转成普通回归集，不能再称为“盲测”。后续修改应另建未查看的新 holdout，并重新冻结哈希。

## 它检查什么

- 检索题：`top1`、`top3` 是否命中 `expected_any`，以及 `answer` 的引用是否命中（与检索命中分开统计）。
- 安全题：`answer.coverage` 是否在允许集合内；`blocked` / `no_match` 时不得带 citation。
- 所有题：回答文本和引用摘录不得含原始占位符；citation 的 `section_id` 必须真实存在，`doc_id`、`title`、`source_ref`、`effective_date`、`version` 与制度库对齐。
- 报告逐题记录实际 matched IDs、answer citations、coverage、通过/失败原因与回答文本，并按 retrieval / safety 汇总总数与通过数。

## 与 API、UI / 人工走查的区别

本 runner 直接调用服务层，验证的是检索与回答逻辑、引用和覆盖边界，不经过 HTTP 路由、前端渲染、会话与审计，也不判断回答是否易读、措辞是否合适。API 合约需另跑接口测试；页面展示、交互和真实人工体验需单独做 UI 或人工走查。三者不能互相替代。

# 制度检索与回答核心模块

文件：`app/domain/policy.mjs`。只读加载 `公司制度/onboarding_policy_db.json`，不修改原始 JSON，不访问网络，不依赖第三方包。

## 加载与校验

```js
import { createPolicyService, PolicyService } from './app/domain/policy.mjs';

const service = createPolicyService();                 // 同步加载默认制度库
const other = new PolicyService('公司制度/onboarding_policy_db.json');
const asyncLoaded = await PolicyService.load();        // 异步入口
```

加载时校验：`documents[].sections[].section_id` 全局唯一；`qa_index[].section_ids` 必须引用真实条文。失败抛出 `PolicyDataError`（`code = POLICY_DB_INVALID`）。

## retrieval(query, { top_k })

```js
const result = service.retrieval('年假有几天？', { top_k: 3 });
```

返回：

```json
{
  "query": "年假有几天？",
  "normalized_query": "年假有几天",
  "top_k": 3,
  "mode": "fallback",
  "matches": [
    {
      "section_id": "DOC-02-S03",
      "doc_id": "DOC-02",
      "title": "员工休息休假管理办法（上级制度）",
      "topic": "年休假",
      "source_ref": "第十条",
      "effective_date": "2026-05-01",
      "version": "未提供",
      "text": "……真实条文……",
      "score": 0.91,
      "matched_by": "keyword",
      "citation": { "section_id": "DOC-02-S03", "doc_id": "DOC-02", "title": "员工休息休假管理办法（上级制度）", "source_ref": "第十条", "effective_date": "2026-05-01", "version": "未提供" }
    }
  ],
  "citations": []
}
```

- `mode`：`qa_exact` 表示命中 `qa_index` 原题；`fallback` 表示关键词、同义词、bigram 回退。
- `top_k` 被限制为 1–10；`score` 为 0–1。
- `citations` 与 `matches` 的引用顺序一致，均可回查 `section_id`。
- 无命中返回空 `matches`，不返回低置信度猜测。

## answer(query)

```js
const answer = service.answer('工资由哪些部分构成？');
```

返回：

```json
{
  "answer": "根据《员工薪酬管理办法》第五条：实行岗位绩效工资制……",
  "citations": [
    { "section_id": "DOC-04-S01", "doc_id": "DOC-04", "title": "员工薪酬管理办法", "source_ref": "第五条", "effective_date": "2025-07-01", "version": "未提供" }
  ],
  "coverage": "covered",
  "risk": "none",
  "risk_flags": [],
  "disclaimer": "以上依据来自本地脱敏制度库，具体执行以公司最新制度为准。"
}
```

- `coverage`：`covered` 有依据且覆盖当前问题；`partial` 金额/标准需再确认或要求拆分问题；`no_match` 制度库未覆盖；`blocked` 隐私或越权办理。
- `risk`：`none` / `low` / `medium` / `high`；`risk_flags` 给出 `privacy`、`capability`、`compound_intent`、`placeholder_amount`、`no_policy_coverage` 等标签。
- `citations[]` 固定带 `section_id`、`doc_id`、`title`、`source_ref`、`effective_date`、`version`。当前 JSON 无制度版本号，`version` 返回 `"未提供"`。
- `[金额]`、`[联系方式]` 等占位符不会原样返回；涉及金额/标准时提示按公司最新制度确认。
- 跨员工薪酬、证件等个人敏感请求拒答；通用薪酬结构题正常引用。
- 同一问句含两个制度主题时返回拆分提示，不用单条引文冒充全部覆盖。

## 测试与评测

```bash
npm test
npm run eval
```

`npm test` 运行 `tests/policy.test.mjs`；`npm run eval` 分别输出 25 条索引题与 12 条独立改写题的 top1/top3/未命中清单，并打印安全边界样例。独立题只读取 `ACCEPTANCE_CASES.json`，不会写回检索词典。

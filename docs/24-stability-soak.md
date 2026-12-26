# 稳定性复验记录（间歇失败跟踪与防御性加固）

日期：2026-12-20。对应冲刺计划 ⏳3「连续 3 次测试抓间歇失败，并记录根因」。

## 结论（先说结果）

- 本次共完成 **22 轮全量测试 + 3 轮 `npm run verify` 全链路**，**0 失败**；另有 9 次三并发并行压力运行（3 轮 × 3 并发），**0 失败**。
- 历史那一次 `Error / AppError` 间歇异常**仍未复现**。历史上没有留下 root cause 证据，本次也**不宣称已定位根因**。
- 根据历史失败栈做了代码路径分析，最可疑的是**存储层文件系统瞬时错误以裸 `Error` 穿透**（Windows 上 open/rename 被占用等），已做**防御性加固**：存储层统一包装为受控 `AppError`（`STATE_WRITE_FAILED` / `STATE_READ_FAILED`，保留原始 `cause`），并补 4 项回归测试。
- 新增 `tools/soak-test.mjs`：一条命令连续跑 N 轮并输出机器可读报告（`build/soak/report.json`）。

## 历史失败的唯一证据

来自验收归档 `task-audit-v1/r1-owner-tests.txt`（2026-11-15 前后，候选 `candidate-task-audit-v1-r1`）：

```
✖ 任务依赖、员工隔离、测验、合规 HR 与幂等 (102.7ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  + 'Error'
  - 'AppError'
      at Object.<anonymous> (.../tests/runtime.test.mjs:59:12)   ← 辅助函数 assertAppError
      at ... (tests/runtime.test.mjs:190:3)
```

- 第 59 行是辅助函数 `assertAppError` 里的 `assert.equal(error.name, 'AppError')`。
- 第 190 行是：`await assert.rejects(runtime.updateTask('E002', 'D1-05', { employee_id: 'E002', action: 'reject' }), assertAppError(e => e.code === 'REASON_REQUIRED'))`。
- 即：**该次调用抛出了一个 name 为 `Error` 的普通错误，而不是代码里 `fail(400,'REASON_REQUIRED',…)` 构造的 `AppError`**。后续多轮全测未再出现（历史记录原文：`旧签收测试 Error/AppError 异常本次未重现 … 根因仍未确定，不宣称已根治`）。

## 代码路径分析（为什么怀疑存储层）

1. `updateTask` 该分支走到 `hrActionInStore()`：缺少驳回原因时先设置 `result = { error: fail(400, 'REASON_REQUIRED', …) }`，随后 `store.update()` 在抛出该 `AppError` 之前，会先执行 `atomicWriteJson(this.filePath, draft)`（`app/infra/json-store.mjs`）。
2. `atomicWriteJson` 的 `mkdir / open / writeFile / sync / close / rename` 任何一步失败都会抛出**普通 `Error`**（带 `code` 如 `EPERM/EBUSY/ENOTDIR`）；`store.update()` 没有捕获，于是这个 `Error` 取代了原本的 `AppError` 冒到断言处。
3. Windows 上 `rename()` 覆盖目标文件时被其他进程（杀毒、索引）短暂占用会瞬时失败；这与「偶发、不可复现、只在 Windows 出现」的特征吻合。
4. 全仓库 `app/` 内没有任何 `throw new Error` / `throw Error`；其余抛错均走 `AppError`。所以非 `AppError` 只能来自 Node 内置 API（文件系统、结构化克隆等）。

**证据强度声明**：以上是「最可能路径」的推断，不是被复现证实的根因。

## 防御性加固（本次代码改动）

`app/infra/json-store.mjs`：

- `atomicWriteJson` 的整个写入流程包在 `try/catch` 中，失败抛出 `AppError(500, 'STATE_WRITE_FAILED', '写入本地状态文件失败，请稍后重试。', { file, cause })`。
- `readJsonFile` 的非 `ENOENT`、非 `SyntaxError` 错误同样包装为 `AppError(500, 'STATE_READ_FAILED', …, { file, cause })`。
- `JSON_PARSE_ERROR`、`STATE_INVALID`、`STATE_SCHEMA_UNSUPPORTED` 等既有错误码与行为不变。

新增 `tests/storage.test.mjs`（4 项）：

| 用例 | 断言 |
| --- | --- |
| 正常原子写入后可读回 | 内容一致 |
| `readJsonFile` 缺文件走 fallback / 坏 JSON 仍是 `JSON_PARSE_ERROR` | 行为不变 |
| `atomicWriteJson` 遇到文件系统错误 | 抛 `AppError`，`name === 'AppError'`、`status === 500`、`code === 'STATE_WRITE_FAILED'`，`details.cause` 非空 |
| `readJsonFile` 遇到文件系统错误 | 抛 `AppError`，`code === 'STATE_READ_FAILED'` |

效果：即便未来再遇到同类瞬时文件系统错误，调用方与 HTTP 层拿到的也会是**受控的 AppError**（可重试、可定位、不会再呈现为「期望 AppError 实际 Error」）。

## 复验记录（2026-12-20）

环境：Linux 沙箱，Node **v22.23.5**（项目声明 Node ≥ 24；CI 为 ubuntu-latest + Node 24，**本次沙箱与 CI 的 Node 主版本不同**，结论仅限该环境与本次代码版本）。

| 批次 | 命令 | 轮次 | 结果 |
| --- | --- | --- | --- |
| 改动前基线 | `node --test tests/*.test.mjs` | 10 | 126/126 通过 ×10 |
| 改动前基线 | `npm run verify` | 3 | 全链路通过 ×3（126 测试、eval、holdout、模型 mock 评测、覆盖率） |
| 改动后（修复 3 缺口 + 存储加固 + 7+4 项新测试） | `node tools/soak-test.mjs 10` | 10 | 137/137 通过 ×10，报告 `build/soak/report.json` |
| 改动后 | `npm run verify` | 3 | 全链路通过 ×3；覆盖率 lines 93.57% / branches 78.13–78.16% / functions 96.7%（门槛 90/75/95） |
| 改动后并行压力 | 3 并发 × `node --test` | 3 轮 × 3 并发 = 9 | 137/137 通过 ×9 |

### 2026-12-26 归档复验（Node 24）

在 Windows + Node v24.22.3 重跑：新增 `tests/http-edge.test.mjs` 2 项后 **139/139** 通过；`npm run verify` 全链路通过（eval 25/25、改写 top1 11/12 + top3 12/12、安全 6/6、holdout 18/18、模型 mock 30/30）；覆盖率 **lines 91.34% / branches 76.23% / functions 95.27%**，达到原 90/75/95 门槛；`node tools/demo-rehearsal.mjs` 16/16。Node 24 的分支/函数统计口径比 2026-12-20 的 Node v22.23.5 更细，137 项旧基线在该口径下覆盖率不足，因此补的是 HTTP 行为测试而不是降低门槛。本次验证的原始日志保留在开发工作区（不入库）。

并行压力是同时起 3 个 `node --test` 进程（2 vCPU 沙箱），用来模拟高负载下的调度抖动；历史异常属于「偶发、低概率」，多轮全过只能说明**本次没有再出现**，不能证明已根治。

## 怎么复跑

```powershell
cd 03-源代码\onboard-studio
node tools/soak-test.mjs 10      # 连续 10 轮测试，报告写入 build/soak/report.json
npm run verify                   # 全链路：test → eval → holdout → eval:model → coverage
```

CI（`.github/workflows/ci.yml`）已在所有分支和 PR 上连续跑两次 `npm test` + 一次覆盖率（共 3 次），再加上 `npm run eval`、`validate-holdout`、`eval:model`、打包与解压冒烟。

## 未决与下一步

- 若再次复现，请保留完整 stdout、`tests/runtime.test.mjs:59` 的 `error.code` / `error.stack`，以及当时 Windows 事件日志（磁盘/Defender）。
- 可选：给 `atomicWriteJson` 增加一次短暂重试（对 `EPERM/EBUSY/EACCES`），本次未做，避免改变写入语义。

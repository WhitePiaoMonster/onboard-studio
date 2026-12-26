# GitHub 仓库说明

更新日期：2026-12-26。这里记录当前状态与持续门禁；历史上的“待执行方案”已由本次公开归档替代。

## 仓库

- 地址：<https://github.com/WhitePiaoMonster/onboard-studio>
- 定位：AI 产品经理（工程数字化方向）求职作品，**公开源码展示**。
- 默认分支：`main`；当前版本：**0.3.0**；版本标签 / Release：`v0.3.0`。
- 许可证：未附开源许可证，作品保留所有权利。
- 在线体验：见根 [README](../README.md) 的作品集链接；演示网站不在本仓库的自动部署范围内。

## 当前验证状态

- 2026-12-26 归档复验（Node v24.22.3，Windows）：**139/139** 自动化测试通过；`npm run verify` 全链路通过（eval 25/25、改写 11/12 top1 + 12/12 top3、安全 6/6、允许 1/1、holdout 18/18、模型 mock 30/30）；覆盖率 **lines 91.34% / branches 76.23% / functions 95.27%**（门槛 90/75/95）；`node tools/demo-rehearsal.mjs` **16/16**。
- GitHub Actions（`.github/workflows/ci.yml`，Ubuntu + Node 24）：两次测试、评测、holdout、模型 mock、覆盖率门槛、真实 HTTP 彩排、打包与解压冒烟全部通过。
- 2026-12-20 在 Linux / Node v22.23.5 上的 137 项历史基线见 [稳定性复验记录](24-stability-soak.md) 与 [更新日志](../CHANGELOG.md)。Node 24 的统计口径不同，本次通过补 HTTP 边界测试达到原门槛，没有降低门槛。

## 日常验证

```bat
npm test
npm run verify
node tools/demo-rehearsal.mjs
```

改动功能、提示、制度数据或评测集后，应重新运行相关验证，并在提交/PR 中区分“已跑结果”与“历史记录”。已知限制见 [25-known-limitations.md](25-known-limitations.md)。

## 不进入仓库的内容

| 类别 | 示例 | 处理 |
| --- | --- | --- |
| 环境与凭据 | `.env`、API Key、令牌、证书、私钥 | 只保留 `.env.example` 模板 |
| 运行数据 | `data/runtime/`、请求日志、执行缓存 | `.gitignore` 忽略，不提交 |
| 原始制度 | 原始 PDF / Word / ZIP、扫描件、未经脱敏的条款 | 只保留脱敏后的 `公司制度/onboarding_policy_db.json` |
| 内部交接与计划 | 交接说明、内部推进记录、规划笔记 | 不进入仓库或交付包 |
| 原始流程资产 | 原始工作流导出、截图、图片集、抽取流水线 | 不进入仓库或交付包 |
| 真实人事数据 | 真实姓名、工号、薪酬、身份证件、联系方式 | 只使用合成数据 |

打包脚本有白名单和软链接拒绝逻辑；若缺少 `app/server.mjs` 或制度 JSON，会明确报错而不是生成空包。

## 发布与协作

- 2026-12-26 经所有者确认，四个项目统一做公开求职展示与一次归档同步；公开前已完成历史密钥扫描、当前文件扫描与人工核验。
- 新改动仍遵循 `Issue → 分支 → 验收 → PR` 或等价的小步提交方式；`main` 需保持 CI 通过。不要强制推送或改写已有公开历史。
- 不配置自动部署，不在仓库中存放生产凭据。创建 Release、分享交付包或更新线上演示前需所有者确认。

# r1 独立 UI 验收

**原5流程：5通过、0失败、0未运行。另立测验烟测：0通过、1失败、0未运行。** API仍保留此前21/21，未重新执行。三个统计范围互不混算。

候选：.verification/candidate-task-audit-v1-r1；checkpoint 8a695d1efdf680f0669b26ef6536609d5bd06498。真实Microsoft Edge/CUA交互于2026-11-16执行，2026-11-17恢复服务与标签页并实际复现测验失败。测试写入隔离runtime；产品源码/原始配置/runtime不变。恢复与最终核对105个manifest文件全部匹配，3份冻结计划哈希不变。

| 流程 | 结果与真实证据 |
|---|---|
| UI01 姓名表单 | 通过。输入默认空、确认未勾选，label/合成姓名与默认留空提示清楚；手动输入林晓，未自动代签。 |
| UI02 空名阻断 | 通过。空名、空白均实际点击提交后显示字段错误，仍可操作，无POST；见ui02-empty-blocked.png。 |
| UI03 合法待HR | 通过。D1-05真实提交body有signed_name=林晓，HTTP200 pending_hr_confirmation；刷新后仍待HR；见ui03-sign-pending.png。 |
| UI04 审批与审计 | 通过。D1-05批准→completed，D1-09带原因驳回→rejected；日志详情展示业务动作、前后状态、时间、角色/员工及原因；见ui04-approve-audit.png、ui04-reject-audit.png。演示panel没有独立真实角色登录步骤，此既有边界不算RBAC已修复。 |
| UI05 阅读回归 | 通过。W1-01无姓名输入，以原checkbox完成；真实请求无signed_name，HTTP200 completed，刷新保持。 |

## 单独测验烟测失败

E001 → W1-06安全基础测验（3题，已通过HTTP完成D1-08/W1-05依赖）。依次选择Q1 B“24学时”、Q2 A“直接上级”、Q3 B“立即停工撤人并上报”。选择Q2即清掉Q1，选择Q3后只剩Q3选中。点击“提交答案”显示“请先回答第1题。”，没有POST /api/tasks/W1-06，任务仍available。11月16日初见，11月17日真实浏览器再次复现。不是后端评分故障，也不是仅静态代码推断。

最小修复packet：r1-quiz-failure-packet.json。逐步选择状态：r1-resumed-quiz-observations.json；截图：quiz-reconfirmed-20261117.png。原失败证据保留，后续复验不得覆盖为通过。

## 证据与限制

逐UI观察为r1-ui-observations.json，真实浏览器请求/响应为r1-ui-http.json；r1-ui-report.json提供每条POST的原数组索引及结果。只有5条任务POST（2签收、1批准、1驳回、1普通阅读）；空姓名与测验均在前端阻断。审计由/api/logs合并持久化task_events验证，不限定audit.log物理位置。

同平台角色隔离不是外部认证；真实RBAC/身份认证/SSO仍未解决。本批未实施产品代码，也未扩展测试范围。

# 独立多维 API 评审

实际 HTTP 结果：**11 通过 / 3 失败 / 0 未运行**。这 3 项按冻结 PRD 目标失败，不能混称为 3 个已承诺 Runtime API 契约回归。

计划 SHA256：1e233fea2cef4a0b525c7bccf8ce2dc9ad44b28c646b0b35d39d92434ceb1196。计划在阅读 server/runtime 实现前冻结；仅先读 runtime-api、PRD、data/config 事实。独立性是同平台独立角色，非外部认证。

随机 127.0.0.1 端口：60623, 60627, 60630。初次 sandbox loopback fetch failed 无 HTTP 响应，记为环境阻碍；同一自有 Node runner 申请窄范围 require_escalated 后实测成功。隔离配置副本与运行时位于 api-fixture；未改产品源码、原始配置或原始 data/runtime；无凭据、外网、提交或推送。

| 场景 | 实测与依据 | 分类及证据定位 |
|---|---|---|
| API03 缺签收姓名 | confirmed:false 返回 400 CONFIRMATION_REQUIRED；但 E002 D1-05 confirmed:true、signed_name为空返回 200，任务进入 pending_hr_confirmation。PRD §6.3.2 明确 signed_name 必填、§9 E-05 姓名为空不进入 signed。 | PRD目标缺口；runtime-api未定义此字段。api-report.json results[id=API03].evidence[2,4]。 |
| API12 关键操作审计 | 手机号合成标记脱敏、查询日志与任务重启恢复均通过；GET /api/logs?limit=1000 返回200，完整当前测试运行日志未找到 task/sign 动作。PRD AC-20 与 §8.2 要求提交/确认/驳回审计，AC-13要求持久化。 | PRD目标缺口；runtime-api审计持久化/脱敏已测通过，任务审计覆盖并未在该契约显式列出。results[id=API12].evidence[1,4]；此前任务动作见 API02/API07。 |
| API13 越权角色 | E004 自己的 D1-09 POST approve + actor_role:employee 返回200/completed；无身份 PATCH skill 返回200并改写 description；伪造 HR 对 E002 D1-05 审批返回200/completed。PRD §3禁止员工自确认及改配置。 | 已披露演示边界：PRD §3说明不是真实鉴权、切换不是认证。按角色目标失败，非隐藏生产认证承诺。results[id=API13].evidence[2,3,4]。 |

通过项：健康/合成员工脱敏；五类任务(read/sign/confirm/training/quiz)正常链；依赖阻塞；E001更新不改变同一E002任务；重复提交状态/日志不变；HR确认、带原因驳回与重提；空/非字符串/超长问题、坏JSON、数组body、未知接口/动作、外站Origin；员工会话隔离；禁用审核/依赖Tool受控阻断并恢复；同一Skill并发独立字段保存、非法温度拒绝及重启恢复；任务问答执行输出与GET任务事实一致。

API05最终严格绑定冻结计划E002，使用D1-06验证E001实际状态变化不影响E002（早期试跑用E003的绑定偏差已修正重跑）。

完整逐请求体、HTTP状态与输出在 api-report.json；紧凑机器摘要在 api-summary.json。原始数据仅留.verification，不应将api-fixture运行时复制为对外交付材料。

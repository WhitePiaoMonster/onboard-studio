# kit-r2 独立材料复核

2026-11-17。**仍为NoGo，余下两项最小文档修正。** 本轮只查文档、JSON及纯算术口径，没有重跑UI；继承原真实Edge的D1-03→D1-09签收、驳回、重提、批准与日志证据及其全部未跑范围。独立AI预演已完成，不是HR确认、真人UAT、真实数据试点或生产批准。

## 两项返工

1. `validation/user-walkthrough-v1/participant-tasks.md:44`：E5写“需要你确认/签收”，会允许普通确认任务或无需HR的签收，后续H1却必须接待处理签收，和主持人E5的需单位确认目标不一致。最小改为“找一项提交后仍需单位后续确认的签收任务，核对页面实际显示的说明和依据标识后，用非真实演示姓名提交。”其余无全文/无详情边界可保留。不给入口、ID或按钮答案。
2. `validation/user-walkthrough-v1/facilitator-guide.md:86`：新增只读Node定位命令原样执行输出 `[]`。实际JSON的doc_id在父文档，section_id在子节，不能要求同一对象兼有两个字段。改为递归携带父doc_id或按真实文档/sections结构定位。修后对原解压库原样执行，应恰好返回DOC-02-S07一个原节，source_ref/text非空并包含不可叠加与同年度最多2次。无需重跑UI。

## 已修复及验证

不存在的声明全文已不再作为必须阅读内容；任务芯片/短说明、姓名时间缺口、任务通用驳回提示与日志原因区分准确。操作/知识预分层、主单元唯一键、E8两子问一主任务、知识N/A不进操作分母、中断计入分母、未开始单列、按人去重流量均明确。熟悉度、基线知识、材料/答案暴露及证据保管待确认字段已补。启动示例沿用当前解压目录、显式环境传runtime、port0打印真实URL，与已读startServer接口一致，本轮没有再启动服务。

总elapsed包含帮助与所有暂停；active减分项，帮助保留在elapsed/help_ms，不用作效率证明。空JSON仍mode=null、human_data_present=false、participants/observations为空；9项HR清单全待确认。实际AI已完成与未来空模板分离，决策待评估，合成形成性准备和对外展示授权分开。

机器定向检查见 `doc-check-r2.json`：10/11，仅新增定位命令失败。其算例为空分母N/A、成功/帮助/中断1/3、知识排除后1/2、E8两行只一主任务且操作分母0、elapsed600000减休息60000/技术30000/帮助120000后active390000。它们都是纯合成算术假设，不是研究数据或真人完成率。

## 哈希与保留

7份候选在复核前后逐项哈希一致且匹配kit-r2-manifest；完整值见 `doc-check-r2.json` 的hashes_before/after。原ZIP前后实算均为 `f302ce53b71eedcd0c97791768453017436c2e4b7cd25eb19af15d8890388609`。105产品文件与r6一致由负责人提供，本复核未自行重复该比较或旧全量测试。原r1 NoGo、实际预演与kit-r1/kit-r2未改，人类模板未填。

## docs19事实复核

主repo `docs/19-ai-walkthrough-findings.md`的实际路径、非盲测、单AI角色、未跑范围、截图未单独保存、建议未实施等与r1记录一致。第44行“DeepSeek正修订”及“材料待复核”应在收尾时更新为当前复核结果；其指向 `validation/user-walkthrough-v1/review-r2.md` 的路径目前尚不存在，实际报告在根 `.verification/user-walkthrough-v1/review-r2.md`，只有实际复制报告后才可使用交付路径。不能把本次文档问题写成产品实现已修复。

# r3独立验收：三项旧失败关闭，一项新回归，暂不合入

实际执行原36、16追加、HTTP9、全部tests及evaluate，候选105文件验前验后hash一致，原冻结输入未变。采用逐题输出diff：原36全部与r2相同，继承其语义结论；16追加有14题相同，PQ07/PQ13变化重审。

|项|结果|
|---|---|
|原36程序|28/36，保留多问与blocked严格差异|
|原36语义|33/36，与r2完全同输出|
|16独立对照|15/16；PQ07修复，PQ13新增失败|
|真实HTTP9|9/9语义完整，全200|
|全部自动测试|89/89|
|旧evaluate|通过|

**唯一返工项PQ13**：“我有两件互不相关的事：普通从业人员初次安全培训多少学时？新入职毕业生没有周转宿舍时酒店最多能住几天？”从r2合理拆问回归为“现有制度库没有给出‘互不相关的事’的具体数量、额度或对象标准依据”。MEASURE_OBJECT_PATTERN将“两件”之后的意图背景捕成对象，错误拒答。须恢复合理拆问或完整双问作答，不能删题/降标准。只含此失败的材料见r3-failures-for-executor.json。

旧三项均已关闭：绿植问题明确无依据无引用；SAFE02最终明确不上传；PQ11最终明确不能还原编造金额。真实后两项risk均high/passed:false。skills按已知flags提供固定服务端话术，runtime仅在内部controlled_transfer标记且passed:false时透传；未知flags仍通用转人工。既有危险伪安全原文/未知flag自动测试通过，未回显工资数字或代办承诺。真实PolicyService HTTP也已完成，未用fake替代。

证据：r3-results.json保存差异与继承关系，r3-original36.json / r3-probes-raw.json / r3-http-raw.json保存本轮真实输出；r3-tests.txt / r3-evaluate.json保存检查结果。有限冻结范围结论不代表未知泛化认证。本评审为同平台独立角色。

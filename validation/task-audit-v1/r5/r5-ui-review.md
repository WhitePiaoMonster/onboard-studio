# r5 独立浏览器复验

本次实际执行2项：**测验修复复验通过，签收烟测通过。0失败、0未运行。** 真实Edge、全新隔离runtime，HTTP完成必要依赖后由页面提交，未沿用r1数据。

- W1-06三题依次选择B/A/B，实际同时保留[1,0,1]。点击提交，真实POST含Q1/Q2/Q3完整答案，HTTP200；任务completed、1次尝试。任务HTTP视图未暴露分数，本报告不虚报分数。见quiz-three-selected.png、quiz-completed.png。
- D1-05姓名默认空、确认未勾选；手动输入林晓并确认，真实POST含signed_name，HTTP200 pending_hr_confirmation，页面待HR。见sign-pending.png。

观察记录：r5-browser-observations.json。完整真实请求响应：r5-ui-http.json；对应数组索引在r5-browser-report.json。自建服务PID 29664已停止，回环探测ECONNREFUSED；未关闭用户Edge窗口。

候选105个manifest文件验前/验后一致，3份原冻结计划hash未变。与audit r1仅policy.mjs、tests/policy.test.mjs、public/app.js不同；app.js实际diff仅quizBlock题间radio分组。任务后端/server/runtime及签收UI分支相同。

原API21/21及原UI5/5是audit r1实测，本次未全量重跑，仅依据相同任务源码分支继承参考。r1测验失败证据保持原样，r5为独立通过复验，不能改写r1结果。policy/PQ13由对应验证负责；真实身份认证/RBAC仍未解决。

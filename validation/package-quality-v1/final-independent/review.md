# 最终本地展示包独立验收：通过

批准文件：`交付/本地展示包-20261117/onboard-studio-0.2.0.zip`。验收直接读取真实ZIP、解压并运行，没有用源目录测试代替产物测试。

- **95/95自动测试**；evaluate通过；默认holdout不传--cases，**18/18**。
- 真实解压服务HTTP health/query/sign/log四类7请求均200且语义断言通过；签收待HR确认并有任务事件与trace。
- 67文件CRC、ZIP/外置manifest/源文件/解压内容/验后hash一致，缺失的holdout两文件在包内。
- 与r6的105基线文本归一化全同：35逐字节相同，70仅行尾；原64打包文件归一化相同，仅新增docs15/16/17。三份新增Markdown已通读，未发现真实公司信息、真实员工材料或凭据。
- ZIP清单未发现原PDF、内部交接文件、凭据、.verification或runtime；高置信私钥/常见令牌模式扫描无发现。

最终ZIP SHA-256（验前验后不变）：

`f302ce53b71eedcd0c97791768453017436c2e4b7cd25eb19af15d8890388609`

外置manifest SHA-256（验前验后不变）：`b1338b4eef47a0eece7a0235a564d47a5ca062ad142df051ad7878442fdaa043`。

证据位于本目录：report.json、inventory.json、normalized-delta.json、unpacked-tests.txt、unpacked-evaluate.json、unpacked-default-holdout.json、unpacked-http-smoke.json。原包、原数据及前次失败证据未改，产物与临时数据全部位于D盘。

原36/16题人工表未重跑或改写。旧多意图/blocked口径差异、未根治的历史偶发签收异常及真实认证/HR/OA边界保留。本次批准用于本地展示，不等同生产验收。同平台独立角色，非外部认证；未提交、推送或发布。

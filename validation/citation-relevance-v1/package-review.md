# 引用相关性最终ZIP：独立产物门槛通过

批准对象：`交付/本地展示包-20261118-引用相关性/onboard-studio-0.2.0.zip`。直接核真实ZIP并解压，所有运行检查在独立解压目录完成。

|检查|结果|
|---|---|
|public/app.js语法|通过|
|完整原套测试|117/117，0失败/跳过|
|evaluate|通过|
|默认holdout（无--cases）|18/18|
|实际PolicyService HTTP|health/query/sign/log四类7请求通过，服务已关闭|
|ZIP/来源|71文件CRC、manifest、源码、解压、验后hash一致|

只有policy.mjs与policy.test.mjs两个业务差异，原字节hash匹配获批r7；其余68已有文件归一化不变，新增仅docs21报告，已通读安全复核。清单未发现原PDF/workflow/交接文件、实际.env/凭据、日志/runtime/.verification；高置信常见私钥/令牌模式扫描无发现，不能视作覆盖所有秘密模式。

ZIP SHA-256（验前验后不变）：

`bdde9628bad958cd194fffd8ca7f20536439fa3dab8a54cb41eea6438d5fa82d`

外置manifest SHA-256（验前验后不变）：`b331b55e3bcce1181429b0d783ec611decdb864f64f822e708b72557f4206f83`。旧f302与761f包均逐字节保持。

证据：report.json、inventory.json、delta-review.json、public-app-check.txt、unpacked-tests.txt、unpacked-evaluate.json、unpacked-default-holdout.json、unpacked-http-smoke.json。全部产物及临时数据在D盘，未改包、原数据、题或历史结果；未提交推送发布。

本报告仅批准独立技术交付门槛，真实UI结论由另一角色给出。既有多问/blocked争议、7条HTTP路由缺口、搬家旧多余引文和历史间歇Error未定位记录保留；不把局部去噪及测试通过称作全量未知泛化或生产批准。同平台独立角色，非外部认证。

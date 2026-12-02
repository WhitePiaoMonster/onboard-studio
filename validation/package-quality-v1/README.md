# 真实打包与解压验收证据

最初r5包漏tools/validate-holdout.mjs，负责人解压运行holdout.test实际报ERR_MODULE_NOT_FOUND。修复只补两个显式白名单文件，包含默认validation/holdout-v1.json；不递归放入内部资料或运行数据。

r6-independent：独立agent从冻结r6打包、逐条CRC与hash核验、解压运行95/95自动测试、evaluate、默认holdout18/18及真实服务HTTP冒烟。报告和清单在本目录，完整原始日志/ZIP/解压目录留于根.verification/package-quality-v1。

integration-record.json记录主目录13文件集成及既有LF/CRLF差异：35文件原始字节一致，70文件仅行尾不同，归一化内容无其他差异。保留主目录原行尾，不为追求hash一致批量改写无关文件。

最终展示包另由主目录生成，新增本轮Markdown报告且保留主目录行尾，需以最终包报告与外置manifest为准，不混用r6 ZIP哈希。包名沿用现有0.2.0，未发布或推送。真实权限与生产保障不在本轮通过范围。

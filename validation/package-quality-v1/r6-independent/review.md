# r6真实交付包独立验收：通过

从冻结源码实际生成ZIP，再安全解压，并只在解压目录执行运行验收。未用源目录测试代替产物测试。

- 解压包完整测试：**95/95**；evaluate通过；默认holdout未传--cases，**18/18**。
- 实际PolicyService HTTP：health/query/sign/log四类共7次请求均200且断言通过；问答三序列有引用，签收进入待HR确认并留下event/trace审计。
- ZIP共64文件，新增缺失的holdout执行脚本和默认题集均存在；CRC、manifest、源码、解压内容及验后hash逐条一致。
- 清单未发现原PDF/压缩包、凭据路径、.verification/runtime或内部交接文件；常见高置信私钥/令牌扫描无命中，扫描不覆盖一切凭据模式。

ZIP SHA256：`5159b23956937ed4249dc8ddebe37c2559c9ce59f0afec49e01924a25aa8f014`。源码105文件manifest SHA256：`932a77e9358ecd815e936c41764453488f17cfb29095001e2e2f09a2d24e3eb8`。

打包器仅加两行白名单，版本及排除规则未改；源码相较r4另含已冻结public/app.js测验分组修复。本次验后105源码hash一致。前次缺模块失败目录完整保留。旧签收偶发异常本次未重现，但根因仍未定，不宣称根治。

本报告批准当前r6 manifest对应的交付包；有限题集不代表未知泛化认证。若最终仅新增Markdown报告且业务/配置/数据/测试/工具hash相同，可按清单/hash及文档安全delta复验。

证据：report.json、inventory.json、unpacked-tests.txt、unpacked-evaluate.json、unpacked-default-holdout.json、unpacked-http-smoke.json。所有产物均在D盘。未提交、推送或发布。

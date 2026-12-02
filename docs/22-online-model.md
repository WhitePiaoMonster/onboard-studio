# 在线模型接入（最小安全版）

本项目默认完全离线运行。配置 `LLM_API_KEY` 后进入 `hybrid-online` 混合模式：**只有“问题结构化”和“沟通话术”两个 Skill 调用模型**，制度问答、任务状态、联系人事实和风险审核仍由本地代码、检索与 Tool 提供。

## 配置

在项目根目录创建 `.env`（已被 `.gitignore` 忽略，不会提交）：

```env
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=你的密钥
LLM_MODEL=deepseek-chat
LLM_TIMEOUT_MS=8000
```

不填 `LLM_API_KEY` 时自动保持 `offline-rule`，无需改任何代码。DeepSeek、OpenAI、通义千问兼容模式、本地 Ollama 都使用 OpenAI 兼容的 `/chat/completions` 接口，只改 `LLM_BASE_URL` 和 `LLM_MODEL` 即可。

然后用正常方式启动：

```powershell
npm start
```

`.env` 只在服务端启动时读取，密钥不会返回给浏览器，也不会写入日志或审计记录。

## 验证

1. 打开 <http://127.0.0.1:8787/api/health>，应看到：

```json
{
  "mode": "hybrid-online",
  "model": { "enabled": true, "provider": "deepseek", "name": "deepseek-chat", "skills": ["structure", "communication"] }
}
```

2. 问一个联系人问题，例如“年假找谁咨询”。执行详情里 `communication` 步骤的 `output.model.used` 应为 `true`，话术由模型生成，联系人姓名、职务和服务时间仍来自本地 `tool-contacts`。
3. 问制度问题（如“年假有多少天？”）。答案与引用仍来自本地制度库，模型不参与生成制度事实。

## 安全与回退

- 模型只接收问题文本、本地分类结果和已脱敏的联系人事实；不接收原始制度全文、员工敏感信息或密钥。
- 模型输出必须是严格 JSON，并通过长度、联系方式、办理承诺等内容校验；不合格直接丢弃。
- 网络错误、超时、HTTP 错误、非法 JSON、内容校验失败都会回退到原有本地规则输出，接口不会报错。
- 每个 Skill 的温度、最大 token 和超时取自 `config/skills.json` 的 `model` 与 `timeout_ms`，可在管理端修改。
- 风险审核始终在本地执行；模型不能绕过“必须经过风险审核”的流程。

## 测试

模型相关测试使用 mock `fetch`，不会发起真实网络请求：

```powershell
node --test tests/llm.test.mjs
npm test
```

真实 API 的连通性、配额、计费和模型效果需要你在配置密钥后自行验证；本仓库的自动化测试不依赖真实密钥。

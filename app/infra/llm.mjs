import { readFileSync } from 'node:fs';

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-chat';
const DEFAULT_TIMEOUT_MS = 8000;

export class LlmError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.details = details;
  }
}

/**
 * 读取可选的 .env 文件。只补齐进程里尚未设置的变量，不覆盖外部环境。
 * 密钥不会写入日志，也不会返回给前端。
 */
export function readEnvFile(filePath) {
  let raw;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
  return true;
}

export function llmOptionsFromEnv(env = process.env) {
  const apiKey = String(env.LLM_API_KEY ?? '').trim();
  if (!apiKey) return null;
  const baseUrl = String(env.LLM_BASE_URL ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const model = String(env.LLM_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const configuredTimeout = Number(env.LLM_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : DEFAULT_TIMEOUT_MS;
  return { baseUrl, apiKey, model, timeoutMs, provider: 'deepseek' };
}

export function createLlmClient(options = {}) {
  if (!options || !options.apiKey) return null;
  const { apiKey, baseUrl = DEFAULT_BASE_URL, model = DEFAULT_MODEL } = options;
  if (!apiKey) return null;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const provider = options.provider ?? 'openai-compatible';
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new LlmError('LLM_FETCH_UNAVAILABLE', '当前 Node 运行时不支持 fetch。');
  }
  const normalizedBase = String(baseUrl).trim().replace(/\/+$/, '');

  return {
    provider,
    model,
    enabled: true,
    async chatJson({ messages, temperature = 0.2, maxTokens = 500, model: modelOverride, timeoutMs: callTimeout } = {}) {
      const controller = new AbortController();
      const limit = Number(callTimeout) > 0 ? Number(callTimeout) : timeoutMs;
      const timer = setTimeout(() => controller.abort(), limit);
      let response;
      try {
        response = await fetchImpl(`${normalizedBase}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: modelOverride || model,
            messages,
            temperature,
            max_tokens: maxTokens,
            response_format: { type: 'json_object' },
            stream: false
          }),
          signal: controller.signal
        });
      } catch (error) {
        if (error?.name === 'AbortError') throw new LlmError('LLM_TIMEOUT', '模型请求超时。');
        throw new LlmError('LLM_NETWORK_ERROR', '模型服务网络不可用。');
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) {
        throw new LlmError('LLM_HTTP_ERROR', `模型服务返回 HTTP ${response.status}。`, {
          status: response.status
        });
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new LlmError('LLM_INVALID_RESPONSE', '模型服务返回了无法解析的响应。');
      }
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new LlmError('LLM_EMPTY_RESPONSE', '模型未返回内容。');
      }
      let data;
      try {
        data = JSON.parse(content);
      } catch {
        throw new LlmError('LLM_INVALID_JSON', '模型输出不是合法 JSON。');
      }
      return { data, model: payload.model ?? modelOverride ?? model, usage: payload.usage ?? null };
    }
  };
}

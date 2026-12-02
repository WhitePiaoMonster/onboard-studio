import { createServer as createHttpServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRuntime } from './runtime.mjs';
import { createLlmClient, llmOptionsFromEnv, readEnvFile } from './infra/llm.mjs';
import { AppError } from './util/errors.mjs';
import { redactValue } from './util/redact.mjs';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function applySecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.end(body);
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function placeholderHtml(runtime, status = 200) {
  const app = runtime.config.app;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(app.app_name)}</title>
<style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f7f9;color:#20242c}main{max-width:720px;margin:12vh auto;padding:32px;background:#fff;border-radius:16px;box-shadow:0 8px 30px #0001}h1{font-size:24px}p{line-height:1.7;color:#4b5563}code{background:#f1f5f9;padding:2px 6px;border-radius:6px}</style>
</head><body><main><h1>${escapeHtml(app.app_name)}</h1>
<p>当前为离线规则演示，前端静态资源尚未放入 <code>public/</code>。</p>
<p>${escapeHtml(app.offline_banner ?? '不发起外部网络请求。')}</p>
<p>健康检查：<a href="/api/health">/api/health</a></p>
</main></body></html>`;
}

function checkOrigin(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  const origin = req.headers.origin;
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new AppError(403, 'CSRF_ORIGIN_REJECTED', '跨站来源不允许写入。');
  }
  const host = req.headers.host;
  if (host && parsed.host === host) return;
  if (['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) return;
  throw new AppError(403, 'CSRF_ORIGIN_REJECTED', '跨站来源不允许写入。');
}

async function readJsonBody(req, maxBytes) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', '请求体超过大小上限。', {
        max_bytes: maxBytes
      });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) throw new AppError(400, 'INVALID_BODY', '请求体不能为空。');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError(400, 'INVALID_JSON', '请求体不是合法 JSON。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'INVALID_BODY', '请求体必须是 JSON 对象。');
  }
  return parsed;
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new AppError(400, 'PATH_INVALID', '路径编码无效。');
  }
}

function methodNotAllowed(res, allow) {
  sendJson(
    res,
    405,
    { error: { code: 'METHOD_NOT_ALLOWED', message: '请求方法不允许。' } },
    { Allow: allow.join(', ') }
  );
}

async function handleApi(req, res, url, runtime) {
  const path = url.pathname;
  const method = req.method;
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'GET, POST, PATCH, OPTIONS');
    res.end();
    return;
  }
  if (path === '/api/health') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    return sendJson(res, 200, {
      status: 'ok',
      mode: runtime.mode,
      app: { name: runtime.config.app.app_name, version: runtime.config.app.version },
      policy_integrated: runtime.policyIntegrated === true,
      model: runtime.modelSummary(),
      offline_banner: runtime.bannerText(),
      time: runtime.now().toISOString()
    });
  }
  if (path === '/api/bootstrap') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    return sendJson(res, 200, runtime.bootstrap());
  }
  if (path === '/api/tasks') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    const employeeId = url.searchParams.get('employee_id');
    return sendJson(res, 200, await runtime.listTasks(employeeId));
  }
  if (path === '/api/skills') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    return sendJson(res, 200, { skills: runtime.listSkills() });
  }
  if (path === '/api/tools') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    return sendJson(res, 200, { tools: runtime.listTools() });
  }
  if (path === '/api/query') {
    if (method !== 'POST') return methodNotAllowed(res, ['POST']);
    const body = await readJsonBody(req, runtime.config.app.limits.body_bytes);
    return sendJson(
      res,
      200,
      await runtime.query(body.employee_id, body.question, body.session_id ?? null)
    );
  }
  if (path === '/api/logs') {
    if (method !== 'GET') return methodNotAllowed(res, ['GET']);
    const limit = Number(url.searchParams.get('limit') ?? 50);
    return sendJson(res, 200, { logs: await runtime.listLogs({ limit }) });
  }

  const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/u);
  if (taskMatch) {
    if (method !== 'POST') return methodNotAllowed(res, ['POST']);
    const body = await readJsonBody(req, runtime.config.app.limits.body_bytes);
    const taskId = decodeSegment(taskMatch[1]);
    return sendJson(res, 200, await runtime.updateTask(body.employee_id, taskId, body));
  }
  const skillTestMatch = path.match(/^\/api\/skills\/([^/]+)\/test$/u);
  if (skillTestMatch) {
    if (method !== 'POST') return methodNotAllowed(res, ['POST']);
    const body = await readJsonBody(req, runtime.config.app.limits.body_bytes);
    const skillId = decodeSegment(skillTestMatch[1]);
    return sendJson(res, 200, await runtime.testSkill(body.employee_id, skillId, body.question));
  }
  const skillMatch = path.match(/^\/api\/skills\/([^/]+)$/u);
  if (skillMatch) {
    if (method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);
    const body = await readJsonBody(req, runtime.config.app.limits.body_bytes);
    const skillId = decodeSegment(skillMatch[1]);
    const skill = await runtime.updateSkill(skillId, body);
    return sendJson(res, 200, { skill, skills: runtime.listSkills() });
  }
  const toolMatch = path.match(/^\/api\/tools\/([^/]+)$/u);
  if (toolMatch) {
    if (method !== 'PATCH') return methodNotAllowed(res, ['PATCH']);
    const body = await readJsonBody(req, runtime.config.app.limits.body_bytes);
    const toolId = decodeSegment(toolMatch[1]);
    const tool = await runtime.updateTool(toolId, body);
    return sendJson(res, 200, { tool, tools: runtime.listTools() });
  }
  throw new AppError(404, 'NOT_FOUND', '接口不存在。');
}

function safeTarget(publicDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new AppError(404, 'NOT_FOUND', '资源不存在。');
  }
  if (decoded.includes('\0')) throw new AppError(404, 'NOT_FOUND', '资源不存在。');
  const normalized = decoded.replaceAll('\\', '/');
  if (normalized.split('/').includes('..')) throw new AppError(404, 'NOT_FOUND', '资源不存在。');
  const root = resolve(publicDir);
  const target = resolve(root, `.${normalized.startsWith('/') ? normalized : `/${normalized}`}`);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new AppError(404, 'NOT_FOUND', '资源不存在。');
  }
  return { root, target };
}

async function handleStatic(req, res, url, runtime, publicDir) {
  if (!['GET', 'HEAD'].includes(req.method)) return methodNotAllowed(res, ['GET', 'HEAD']);
  const { root, target } = safeTarget(publicDir, url.pathname);
  let filePath = target === root ? join(root, 'index.html') : target;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
    const content = await readFile(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Length', content.length);
    if (req.method === 'HEAD') res.end();
    else res.end(content);
    return;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (url.pathname !== '/') {
      return sendHtml(res, 404, placeholderHtml(runtime, 404).replace('前端静态资源尚未放入', '页面不存在或静态资源尚未放入'));
    }
  }
  return sendHtml(res, 200, placeholderHtml(runtime));
}

async function handleRequest(req, res, runtime, publicDir) {
  applySecurityHeaders(res);
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    checkOrigin(req);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url, runtime);
    else await handleStatic(req, res, url, runtime, publicDir);
  } catch (error) {
    const status = error instanceof AppError ? error.status : 500;
    const payload = {
      error: {
        code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
        message:
          error instanceof AppError ? error.message : '服务内部错误，请稍后重试。'
      }
    };
    if (error instanceof AppError && error.details) payload.error.details = cleanDetails(error.details);
    sendJson(res, status, payload);
  }
}

function cleanDetails(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[层级过深已截断]';
  if (typeof value === 'string') {
    return value.replace(
      /[A-Za-z]:\\[^\s，。；、）)]+|\/(?:app|data|config|tests|公司制度)\/[^\s，。；、）)]+/g,
      '[内部路径已隐藏]'
    );
  }
  if (Array.isArray(value)) return value.map((item) => cleanDetails(item, depth + 1));
  if (typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(redactValue(value, depth))) {
      if (/^(file|filePath|path|rootDir|runtimeDir)$/i.test(key)) continue;
      result[key] = cleanDetails(item, depth + 1);
    }
    return result;
  }
  return value;
}

async function discoverPolicy(runtime) {
  for (const specifier of ['./domain/policy.mjs', './policy.mjs']) {
    let module;
    try {
      module = await import(new URL(specifier, import.meta.url).href);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') runtime.policyDiscoveryFailed = true;
      continue;
    }
    const options = {
      rootDir: runtime.rootDir,
      dbPath: join(runtime.rootDir, runtime.config.app.policy_db_path),
      now: runtime.now,
      app: runtime.config.app
    };
    try {
      if (typeof module.createPolicyService === 'function') {
        return await module.createPolicyService(options);
      }
      if (typeof module.PolicyService?.load === 'function') {
        return await module.PolicyService.load(options);
      }
      if (typeof module.PolicyService === 'function') {
        const instance = new module.PolicyService(options);
        if (typeof instance.load === 'function') return await instance.load(options);
        return instance;
      }
      if (typeof module.default === 'function') return await module.default(options);
    } catch {
      runtime.policyDiscoveryFailed = true;
    }
  }
  return null;
}

export async function createServer(options = {}) {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const explicitPolicy = Object.hasOwn(options, 'policyService');
  const runtime = await createRuntime({
    rootDir,
    runtimeDir: options.runtimeDir ?? null,
    policyService: explicitPolicy ? options.policyService ?? null : null,
    llm: options.llm ?? null,
    now: options.now
  });
  if (!explicitPolicy) {
    const service = await discoverPolicy(runtime);
    runtime.policyService = service;
    runtime.policyIntegrated = Boolean(service);
  }
  const publicDir = resolve(options.publicDir ?? join(rootDir, runtime.config.app.public_dir ?? 'public'));
  const server = createHttpServer((req, res) => {
    handleRequest(req, res, runtime, publicDir).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务内部错误。' } });
      else res.end();
    });
  });
  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  });
  server.runtime = runtime;
  server.server = server;
  server.publicDir = publicDir;
  return server;
}

export async function startServer(options = {}) {
  let llm = options.llm;
  if (llm === undefined) {
    const rootDir = resolve(options.rootDir ?? process.cwd());
    readEnvFile(join(rootDir, '.env'));
    llm = createLlmClient(llmOptionsFromEnv());
  }
  const server = await createServer({ ...options, llm });
  const host = options.host ?? server.runtime.config.app.host;
  const port = options.port ?? server.runtime.config.app.port;
  await new Promise((resolvePromise, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolvePromise();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
  const address = server.address();
  return {
    server,
    runtime: server.runtime,
    host,
    port: address.port,
    url: `http://${host}:${address.port}`
  };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  startServer({ rootDir })
    .then(({ url }) => {
      process.stdout.write(`onboarding runtime listening on ${url}\n`);
    })
    .catch((error) => {
      process.stderr.write(`startup failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}

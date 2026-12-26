import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../app/server.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = () => new Date('2026-11-10T09:00:00+08:00');

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'onboarding-http-edge-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function mockPolicy() {
  return {
    async answer() {
      return {
        answer: '累计工作满 1 年不满 10 年的，年休假 5 天。',
        citations: [
          {
            section_id: 'DOC-02-S03',
            doc_id: 'DOC-02',
            source_ref: '第X条',
            text: '累计工作满1年不满10年的，年休假5天。'
          }
        ],
        coverage: { score: 0.9, level: 'high', covered: true, citation_count: 1 },
        risk: { level: 'low', passed: true, issues: [] },
        disclaimer: '以最新制度为准。'
      };
    },
    async retrieve() {
      return [];
    }
  };
}

async function startServer(t, overrides = {}) {
  const runtimeDir = await tempDir(t);
  const server = await createServer({
    rootDir: ROOT,
    runtimeDir,
    now: FIXED_NOW,
    policyService: mockPolicy(),
    ...overrides
  });
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  t.after(() => new Promise((resolvePromise) => server.close(resolvePromise)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    server,
    base,
    postJson(path, payload, extra = {}) {
      return fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...extra },
        body: typeof payload === 'string' ? payload : JSON.stringify(payload)
      });
    }
  };
}

test('HTTP 错误契约：OPTIONS、405、非法来源与异常请求体', async (t) => {
  const { base, postJson } = await startServer(t);

  const options = await fetch(`${base}/api/health`, { method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('allow'), 'GET, POST, PATCH, OPTIONS');
  await options.body?.cancel();

  const wrongMethods = [
    ['POST', '/api/health'],
    ['POST', '/api/bootstrap'],
    ['POST', '/api/tasks'],
    ['POST', '/api/skills'],
    ['POST', '/api/tools'],
    ['GET', '/api/query'],
    ['POST', '/api/logs'],
    ['GET', '/api/tasks/D1-03'],
    ['GET', '/api/skills/skill-structure/test'],
    ['POST', '/api/skills/skill-structure'],
    ['POST', '/api/tools/tool-tasks']
  ];
  for (const [method, path] of wrongMethods) {
    const response = await fetch(`${base}${path}`, { method });
    assert.equal(response.status, 405, `${method} ${path}`);
    assert.ok(response.headers.get('allow'), `${method} ${path} 应返回 Allow`);
    const payload = await response.json();
    assert.equal(payload.error.code, 'METHOD_NOT_ALLOWED', `${method} ${path}`);
  }

  for (const path of ['/api/skills', '/api/tools']) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.ok(Array.isArray(path.endsWith('/skills') ? (await response.json()).skills : (await response.json()).tools));
  }

  const bodyCases = [
    ['', 'INVALID_BODY'],
    ['[]', 'INVALID_BODY'],
    ['null', 'INVALID_BODY'],
    ['1', 'INVALID_BODY'],
    ['{bad', 'INVALID_JSON']
  ];
  for (const [body, expectedCode] of bodyCases) {
    const response = await postJson('/api/query', body);
    assert.equal(response.status, 400, body);
    assert.equal((await response.json()).error.code, expectedCode, body);
  }

  const badPath = await postJson('/api/tasks/%E0%A4%A', {});
  assert.equal(badPath.status, 400);
  assert.equal((await badPath.json()).error.code, 'PATH_INVALID');

  const unknown = await fetch(`${base}/api/not-a-route`);
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error.code, 'NOT_FOUND');

  const question = { employee_id: 'E001', question: '年休假多少天？' };
  const rejected = await postJson('/api/query', question, { origin: 'http://[invalid' });
  assert.equal(rejected.status, 403);
  assert.equal((await rejected.json()).error.code, 'CSRF_ORIGIN_REJECTED');

  const sameOrigin = await postJson('/api/query', question, { origin: base });
  assert.equal(sameOrigin.status, 200);
  await sameOrigin.body?.cancel();

  const localhost = await postJson('/api/query', question, {
    origin: `http://localhost:${new URL(base).port}`
  });
  assert.equal(localhost.status, 200);
  await localhost.body?.cancel();
});

test('静态资源边界：占位页、404、目录索引、HEAD 与未知类型', async (t) => {
  const emptyPublic = await tempDir(t);
  const placeholderServer = await startServer(t, { publicDir: emptyPublic });

  const home = await fetch(`${placeholderServer.base}/`);
  assert.equal(home.status, 200);
  const homeText = await home.text();
  assert.match(homeText, /新员工入职助手/u);
  assert.match(homeText, /前端静态资源尚未放入/u);
  assert.match(homeText, /\/api\/health/u);

  const missingPage = await fetch(`${placeholderServer.base}/missing.css`);
  assert.equal(missingPage.status, 404);
  assert.match(await missingPage.text(), /页面不存在或静态资源尚未放入/u);

  const badStaticMethod = await fetch(`${placeholderServer.base}/`, { method: 'POST' });
  assert.equal(badStaticMethod.status, 405);
  assert.equal(badStaticMethod.headers.get('allow'), 'GET, HEAD');
  assert.equal((await badStaticMethod.json()).error.code, 'METHOD_NOT_ALLOWED');

  for (const path of ['/%00', '/%E0%A4%A']) {
    const response = await fetch(`${placeholderServer.base}${path}`);
    assert.equal(response.status, 404, path);
    assert.equal((await response.json()).error.code, 'NOT_FOUND', path);
  }

  const customPublic = await tempDir(t);
  await writeFile(join(customPublic, 'index.html'), '<h1>INDEX</h1>', 'utf8');
  await mkdir(join(customPublic, 'sub'));
  await writeFile(join(customPublic, 'sub', 'index.html'), '<h1>SUB</h1>', 'utf8');
  await writeFile(join(customPublic, 'blob.unknownext'), 'x', 'utf8');
  const staticServer = await startServer(t, { publicDir: customPublic });

  const directoryIndex = await fetch(`${staticServer.base}/sub`);
  assert.equal(directoryIndex.status, 200);
  assert.equal(await directoryIndex.text(), '<h1>SUB</h1>');

  const head = await fetch(`${staticServer.base}/index.html`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(await head.text(), '');

  const unknownType = await fetch(`${staticServer.base}/blob.unknownext`);
  assert.equal(unknownType.status, 200);
  assert.equal(unknownType.headers.get('content-type'), 'application/octet-stream');
  await unknownType.body?.cancel();
});

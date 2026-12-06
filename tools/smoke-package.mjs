#!/usr/bin/env node
/**
 * 解压包冒烟：从独立解压目录启动服务，检查健康、制度问答和联系人问答。
 * 用法：node tools/smoke-package.mjs <解压后的 onboard-studio 目录>
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = resolve(process.argv[2] ?? '.');
const runtimeDir = await mkdtemp(join(tmpdir(), 'onboard-smoke-'));

try {
  const { startServer } = await import(pathToFileURL(join(rootDir, 'app', 'server.mjs')).href);
  const { server, url } = await startServer({ rootDir, runtimeDir, port: 0, host: '127.0.0.1' });
  try {
    const healthResponse = await fetch(`${url}/api/health`);
    const health = await healthResponse.json();
    if (healthResponse.status !== 200 || health.status !== 'ok') {
      throw new Error(`健康检查失败：HTTP ${healthResponse.status}`);
    }
    if (health.policy_integrated !== true) {
      throw new Error('制度模块未集成。');
    }

    const call = async (question) => {
      const response = await fetch(`${url}/api/query`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ employee_id: 'E001', question })
      });
      const body = await response.json();
      if (response.status !== 200) throw new Error(`问答失败：HTTP ${response.status} ${body?.error?.code ?? ''}`);
      return body;
    };

    const policy = await call('年假有多少天？');
    if (!Array.isArray(policy.citations) || policy.citations.length === 0) {
      throw new Error('制度问答未返回引用。');
    }
    const contact = await call('年假找谁咨询');
    if (!/联系/u.test(contact.answer ?? '') || !/演示话术/u.test(contact.answer ?? '')) {
      throw new Error('联系人问答未返回本地联系人或话术。');
    }

    process.stdout.write(
      `[smoke] OK mode=${health.mode} model=${health.model?.enabled === true} citations=${policy.citations.length}\n`
    );
  } finally {
    server.close();
  }
} finally {
  await rm(runtimeDir, { recursive: true, force: true });
}

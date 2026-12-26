import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError } from '../app/util/errors.mjs';
import { atomicWriteJson, readJsonFile } from '../app/infra/json-store.mjs';

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'onboarding-storage-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('存储层正常读写：原子写入后可读回同一对象', async (t) => {
  const dir = await tempDir(t);
  const file = join(dir, 'nested', 'state.json');
  await atomicWriteJson(file, { schema_version: 1, items: ['甲', '乙'] });
  assert.deepEqual(await readJsonFile(file), { schema_version: 1, items: ['甲', '乙'] });
  const raw = await readFile(file, 'utf8');
  assert.match(raw, /"schema_version": 1/u);
});

test('readJsonFile：缺失文件走 fallback，损坏 JSON 仍是 JSON_PARSE_ERROR', async (t) => {
  const dir = await tempDir(t);
  assert.equal(await readJsonFile(join(dir, 'missing.json'), null), null);
  const broken = join(dir, 'broken.json');
  await writeFile(broken, '{bad json', 'utf8');
  await assert.rejects(
    readJsonFile(broken),
    (error) => error instanceof AppError && error.name === 'AppError' && error.code === 'JSON_PARSE_ERROR'
  );
});

test('atomicWriteJson：文件系统错误包装为受控 AppError（STATE_WRITE_FAILED），不以裸 Error 穿透', async (t) => {
  const dir = await tempDir(t);
  const blocker = join(dir, 'not-a-directory');
  await writeFile(blocker, 'x', 'utf8');
  await assert.rejects(
    atomicWriteJson(join(blocker, 'state.json'), { a: 1 }),
    (error) => {
      assert.ok(error instanceof AppError, `期望 AppError，实际 ${error?.name}`);
      assert.equal(error.name, 'AppError');
      assert.equal(error.status, 500);
      assert.equal(error.code, 'STATE_WRITE_FAILED');
      assert.ok(error.details && typeof error.details.cause === 'string' && error.details.cause.length > 0);
      return true;
    }
  );
});

test('readJsonFile：读取目录等文件系统错误包装为受控 AppError（STATE_READ_FAILED）', async (t) => {
  const dir = await tempDir(t);
  // 用目录触发跨平台一致的读取错误；Windows 会把“文件路径下的子路径”
  // 报成 ENOENT，而 ENOENT 在本函数里按约定走默认值，不能代表读取失败。
  const blocker = join(dir, 'not-a-file');
  await mkdir(blocker);
  await assert.rejects(
    readJsonFile(blocker),
    (error) => {
      assert.ok(error instanceof AppError, `期望 AppError，实际 ${error?.name}`);
      assert.equal(error.name, 'AppError');
      assert.equal(error.code, 'STATE_READ_FAILED');
      assert.ok(error.details && typeof error.details.cause === 'string' && error.details.cause.length > 0);
      return true;
    }
  );
});

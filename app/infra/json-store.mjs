import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError } from '../util/errors.mjs';

// 存储层的文件系统错误（EPERM/ENOTDIR/ENOSPC 等）是普通的 Error，不是 AppError。
// 若让它们原样穿透，调用方拿到的 error.name 会是 'Error'，HTTP 层只能回
// INTERNAL_ERROR，回归断言也会呈现为“期望 AppError、实际 Error”。统一包装成
// 受控 AppError 并保留原始错误码，便于定位与重试。（2026-12-20 防御性加固：
// 历史偶发 Error/AppError 断言失败未能在多轮复跑中重现，见 docs/24-stability-soak.md）
function storageFailure(code, message, filePath, error) {
  return new AppError(500, code, message, {
    file: filePath,
    cause: error?.code ?? error?.name ?? 'UNKNOWN'
  });
}

export async function readJsonFile(filePath, fallback = null) {
  try {
    const raw = await readFile(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback;
    if (error instanceof SyntaxError) {
      throw new AppError(500, 'JSON_PARSE_ERROR', '本地 JSON 文件格式损坏。', {
        file: filePath
      });
    }
    throw storageFailure('STATE_READ_FAILED', '读取本地数据文件失败，请稍后重试。', filePath, error);
  }
}

export async function atomicWriteJson(filePath, value) {
  try {
    await mkdir(dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`;
    const handle = await open(temporaryPath, 'w');
    try {
      await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporaryPath, filePath);
  } catch (error) {
    throw storageFailure('STATE_WRITE_FAILED', '写入本地状态文件失败，请稍后重试。', filePath, error);
  }
}

export class JsonStore {
  constructor({ filePath, schemaVersion = 1, initial = {} }) {
    this.filePath = filePath;
    this.schemaVersion = schemaVersion;
    this.initial = initial;
    this.data = null;
    this.queue = Promise.resolve();
  }

  async load() {
    const loaded = await readJsonFile(this.filePath, null);
    if (loaded === null) {
      this.data = { schema_version: this.schemaVersion, ...structuredClone(this.initial) };
      await atomicWriteJson(this.filePath, this.data);
      return this.data;
    }
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      throw new AppError(500, 'STATE_INVALID', '运行状态文件必须是 JSON 对象。', {
        file: this.filePath
      });
    }
    if (loaded.schema_version !== this.schemaVersion) {
      throw new AppError(500, 'STATE_SCHEMA_UNSUPPORTED', '运行状态文件版本不兼容。', {
        file: this.filePath,
        expected: this.schemaVersion,
        actual: loaded.schema_version
      });
    }
    this.data = loaded;
    return this.data;
  }

  async update(mutator) {
    const run = this.queue.then(async () => {
      if (!this.data) await this.load();
      const draft = structuredClone(this.data);
      const result = await mutator(draft);
      draft.schema_version = this.schemaVersion;
      await atomicWriteJson(this.filePath, draft);
      this.data = draft;
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  snapshot() {
    return structuredClone(this.data);
  }
}

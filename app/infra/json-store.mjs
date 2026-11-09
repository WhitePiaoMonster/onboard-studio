import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError } from '../util/errors.mjs';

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
    throw error;
  }
}

export async function atomicWriteJson(filePath, value) {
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

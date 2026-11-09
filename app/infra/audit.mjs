import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { redactValue } from '../util/redact.mjs';

export class AuditLog {
  constructor({ filePath, now = () => new Date() }) {
    this.filePath = filePath;
    this.now = now;
    this.queue = Promise.resolve();
  }

  async append(entry) {
    const record = redactValue({
      at: this.now().toISOString(),
      ...entry
    });
    const line = `${JSON.stringify(record)}\n`;
    const run = this.queue.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, line, 'utf8');
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async read({ limit = 50, employee_id = null, action = null } = {}) {
    let raw = '';
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw error;
    }
    const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
    const records = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (employee_id && parsed.employee_id !== employee_id) continue;
        if (action && parsed.action !== action) continue;
        records.push(parsed);
      } catch {
        // 单行损坏不影响读取其他审计记录。
      }
    }
    return records.slice(-safeLimit).reverse();
  }
}

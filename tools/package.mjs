#!/usr/bin/env node
/**
 * Onboard Studio zero-dependency packager.
 *
 * Usage: node tools/package.mjs [outputDir]
 * Default outputDir: <project-root>/dist
 *
 * The archive is intentionally built from an explicit allowlist. Raw policies,
 * PDFs/ZIPs, runtime logs, credentials, internal handover notes, raw workflow
 * exports, images and extraction pipelines are never traversed or collected.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..');
const VERSION = '0.3.0';
const ARCHIVE_NAME = `onboard-studio-${VERSION}.zip`;
const TOP_LEVEL = 'onboard-studio';
const REQUIRED_FILES = ['app/server.mjs', '公司制度/onboarding_policy_db.json'];

const FILE_INCLUDES = [
  'data/employees.json',
  'data/onboarding-tasks.json',
  'data/contacts.json',
  'data/trainings.json',
  '公司制度/onboarding_policy_db.json',
  'ACCEPTANCE_CASES.json',
  'tools/evaluate.mjs',
  'tools/evaluate-model.mjs',
  'tools/check-coverage.mjs',
  'tools/smoke-package.mjs',
  'tools/model-eval-cases.json',
  'tools/package.mjs',
  'tools/validate-holdout.mjs',
  'tools/soak-test.mjs',
  'tools/demo-rehearsal.mjs',
  'tools/check-demo-assets.mjs',
  'CHANGELOG.md',
  'validation/holdout-v1.json',
  'package.json',
  'README.md',
  'Start.cmd',
  '.env.example',
  '.gitignore'
];

const DIRECTORY_INCLUDES = [
  { rel: 'app', recursive: true, filter: null },
  { rel: 'public', recursive: true, filter: null },
  { rel: 'config', recursive: false, filter: /\.json$/i },
  { rel: 'docs', recursive: false, filter: /\.md$/i },
  { rel: 'tests', recursive: false, filter: /\.test\.mjs$/i },
  { rel: '.github', recursive: true, filter: null }
];

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function toPosix(value) {
  return String(value).replace(/\\/g, '/');
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | (Math.floor(date.getSeconds() / 2) & 0x1f);
  const day = (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time: time & 0xffff, date: day & 0xffff };
}

async function lstatOrNull(absolutePath) {
  try {
    return await fs.lstat(absolutePath);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

function absoluteFor(relativePath) {
  return path.join(PROJECT_ROOT, ...toPosix(relativePath).split('/'));
}

function isForbidden(relativePath) {
  const value = toPosix(relativePath);
  if (value === '.env.example') return false;
  if (/(^|\/)(runtime|logs?|node_modules|\.cache)(\/|$)/i.test(value)) return true;
  if (/\.log(\.\d+)?$/i.test(value)) return true;
  if (/(^|\/)(HANDOVER|PROJECT_PLAN)/i.test(value)) return true;
  if (/^公司制度\//.test(value) && value !== '公司制度/onboarding_policy_db.json') return true;
  const topLevel = value.split('/')[0].toLowerCase();
  if (['workflow', 'workflows', 'workflow-export', 'image', 'images', 'extract', 'extraction', 'pipeline'].includes(topLevel)) return true;
  if (/\.(pdf|zip|7z|rar)$/i.test(value)) return true;
  if (/(^|\/)\.env(\.[^/]+)?$/i.test(value)) return true;
  if (/(^|\/)(credentials?|secrets?|tokens?|cookies?|id_rsa|id_ed25519)(\/|$)/i.test(value)) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(value)) return true;
  return false;
}

async function assertRequiredFile(relativePath) {
  const stat = await lstatOrNull(absoluteFor(relativePath));
  if (!stat) throw new Error(`缺少必需文件 ${relativePath}：当前工作区不能生成可运行的交付包。`);
  if (stat.isSymbolicLink()) throw new Error(`拒绝软链接：${relativePath}`);
  if (!stat.isFile()) throw new Error(`必需路径不是普通文件：${relativePath}`);
}

async function addFile(relativePath, collected) {
  const value = toPosix(relativePath);
  if (isForbidden(value)) {
    console.warn(`[package] 已排除禁止路径：${value}`);
    return;
  }
  const absolutePath = absoluteFor(value);
  const stat = await lstatOrNull(absolutePath);
  if (!stat) return;
  if (stat.isSymbolicLink()) throw new Error(`拒绝软链接：${value}`);
  if (!stat.isFile()) throw new Error(`拒绝非普通文件：${value}`);
  collected.set(value, absolutePath);
}

async function walkDirectory(relativeDir, recursive, filter, collected) {
  const absoluteDir = absoluteFor(relativeDir);
  const stat = await lstatOrNull(absoluteDir);
  if (!stat) return;
  if (stat.isSymbolicLink()) throw new Error(`拒绝软链接：${relativeDir}`);
  if (!stat.isDirectory()) throw new Error(`允许清单中的目录不是目录：${relativeDir}`);

  const entries = await fs.readdir(absoluteDir, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const childRelative = `${toPosix(relativeDir)}/${entry.name}`;
    const childAbsolute = path.join(absoluteDir, entry.name);
    const childStat = await fs.lstat(childAbsolute);
    if (childStat.isSymbolicLink()) throw new Error(`拒绝软链接：${childRelative}`);
    if (childStat.isDirectory()) {
      if (recursive) await walkDirectory(childRelative, true, filter, collected);
      continue;
    }
    if (!childStat.isFile()) continue;
    if (filter && !filter.test(entry.name)) continue;
    await addFile(childRelative, collected);
  }
}

async function collectFiles() {
  const collected = new Map();
  for (const relativePath of FILE_INCLUDES) await addFile(relativePath, collected);
  for (const include of DIRECTORY_INCLUDES) await walkDirectory(include.rel, include.recursive, include.filter, collected);
  for (const required of REQUIRED_FILES) {
    if (!collected.has(required)) throw new Error(`允许清单未收集到必需文件：${required}`);
  }
  return [...collected.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([relativePath, absolutePath]) => ({ relativePath, absolutePath }));
}

function buildZip(files, buildDate) {
  if (files.length > 0xffff) throw new Error('ZIP 条目数量超过 65535，当前实现不支持。');
  const { time, date } = dosDateTime(buildDate);
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;

  for (const file of files) {
    if (file.data.length > 0xffffffff) throw new Error(`文件过大，无法写入 ZIP：${file.relativePath}`);
    if (localOffset > 0xffffffff) throw new Error('ZIP 偏移超过 4GB，当前实现不支持。');
    const name = Buffer.from(`${TOP_LEVEL}/${file.relativePath}`, 'utf8');
    if (name.length > 0xffff) throw new Error(`文件名过长：${file.relativePath}`);
    const checksum = crc32(file.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // store, no compression
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, name, file.data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4); // made by Unix, version 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file, 0644
    central.writeUInt32LE(localOffset, 42);
    centralChunks.push(central, name);

    localOffset += local.length + name.length + file.data.length;
  }

  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localChunks, ...centralChunks, end]);
}

function resolveOutputDir() {
  if (process.argv.length > 3) throw new Error('用法：node tools/package.mjs [outputDir]');
  const argument = process.argv[2];
  if (argument && argument.startsWith('-')) throw new Error('用法：node tools/package.mjs [outputDir]');
  return argument ? path.resolve(PROJECT_ROOT, argument) : path.join(PROJECT_ROOT, 'dist');
}

function assertSafeOutputDir(outputDir) {
  const relative = path.relative(PROJECT_ROOT, outputDir);
  const normalized = toPosix(relative);
  if (!normalized || normalized.startsWith('..') || path.isAbsolute(normalized)) return;
  const inputDirs = ['app', 'public', 'config', 'data', '公司制度', 'docs', 'tests', 'tools', '.github'];
  for (const inputDir of inputDirs) {
    if (normalized === inputDir || normalized.startsWith(`${inputDir}/`)) {
      throw new Error(`输出目录不能位于待打包目录 ${inputDir}/ 内（避免递归或污染输入）：${outputDir}`);
    }
  }
}

async function prepareOutputDir(outputDir) {
  const stat = await lstatOrNull(outputDir);
  if (stat) {
    if (stat.isSymbolicLink()) throw new Error(`输出目录不能是软链接：${outputDir}`);
    if (!stat.isDirectory()) throw new Error(`输出路径不是目录：${outputDir}`);
    return;
  }
  await fs.mkdir(outputDir, { recursive: true });
}

function packageReadme(archiveHash, fileCount, generatedAt) {
  return `# Onboard Studio ${VERSION} 交付包

- ZIP：\`${ARCHIVE_NAME}\`
- SHA256：\`${archiveHash}\`
- 顶层目录：\`${TOP_LEVEL}/\`
- 源文件数：${fileCount}
- 生成时间：${generatedAt}

## 解压与运行

1. 准备 Node.js 24 或更高版本。项目无运行时 npm 依赖，不需要执行 \`npm install\`。
2. 解压 ZIP，进入 \`${TOP_LEVEL}/\` 目录。
3. 运行 \`node app/server.mjs\`，或执行 \`npm start\`。
4. 浏览器打开 <http://127.0.0.1:8787>。端口可在 config/app.json 中修改。
5. 默认离线规则运行；在解压目录新建 \`.env\` 填入 \`LLM_API_KEY\` 后重启可进入混合模式（模型只用于问题结构化与沟通话术，失败自动回退）。详见 docs/22-online-model.md。

## 自检命令

- \`node tools/demo-rehearsal.mjs\`：16 项真实 HTTP 演示彩排（临时运行目录，不改动演示状态）。
- \`node tools/soak-test.mjs 10\`：连续 10 轮自动化测试并写出报告。
- \`npm run verify\`：测试 → 评测 → holdout → 模型 mock 评测 → 覆盖率门槛。

## 校验

- Windows：\`certutil -hashfile ${ARCHIVE_NAME} SHA256\`
- macOS / Linux：\`sha256sum ${ARCHIVE_NAME}\`
- \`manifest.json\` 同时列出每个源文件的 SHA256，可用于逐文件核对。

## 边界

- 演示数据为合成数据；没有真实身份认证，不产生真实电子签章，不写入真实 OA，也不会自动发布。
- 交付包只包含允许清单内的文件；不包含 \`.env\`、运行日志、凭据、原始制度 PDF/ZIP、内部交接材料或原始工作流导出。
`;
}

async function main() {
  for (const required of REQUIRED_FILES) await assertRequiredFile(required);
  const outputDir = resolveOutputDir();
  assertSafeOutputDir(outputDir);

  const sourceFiles = await collectFiles();
  if (!sourceFiles.length) throw new Error('允许清单未收集到任何文件，拒绝生成空包。');

  const files = [];
  for (const source of sourceFiles) {
    const data = await fs.readFile(source.absolutePath);
    files.push({ relativePath: source.relativePath, data, bytes: data.length, sha256: sha256(data) });
  }

  const generatedAt = new Date().toISOString();
  const archive = buildZip(files, new Date(generatedAt));
  const archiveHash = sha256(archive);
  const manifest = {
    package: TOP_LEVEL,
    version: VERSION,
    archive: ARCHIVE_NAME,
    archive_sha256: archiveHash,
    generated_at: generatedAt,
    file_count: files.length,
    files: files.map((file) => ({
      path: `${TOP_LEVEL}/${file.relativePath}`,
      bytes: file.bytes,
      sha256: file.sha256
    }))
  };

  await prepareOutputDir(outputDir);
  await fs.writeFile(path.join(outputDir, ARCHIVE_NAME), archive);
  await fs.writeFile(path.join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.writeFile(path.join(outputDir, 'README-package.md'), packageReadme(archiveHash, files.length, generatedAt));

  console.log(`[package] 已生成 ${path.join(outputDir, ARCHIVE_NAME)}`);
  console.log(`[package] 文件数 ${files.length}，SHA256 ${archiveHash}`);
  console.log(`[package] 清单 ${path.join(outputDir, 'manifest.json')}`);
  console.log(`[package] 说明 ${path.join(outputDir, 'README-package.md')}`);
}

main().catch((error) => {
  console.error(`[package] 失败：${error && error.message ? error.message : error}`);
  process.exitCode = 1;
});

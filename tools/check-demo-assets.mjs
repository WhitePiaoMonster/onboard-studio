#!/usr/bin/env node
/**
 * 演示素材检查（零依赖）。清单与命名见 docs/26-demo-assets.md。
 *
 * 用法：
 *   node tools/check-demo-assets.mjs                     # 列出状态，缺失不报错
 *   node tools/check-demo-assets.mjs --strict            # 必需项缺失时退出码 1
 *   node tools/check-demo-assets.mjs --dir <素材目录>
 *
 * 默认素材目录：<工作区>/04-项目文档/面试材料/演示素材
 * （即 onboard-studio 往上两级；若从解压包运行找不到该目录，会如实提示“未找到素材目录”。）
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const strict = args.includes('--strict');
const dirIndex = args.indexOf('--dir');
const assetsDir =
  dirIndex >= 0 && args[dirIndex + 1]
    ? resolve(args[dirIndex + 1])
    : resolve(ROOT, '..', '..', '04-项目文档', '面试材料', '演示素材');

// 关键文档（相对 onboard-studio 根目录）
const DOCS = [
  { label: '5 分钟演示脚本（docs/06）', path: join(ROOT, 'docs', '06-interview-demo.md') },
  { label: '演示素材清单（docs/26）', path: join(ROOT, 'docs', '26-demo-assets.md') },
  {
    label: '面试材料 09-演示脚本.md',
    path: join(ROOT, '..', '..', '04-项目文档', '面试材料', '09-演示脚本.md')
  }
];

// 素材清单：编号、名称、文件名关键词（任一命中即算找到）、是否必需
const ASSETS = [
  { id: '01', label: '工作台首页', matches: ['01-工作台'], required: true },
  { id: '02', label: '制度问答-育儿假引用', matches: ['02-制度问答'], required: true },
  { id: '03', label: '未知问题-未覆盖兜底', matches: ['03-未知问题', '03-未覆盖'], required: true },
  { id: '04', label: '敏感请求-拒答', matches: ['04-敏感'], required: true },
  { id: '05', label: '能力配置-禁用 Skill', matches: ['05-能力配置'], required: true },
  { id: '06', label: '任务详情-显式确认', matches: ['06-任务详情'], required: true },
  { id: '07', label: '签收-待 HR 确认', matches: ['07-签收'], required: true },
  { id: '08', label: '执行日志-回放', matches: ['08-执行日志'], required: true },
  { id: '09', label: '健康检查 hybrid-online', matches: ['09-健康检查'], required: false },
  { id: '10', label: '模型回退-执行追踪', matches: ['10-模型回退'], required: false },
  { id: '11', label: '作者页-边界说明', matches: ['11-作者页', '11-作品说明'], required: false },
  { id: 'V1', label: '5 分钟演示录屏（离线版）', matches: ['离线版'], required: true },
  { id: 'V2', label: '5 分钟演示录屏（混合模式）', matches: ['混合模式'], required: false }
];

function listFiles(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, acc);
    else if (entry.isFile()) acc.push(full);
  }
  return acc;
}

process.stdout.write(`[demo-assets] 素材目录：${assetsDir}\n`);
let files = [];
if (existsSync(assetsDir) && statSync(assetsDir).isDirectory()) {
  files = listFiles(assetsDir);
  process.stdout.write(`[demo-assets] 目录内文件数：${files.length}\n`);
} else {
  process.stdout.write('[demo-assets] 素材目录尚未创建（尚未生成截图/录屏时属正常）。\n');
}

let docOk = 0;
for (const doc of DOCS) {
  const ok = existsSync(doc.path);
  if (ok) docOk += 1;
  process.stdout.write(`${ok ? '[已就绪]' : '[缺失  ]'} 文档 ${doc.label}\n`);
}

let requiredTotal = 0;
let requiredOk = 0;
let optionalTotal = 0;
let optionalOk = 0;
for (const asset of ASSETS) {
  const found = files.find((file) => {
    const name = file.toLowerCase();
    return asset.matches.some((keyword) => name.includes(keyword.toLowerCase()));
  });
  if (asset.required) requiredTotal += 1;
  else optionalTotal += 1;
  if (found) {
    if (asset.required) requiredOk += 1;
    else optionalOk += 1;
  }
  const status = found ? '已就绪' : '缺失  ';
  const where = found ? relative(assetsDir, found) : asset.required ? '必需' : '可选';
  process.stdout.write(`[${status}] ${asset.id} ${asset.label}${found ? ` → ${where}` : `（${where}）`}\n`);
}

const missingRequired = requiredTotal - requiredOk;
const missingDocs = DOCS.length - docOk;
process.stdout.write(
  `\n[demo-assets] 必需素材 ${requiredOk}/${requiredTotal}，可选素材 ${optionalOk}/${optionalTotal}，关键文档 ${docOk}/${DOCS.length}\n`
);
if (missingRequired > 0 || missingDocs > 0) {
  process.stdout.write('[demo-assets] 仍有缺失项：请按 docs/26-demo-assets.md 补齐后重跑。\n');
  if (strict) process.exitCode = 1;
}

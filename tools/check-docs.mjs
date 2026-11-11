#!/usr/bin/env node
/**
 * 文档区配套门禁（模板 check-design 的补充）：
 *   1. 链接：root + docs/ 全部 Markdown 的相对链接必须可解析（零死链）
 *   2. 登记：docs/design 每篇进 DESIGN.md 索引；docs/status 每篇进 status/README；docs/legacy 迁移历史每篇进 legacy/README 台账（v0.3 模型文件 completed.md 与 ops/ 除外）
 *   3. 旧路径：现行文档（root 5 文件 + docs/status + docs/design）禁止出现 docs/archive/、docs/issues/ 旧路径
 *   4. legacy 状态行：每篇首部有「状态（归档 2026-11-10）」行，结局与台账一致
 *
 * 用法：node tools/check-docs.mjs
 * 退出码：0 全部通过；1 有错误。
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const problems = [];
const fail = (m) => problems.push(m);

const readText = (rel) => fs.readFileSync(path.resolve(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.resolve(root, rel));
const relOf = (abs) => path.relative(root, abs).replaceAll("\\", "/");
const isLegacy = (rel) => rel.startsWith("docs/legacy/");

// ── 收集检查范围内的 Markdown ─────────────────────────────────────────────
const mdFiles = [];
for (const e of fs.readdirSync(root, { withFileTypes: true })) {
  if (e.isFile() && e.name.endsWith(".md")) mdFiles.push(path.join(root, e.name));
}
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "docs-audit-2026-11-10") continue;
      walk(p);
    } else if (e.name.endsWith(".md")) mdFiles.push(p);
  }
};
walk(path.join(root, "docs"));

// ── 1. 链接 ──────────────────────────────────────────────────────────────
const linkPattern = /\]\(([^)]+)\)/g;
for (const file of mdFiles) {
  const rel = relOf(file);
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(linkPattern)) {
    let target = m[1].trim();
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const hash = target.indexOf("#");
    if (hash >= 0) target = target.slice(0, hash);
    if (target === "") continue;
    let abs;
    try {
      abs = path.resolve(path.dirname(file), decodeURI(target));
    } catch {
      fail(`${rel}: 链接无法解析 ${m[1]}`);
      continue;
    }
    if (!fs.existsSync(abs)) fail(`${rel}: 死链 -> ${m[1]}`);
  }
}

// ── 2. 登记 ──────────────────────────────────────────────────────────────
const designIndex = readText("DESIGN.md");
for (const f of fs.readdirSync(path.join(root, "docs/design")).filter((f) => f.endsWith(".md"))) {
  if (!designIndex.includes(`docs/design/${f}`)) fail(`DESIGN.md 未登记 docs/design/${f}`);
}
if (!exists("docs/status/README.md")) fail("缺 docs/status/README.md");
else {
  const statusIndex = readText("docs/status/README.md");
  for (const f of fs.readdirSync(path.join(root, "docs/status")).filter((f) => f.endsWith(".md") && f !== "README.md")) {
    if (!statusIndex.includes(f)) fail(`docs/status/README.md 未登记 ${f}`);
  }
}
if (!exists("docs/legacy/README.md")) fail("缺 docs/legacy/README.md");

// ── 3. 现行文档禁旧路径 ──────────────────────────────────────────────────
const currentFiles = mdFiles.map(relOf).filter((rel) => !isLegacy(rel));
for (const rel of currentFiles) {
  const text = readText(rel);
  if (text.includes("docs/archive/")) fail(`${rel}: 现行文档出现旧路径 docs/archive/`);
  if (text.includes("docs/issues/")) fail(`${rel}: 现行文档出现旧路径 docs/issues/`);
}

// ── 4. legacy 台账与状态行 ───────────────────────────────────────────────
if (exists("docs/legacy/README.md")) {
  const ledgerText = readText("docs/legacy/README.md");
  const ledger = new Map();
  for (const line of ledgerText.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((s) => s.trim());
    if (cells.length < 7) continue;
    if (!/^\d+$/.test(cells[0])) continue;
    const file = cells[1].replace(/^`|`$/g, "");
    ledger.set(file, cells[4]);
  }
  const legacyFiles = mdFiles
    .map(relOf)
    .filter((rel) => isLegacy(rel) && !rel.endsWith("/README.md") && rel !== "docs/legacy/completed.md" && !rel.startsWith("docs/legacy/ops/"));
  if (ledger.size !== legacyFiles.length) {
    fail(`legacy 台账 ${ledger.size} 行 ≠ legacy 文件 ${legacyFiles.length} 篇`);
  }
  for (const rel of legacyFiles) {
    if (!exists(rel)) {
      fail(`legacy 台账包含不存在的文件 ${rel}`);
      continue;
    }
    const short = rel.slice("docs/legacy/".length);
    const outcome = ledger.get(short);
    if (outcome === undefined) {
      fail(`legacy 台账未登记 ${short}`);
      continue;
    }
    const head = readText(rel).split(/\r?\n/).slice(0, 20).join("\n");
    const line = /\*\*状态（归档 \d{4}-\d{2}-\d{2}）\*\*：结局＝([^|]+)\| 依据＝([^|]+)\| 取代者＝([^|]+)\| 台账＝/.exec(head);
    if (line === null) {
      fail(`${rel}: 文首缺标准化状态行（结局/依据/取代者/台账）`);
      continue;
    }
    const stated = line[1].trim();
    if (stated !== outcome.trim()) fail(`${rel}: 状态行结局「${stated}」≠ 台账「${outcome.trim()}」`);
  }
}

// ── 结果 ─────────────────────────────────────────────────────────────────
if (problems.length > 0) {
  console.error(`[docs] 检查不通过（${problems.length} 项）：`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`[docs] 链接 / 登记 / 旧路径 / legacy 台账：全部通过 ✓（${mdFiles.length} 篇 Markdown）`);

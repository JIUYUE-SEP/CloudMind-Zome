#!/usr/bin/env node
/**
 * 文档体系「一键适配」脚本（v0.3）
 *
 * 用法（先按 README 把 skeleton 内容复制到项目根目录，再运行本脚本）：
 *   node tools/init-doc-system.mjs                       # 问答模式（推荐第一次用）
 *   node tools/init-doc-system.mjs --yes                 # 全默认，跳过问答
 *   node tools/init-doc-system.mjs --check               # 只检查现状，不改文件
 *   node tools/init-doc-system.mjs --dry-run --yes       # 只打印将要做什么，不改文件
 *
 * 常用参数（不传的项走问答 / 默认值）：
 *   --profile <名>        预设：prototype | library-cli | service | plugin | monorepo | docs-only
 *   --tier <档>           minimal | standard | full（通常由 profile 决定）
 *   --name "<项目名>"     替换 {{项目名}}，默认取目录名
 *   --position "<一句话>" 项目定位，替换{{一句话定位}}/{{一句话项目定位}}
 *   --date <YYYY-MM-DD>   替换 {{YYYY-MM-DD}}，默认今天
 *   --test-mode <模式>    count（数测试声明）| command（跑命令抓数字）| off（不检查测试数）
 *   --test-command "<cmd>" 项目测试命令（如 "pytest -q"、"node --test"）
 *   --test-dir / --test-ext / --test-call-pattern   mode=count 时的扫描配置
 *   --declaration-file <文件> / --declaration-pattern "<正则>"
 *   --command "<cmd>" / --command-pattern "<正则>"   mode=command 时抓数字
 *   --code-roots "<a,b>"  代码根目录（逗号分隔；纯文档项目留空）
 *   --require-code / --no-require-code
 *   --install-command "<cmd>"  安装依赖命令（写进 README 快速开始）
 *   --test-count <N>      当前测试数（写进 README 声明；不传则留占位符并提示）
 *   --max-current <N>     同时允许几个「当前操作」（默认 1；多人并行时调大，写进配置 ops.maxCurrent）
 *
 * 档位效果（v0.3：设计只存现状，计划定稿即冻结进 legacy）：
 *   minimal   只留 README / STATUS / CHANGELOG / AGENTS（无门禁、无设计合同、无 OP 模型）
 *   standard  保留现行设计与 check-design（日常门禁 + 提交门禁）+ 操作门禁 check-ops，不装测试数对账
 *   full      保留全部（含 check-test-count）
 *
 * 说明：本脚本只做「适配与裁剪」，不会碰你项目自己的源码；删除只针对骨架自带的示例文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.cwd()

// 最小档的四份自洽文档（直接内嵌，避免依赖外部模板文件；复选/升级时只需重新拷贝骨架）
const MINIMAL_TEMPLATES = {
  'README.md': [
    '# {{项目名}}',
    '',
    '> {{一句话定位：给谁、解决什么、不解决什么}}。',
    '',
    '## 快速开始',
    '',
    '```sh',
    '{{安装命令}}',
    '{{测试命令}}',
    '```',
    '',
    '## 文档',
    '',
    '- [STATUS](STATUS.md) — 当前状态与**唯一**数字来源',
    '- [CHANGELOG](CHANGELOG.md) — 版本历史',
    '',
    '**测试 {{测试数}} 项**（{{测试数}} 通过 / 0 失败 / 0 跳过）。',
    '',
    '> 本档位（最小）只有文档纪律，没有自动门禁；需要「文档与代码同提交」的检查时，改用标准/完整档。',
    '',
  ].join('\n'),
  'STATUS.md': [
    '# {{项目名}} 当前状态',
    '',
    '> **本文是当前状态的唯一事实来源**（覆写式：每次发布 / 验证 / 里程碑后重写整篇）。',
    '> 最后更新：{{YYYY-MM-DD}}',
    '',
    '## 版本与发布状态',
    '',
    '| 项 | 值 |',
    '|---|---|',
    '| 仓库 | `{{owner/repo}}` |',
    '| 工作树版本 | **{{x.y.z}}** |',
    '| 最新已发布 | {{—}} |',
    '',
    '## 质量现状（实测，{{YYYY-MM-DD}}）',
    '',
    '| 项目 | 结果 |',
    '|---|---|',
    '| 单测 | **{{N}} 测试 / {{P}} 通过 / {{F}} 失败 / {{S}} 跳过** |',
    '',
    '## 下一个里程碑',
    '',
    '**{{里程碑}}**：{{一句话目标与验收口径}}。',
    '',
    '## 验证与复现',
    '',
    '```sh',
    '{{测试命令}}',
    '```',
    '',
    '> 数字只在这里维护；其它文档引用而不抄写。',
    '',
  ].join('\n'),
  'CHANGELOG.md': [
    '# Changelog',
    '',
    '格式：版本 — 日期 / 主题；未发布版本置顶并标注「未发布」。只记录**版本级事实**（改了什么、为什么），当前数字与验证状态以 [STATUS.md](STATUS.md) 为准；详细实现见对应提交。',
    '',
    '## 0.1.0 — 未发布（{{YYYY-MM-DD}}，{{主题}}）',
    '',
    '> 发布物（如有）：{{tag / Release / 包名}}；验证状态：{{通过哪个门禁、日志在哪}}。',
    '',
    '- **{{变更一}}**：{{做了什么、为什么}}。',
    '- **{{变更二}}**：{{…}}。',
    '- **测试**：{{N}} 项 / {{P}} 通过 / {{F}} 失败 / {{S}} 跳过。',
    '',
  ].join('\n'),
  'AGENTS.md': [
    '# AGENTS.md',
    '',
    '> 本文件是本仓库 AI agent 指引的**唯一来源**；新增指引只改这里，不要再建 `CLAUDE.md` / Cursor rules / 多份规则文件。',
    '> 所有数字（测试数 / 版本状态）以 [STATUS.md](STATUS.md) 为准，本文件不复述。',
    '',
    '## 项目速览',
    '',
    '- {{一句话定位：给谁、解决什么、不解决什么}}。',
    '- 技术栈 / 运行环境：{{语言、版本、包管理器}}。',
    '- 发布方式：{{tag + Release / 包管理器}}。',
    '',
    '## 命令',
    '',
    '```sh',
    '{{测试命令}}          # 跑测试',
    '```',
    '',
    '门禁失败先修根因，不要绕过。',
    '',
    '## 代码地图',
    '',
    '| 路径 | 职责 |',
    '|---|---|',
    '| `{{源码目录}}` | {{主要模块}} |',
    '| `{{测试目录}}` | {{测试组织}} |',
    '',
    '## 约定',
    '',
    '- **数字必须实测**：测试数、版本状态只写 `STATUS.md`，禁止"大概 / 估计"。',
    '- **行为变更必须有测试**；测试全绿才算完成。',
    '- **提交信息**：`feat(scope): …` / `fix(scope): …` / `docs(scope): …` / `release: …` / `chore: …`。',
    '',
    '## 边界',
    '',
    '**总是做**',
    '',
    '- 改行为就加改测试，并让测试全绿',
    '- 数字变了同步 `STATUS.md`；版本级事实更新 `CHANGELOG.md`',
    '- 提交前扫一遍本机路径、用户名、密钥、真实用户数据',
    '',
    '**先问用户**',
    '',
    '- `git push`、打 tag、建 Release、改仓库可见性、删库',
    '- 新增依赖',
    '- 破坏性接口变更：对外 API、配置键、存储格式',
    '',
    '**绝不做**',
    '',
    '- 提交本机路径、个人身份信息、密钥、真实用户数据',
    '- 手改生成物；`force-push`、重写已发布历史',
    '',
    '## 完成后自检',
    '',
    '1. 测试全绿。',
    '2. 测试数 / 版本状态与 `STATUS.md` 一致，版本级事实补进 `CHANGELOG.md`。',
    '3. 提交里没有本机信息、密钥、真实数据。',
    '',
  ].join('\n'),
}

const PROFILES = {
  prototype: { label: '原型 / 一次性脚本', tier: 'minimal', testMode: 'off', requireCode: false, codeRoots: '' },
  'library-cli': { label: '库 / CLI 工具', tier: 'standard', testMode: 'count', requireCode: true, codeRoots: 'src' },
  service: { label: '服务 / 应用', tier: 'standard', testMode: 'count', requireCode: true, codeRoots: 'src' },
  plugin: { label: '插件 / 扩展', tier: 'full', testMode: 'count', requireCode: true, codeRoots: 'src' },
  monorepo: { label: '多包仓库（monorepo）', tier: 'full', testMode: 'count', requireCode: true, codeRoots: 'packages' },
  'docs-only': { label: '纯文档 / 知识库', tier: 'standard', testMode: 'off', requireCode: false, codeRoots: '' },
}
const PROFILE_ORDER = ['library-cli', 'service', 'plugin', 'monorepo', 'docs-only', 'prototype']
const TIERS = ['minimal', 'standard', 'full']

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : null
}
const has = (name) => args.includes(name)
const today = new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD（本地时区）

if (has('--help') || has('-h')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ \* ?/gm, ''))
  process.exit(0)
}

// ── 收集参数（命令行 > 问答 > 默认值）──────────────────────────────────────
const opts = {
  profile: flag('--profile'),
  tier: flag('--tier'),
  name: flag('--name'),
  position: flag('--position'),
  date: flag('--date') ?? today,
  testMode: flag('--test-mode'),
  testCommand: flag('--test-command'),
  testDir: flag('--test-dir'),
  testExt: flag('--test-ext'),
  testCallPattern: flag('--test-call-pattern'),
  declarationFile: flag('--declaration-file'),
  declarationPattern: flag('--declaration-pattern'),
  command: flag('--command'),
  commandPattern: flag('--command-pattern'),
  codeRoots: flag('--code-roots'),
  requireCode: has('--require-code') ? true : has('--no-require-code') ? false : null,
  installCommand: flag('--install-command'),
  testCount: flag('--test-count') !== null ? Number(flag('--test-count')) : null,
  maxCurrent: flag('--max-current') !== null ? Number(flag('--max-current')) : null,
  dryRun: has('--dry-run'),
  check: has('--check'),
  yes: has('--yes'),
}

const configPath = path.join(ROOT, 'doc-system.config.json')
const hasSkeleton = fs.existsSync(configPath) && fs.existsSync(path.join(ROOT, 'tools', 'check-design.mjs'))
if (!fs.existsSync(configPath)) {
  console.error('init-doc-system: 当前目录没有 doc-system.config.json。')
  console.error('  请先把 skeleton/ 里的内容复制到项目根目录，再在本目录运行本脚本。')
  process.exit(2)
}
let config = {}
try {
  config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''))
} catch (e) {
  console.error(`init-doc-system: 配置文件不是合法 JSON（${e.message}）`)
  process.exit(2)
}

// 模板版本：骨架根目录的 TEMPLATE_VERSION 是权威值
let templateVersion = '0.3.1'
try {
  const v = fs.readFileSync(path.join(ROOT, 'TEMPLATE_VERSION'), 'utf8').trim()
  if (v !== '') templateVersion = v
} catch {
  /* 老项目没有这个文件时用默认值 */
}

// ── --check：只体检，不改文件 ─────────────────────────────────────────────
if (opts.check) {
  let bad = 0
  const cfg = config
  const tier = cfg.template?.tier ?? 'standard'
  console.log(`当前配置：档位=${tier}，项目类型=${cfg.template?.profile ?? '未设置'}，测试数模式=${cfg.testCount?.mode ?? 'count'}`)
  const cfgVersion = cfg.template?.version ?? '（未记录）'
  console.log(
    cfgVersion === templateVersion
      ? `模板版本：${templateVersion}（最新 ✓）`
      : `模板版本：配置 ${cfgVersion}，骨架 ${templateVersion}（不一致；按 UPGRADING.md 升级）`,
  )
  const stray = []
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules') continue
      const p = path.join(dir, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (/\.(md|json)$/.test(ent.name)) {
        const text = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')
        const m = text.match(/\{\{[^}]{1,40}\}\}/g)
        if (m) stray.push({ file: path.relative(ROOT, p), tokens: [...new Set(m)].slice(0, 5), count: m.length })
      }
    }
  }
  try {
    walk(ROOT)
  } catch {
    /* ignore */
  }
  if (stray.length === 0) console.log('占位符：没有残留 ✓')
  else {
    console.log(`占位符：还有 ${stray.length} 个文件残留 {{…}}（只是提示，按需填写；不影响下面的门禁结论）：`)
    for (const s of stray.slice(0, 10)) console.log(`  - ${s.file}: ${s.tokens.join(' ')}`)
  }
  const run = (argv) => {
    // 用临时文件接收输出：受限沙箱里子进程管道 stdio 可能被禁，临时文件最稳
    const tmp = path.join(tmpdir(), `init-check-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.out`)
    let fd
    try {
      fd = fs.openSync(tmp, 'w')
      const r = spawnSync(process.execPath, argv, { cwd: ROOT, stdio: ['ignore', fd, fd] })
      return { status: r.status, out: fs.readFileSync(tmp, 'utf8').trim() }
    } finally {
      try {
        if (fd !== undefined) fs.closeSync(fd)
      } catch {
        /* ignore */
      }
      try {
        fs.unlinkSync(tmp)
      } catch {
        /* ignore */
      }
    }
  }
  if (fs.existsSync(path.join(ROOT, 'tools', 'check-design.mjs'))) {
    const r = run(['tools/check-design.mjs'])
    console.log(`日常门禁：${r.status === 0 ? '通过 ✓' : '未通过 ✗'}`)
    if (r.status !== 0) {
      bad++
      console.log(r.out.split(/\r?\n/).slice(0, 8).map((l) => `  ${l}`).join('\n'))
    }
  } else {
    console.log('设计门禁：未安装（minimal 档位正常）')
  }
  if (fs.existsSync(path.join(ROOT, 'tools', 'check-ops.mjs'))) {
    const r = run(['tools/check-ops.mjs'])
    console.log(`操作门禁：${r.status === 0 ? '通过 ✓' : '未通过 ✗'}`)
    if (r.status !== 0) {
      bad++
      console.log(r.out.split(/\r?\n/).slice(0, 8).map((l) => `  ${l}`).join('\n'))
    }
  }
  if (fs.existsSync(path.join(ROOT, 'tools', 'check-test-count.mjs')) && (config.testCount?.mode ?? 'count') !== 'off') {
    const r = run(['tools/check-test-count.mjs'])
    console.log(`测试数对账：${r.status === 0 ? '通过 ✓' : '未通过 ✗'}`)
    if (r.status !== 0) {
      bad++
      console.log(r.out.split(/\r?\n/).slice(0, 6).map((l) => `  ${l}`).join('\n'))
    }
  }
  process.exit(bad === 0 ? 0 : 1)
}

// ── 问答 ────────────────────────────────────────────────────────────────
async function ask() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const q = async (text, def) => {
    const a = (await rl.question(`${text}${def ? `（默认 ${def}）` : ''}：`)).trim()
    return a === '' ? def : a
  }
  try {
    if (!opts.profile) {
      console.log('\n项目类型：')
      PROFILE_ORDER.forEach((k, i) => console.log(`  ${i + 1}. ${PROFILES[k].label}`))
      const pick = await q('选一个', '1')
      const key = PROFILE_ORDER[Number(pick) - 1]
      opts.profile = PROFILES[key] ? key : 'library-cli'
    }
    opts.name = opts.name ?? (await q('项目名', path.basename(ROOT)))
    opts.position = opts.position ?? (await q('一句话定位（给谁、解决什么）', ''))
    if (opts.testCount === null) {
      const n = await q('现在有多少个测试（写进 README，可先留空）', '')
      opts.testCount = n === '' ? -1 : Number(n)
    }
    if (!opts.testCommand && !opts.testMode) {
      const tm = await q('测试数怎么对账？1=数源码(近似) 2=跑命令抓数字(推荐) 3=不检查', '1')
      opts.testMode = tm === '2' ? 'command' : tm === '3' ? 'off' : 'count'
      if (opts.testMode === 'command') {
        opts.testCommand = await q('测试命令（如 "pytest -q"）', '')
      } else if (opts.testMode === 'count') {
        opts.testCommand = await q('跑测试的命令（如 "node --test"、"pytest"）', '')
      }
    }
  } finally {
    rl.close()
  }
}
if (!opts.yes && process.stdin.isTTY) await ask()

const profile = PROFILES[opts.profile] ? opts.profile : 'library-cli'
const P = PROFILES[profile]
const tier = opts.tier && TIERS.includes(opts.tier) ? opts.tier : P.tier
const testMode = opts.testMode && ['count', 'command', 'off'].includes(opts.testMode) ? opts.testMode : P.testMode
const requireCode = opts.requireCode === null ? P.requireCode : opts.requireCode
const codeRoots = (opts.codeRoots ?? P.codeRoots) ?? ''
const name = opts.name ?? path.basename(ROOT)
const date = opts.date
const position = opts.position ?? ''
const testCount = Number.isInteger(opts.testCount) ? opts.testCount : null
const installCommand = opts.installCommand ?? null
const maxCurrentRaw = opts.maxCurrent ?? config.ops?.maxCurrent ?? 1
const maxCurrent = Number.isInteger(Number(maxCurrentRaw)) && Number(maxCurrentRaw) >= 1 ? Number(maxCurrentRaw) : 1
if (!(Number.isInteger(Number(maxCurrentRaw)) && Number(maxCurrentRaw) >= 1)) {
  console.warn(`init-doc-system: --max-current / ops.maxCurrent=${maxCurrentRaw} 无效（应为 ≥1 的整数），按 1 处理。`)
}

const plan = []
let warned = 0
const warn = (msg) => {
  warned++
  console.log(`  ! ${msg}`)
}
const write = (rel, content) => {
  plan.push(`写入 ${rel}`)
  if (opts.dryRun) return
  const abs = path.join(ROOT, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf8')
}
const removeIfSkeleton = (rel, marker) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return
  const text = fs.readFileSync(abs, 'utf8')
  if (marker !== null && !text.includes(marker)) {
    warn(`${rel} 看起来被你改过（没找到骨架标记），跳过删除；如确实不要请手动删`)
    return
  }
  plan.push(`删除 ${rel}`)
  if (!opts.dryRun) fs.rmSync(abs, { force: true, recursive: true })
}
const replaceIn = (rel, find, replacement) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return false
  const text = fs.readFileSync(abs, 'utf8')
  if (!text.includes(find)) {
    warn(`${rel} 里没找到预期内容，跳过一处修改（你可能已改过；请按 README 自行同步）`)
    return false
  }
  plan.push(`修改 ${rel}`)
  if (!opts.dryRun) fs.writeFileSync(abs, text.replace(find, replacement), 'utf8')
  return true
}
// 固定标记替换：模板用 <!-- init:NAME:start --> … <!-- init:NAME:end --> 圈出 init 负责的段。
// 这样模板文案怎么改，init 都不用跟着改字符串；找不到标记时回退到逐字匹配（兼容旧骨架）。
const replaceMarkerBlock = (rel, name, replacement) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return false
  const text = fs.readFileSync(abs, 'utf8')
  const start = `<!-- init:${name}:start -->`
  const end = `<!-- init:${name}:end -->`
  const i = text.indexOf(start)
  if (i < 0) return false
  const j = text.indexOf(end, i + start.length)
  if (j < 0) return false
  plan.push(`修改 ${rel}`)
  if (!opts.dryRun) {
    fs.writeFileSync(abs, text.slice(0, i) + start + '\n' + replacement + '\n' + end + text.slice(j + end.length), 'utf8')
  }
  return true
}
const replaceBlockOrText = (rel, name, find, replacement) =>
  replaceMarkerBlock(rel, name, replacement) || replaceIn(rel, find, replacement)
// 幂等替换：内容已不存在时静默跳过（例如第二次跑 init，某行已被删掉）
const replaceInIfPresent = (rel, find, replacement) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return false
  if (!fs.readFileSync(abs, 'utf8').includes(find)) return false
  return replaceIn(rel, find, replacement)
}
const fillPlaceholders = (rel) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return
  let text = fs.readFileSync(abs, 'utf8')
  const before = text
  text = text.replaceAll('{{项目名}}', name).replaceAll('{{YYYY-MM-DD}}', date)
  if (position) {
    text = text
      .replaceAll('{{一句话定位：给谁、解决什么、不解决什么}}', position)
      .replaceAll('{{一句话项目定位}}', position)
  }
  if (text !== before) {
    plan.push(`填占位符 ${rel}`)
    if (!opts.dryRun) fs.writeFileSync(abs, text, 'utf8')
  }
}

// ── 计算要写进文档的命令段 ───────────────────────────────────────────────
const runTest = opts.testCommand ?? (testMode === 'off' ? null : codeRoots ? 'node --test' : null)
const gateDaily = 'node tools/check-design.mjs'
const gateOps = 'node tools/check-ops.mjs'
const gateCommit = 'node tools/check-design.mjs --history --strict'
const gateCount = 'node tools/check-test-count.mjs'
const hasGates = tier !== 'minimal'
const hasCountGate = hasGates && tier === 'full' && testMode !== 'off'
const cmdLines = []
if (runTest) cmdLines.push(`${runTest}                                     # 跑测试`)
if (hasGates) {
  cmdLines.push(`${gateDaily}                     # 日常门禁（现行设计结构）`)
  cmdLines.push(`${gateOps}                        # 操作门禁（编号 / 队列 / 完成登记）`)
  cmdLines.push(`${gateCommit}  # 提交门禁（日常门禁 + 同提交纪律，发布/合并）`)
}
if (hasCountGate) cmdLines.push(`${gateCount}                 # 测试数对账`)
const commandBlock = cmdLines.join('\n')
const dailyGate = [runTest, gateDaily, hasGates ? gateOps : null, hasCountGate ? gateCount : null].filter(Boolean)
const dailyGateText = dailyGate.length > 0 ? dailyGate.map((x) => `\`${x}\``).join(' + ') : '（未配置）'
const testCountLine =
  testCount !== null && testCount >= 0
    ? `**测试 ${testCount} 项**（${testCount} 通过 / 0 失败 / 0 跳过）。`
    : `**测试 {{N}} 项**（{{P}} 通过 / {{F}} 失败 / {{S}} 跳过）。`

// ── minimal 档：写入自洽的四份文档，删掉设计合同与工具 ─────────────────────
if (tier === 'minimal') {
  const files = ['README.md', 'STATUS.md', 'CHANGELOG.md', 'AGENTS.md']
  const vars = {
    '{{测试命令}}': runTest ?? '{{测试命令}}',
    '{{安装命令}}': installCommand ?? '{{安装命令}}',
    '{{源码目录}}': codeRoots || '{{源码目录}}',
    '{{测试目录}}': opts.testDir ?? 'test',
    '{{测试数}}': testCount !== null && testCount >= 0 ? String(testCount) : '{{N}}',
  }
  for (const f of files) {
    const tpl = MINIMAL_TEMPLATES[f]
    let text = tpl.replaceAll('{{项目名}}', name).replaceAll('{{YYYY-MM-DD}}', date)
    if (position) text = text.replaceAll('{{一句话定位：给谁、解决什么、不解决什么}}', position)
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(k, v)
    if (f === 'README.md') text = text.replace('{{测试数}}', testCount !== null && testCount >= 0 ? String(testCount) : '{{N}}')
    write(f, text)
  }
  for (const [rel, marker] of [
    ['DESIGN.md', '# {{项目名}} 设计总览'],
    ['NEXT_STEPS.md', '# 下一步'],
    ['docs/design/01-example.md', 'title: "示例机制"'],
    ['docs/design/.baseline', 'ROOT'],
    ['docs/legacy/README.md', '冻结档案区'],
    ['docs/legacy/completed.md', '操作完成登记'],
    ['docs/legacy/ops/README.md', '定稿计划'],
    ['docs/ops/README.md', '计划草稿'],
    ['src/example.js', '§1 示例机制'],
    ['test/example.test.mjs', '§1 两个数相加'],
    ['package.json', 'doc-system-skeleton'],
    ['tools/check-design.mjs', '设计文档门禁'],
    ['tools/check-ops.mjs', '操作门禁'],
    ['tools/check-test-count.mjs', '测试数声明'],
    ['tools/init-doc-system.mjs', '一键适配'],
    ['TEMPLATE_VERSION', null],
    ['doc-system.config.json', null],
  ]) {
    removeIfSkeleton(rel, marker)
  }
  const tplDir = path.join(ROOT, 'tools', 'init-templates')
  if (fs.existsSync(tplDir)) {
    plan.push('删除 tools/init-templates')
    if (!opts.dryRun) fs.rmSync(tplDir, { recursive: true, force: true })
  }
  for (const dir of ['tools', 'docs/design', 'docs/legacy/ops', 'docs/legacy', 'docs/ops', 'docs', 'src', 'test']) {
    const abs = path.join(ROOT, dir)
    if (fs.existsSync(abs) && fs.readdirSync(abs).length === 0) {
      plan.push(`删除空目录 ${dir}`)
      if (!opts.dryRun) fs.rmdirSync(abs)
    }
  }
  console.log('\n最小档：只保留 README / STATUS / CHANGELOG / AGENTS（无门禁、无设计合同）。')
} else {
  // ── standard / full：改配置、换命令段、按需去掉测试数对账 ───────────────
  const oldDesign = config.design ?? {}
  const nextConfig = {
    $comment:
      '文档体系配置 v0.3。路径相对项目根目录（运行脚本时的工作目录）。可用 tools/init-doc-system.mjs 重新生成/裁剪。',
    template: { version: templateVersion, tier, profile },
    design: {
      designDir: oldDesign.designDir ?? 'docs/design',
      indexFile: oldDesign.indexFile ?? 'DESIGN.md',
      indexHeading: oldDesign.indexHeading ?? '## 设计树索引',
      baselineFile: oldDesign.baselineFile ?? 'docs/design/.baseline',
      requireCode,
      codeRoots: codeRoots === '' ? [] : codeRoots.split(',').map((s) => s.trim()).filter(Boolean),
      sectionIdRule: oldDesign.sectionIdRule ?? (oldDesign.requireContinuousSectionIds === false ? 'none' : 'increasing'),
    },
    ops: {
      draftDir: config.ops?.draftDir ?? 'docs/ops',
      legacyDir: config.ops?.legacyDir ?? 'docs/legacy/ops',
      queueFile: config.ops?.queueFile ?? 'NEXT_STEPS.md',
      completedFile: config.ops?.completedFile ?? 'docs/legacy/completed.md',
      maxCurrent,
    },
    testCount: {
      ...(config.testCount ?? {}),
      mode: testMode,
      declarationFile: opts.declarationFile ?? config.testCount?.declarationFile ?? config.testCount?.readme ?? 'README.md',
      declarationPattern: opts.declarationPattern ?? config.testCount?.declarationPattern ?? '测试 (\\d+) 项',
      command: opts.command ?? (testMode === 'command' ? opts.testCommand : null) ?? config.testCount?.command ?? null,
      commandPattern: opts.commandPattern ?? config.testCount?.commandPattern ?? null,
      testDir: opts.testDir ?? config.testCount?.testDir ?? 'test',
      testExt: opts.testExt ?? config.testCount?.testExt ?? '.test.mjs',
      testCallPattern: opts.testCallPattern ?? config.testCount?.testCallPattern ?? '\\btest\\(',
    },
  }
  delete nextConfig.testCount.readme
  write('doc-system.config.json', `${JSON.stringify(nextConfig, null, 2)}\n`)

  if (tier === 'standard') {
    removeIfSkeleton('tools/check-test-count.mjs', '测试数')
  }
  if (testMode === 'off') {
    removeIfSkeleton('tools/check-test-count.mjs', '测试数')
  }

  // package.json（若项目没有 Node 但门禁仍靠 Node，保留为门禁壳）
  const pkgPath = path.join(ROOT, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''))
    const steps = []
    if (runTest) steps.push(runTest)
    if (hasGates) steps.push(gateDaily, gateOps)
    if (hasCountGate) steps.push(gateCount)
    pkg.scripts = pkg.scripts ?? {}
    pkg.scripts.test = steps.join(' && ')
    pkg.scripts['check:design'] = gateDaily
    pkg.scripts['check:design:history'] = gateCommit
    if (hasGates) pkg.scripts['check:ops'] = gateOps
    else delete pkg.scripts['check:ops']
    if (hasCountGate) pkg.scripts['check:tests'] = gateCount
    else delete pkg.scripts['check:tests']
    write('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
  }

  // 文档命令段：AGENTS / STATUS / README
  const singleTestNote =
    runTest && runTest.includes('node --test')
      ? '只跑单个测试文件：`node --test test/<name>.test.mjs`。门禁失败先修根因，不要绕过。'
      : '门禁失败先修根因，不要绕过。只跑单个测试文件：按你项目测试框架的用法。'
  replaceBlockOrText(
    'AGENTS.md',
    'commands',
    '```sh\nnode --test                                     # 跑测试\nnode tools/check-design.mjs                     # 日常门禁（现行设计结构）\nnode tools/check-ops.mjs                        # 操作门禁（编号 / 队列 / 完成登记）\nnode tools/check-design.mjs --history --strict  # 提交门禁（日常门禁 + 同提交纪律，发布/合并）\nnode tools/check-test-count.mjs                 # 测试数对账（可选）\n```',
    '```sh\n' + commandBlock + '\n```',
  )
  replaceBlockOrText(
    'AGENTS.md',
    'test-note',
    '只跑单个测试文件：`node --test test/<name>.test.mjs`。门禁失败先修根因，不要绕过。',
    singleTestNote,
  )
  replaceBlockOrText(
    'STATUS.md',
    'verify',
    '```sh\nnode --test\nnode tools/check-design.mjs\nnode tools/check-ops.mjs\nnode tools/check-test-count.mjs\nnode tools/check-design.mjs --history --strict      # 提交门禁：日常门禁 + 同提交纪律\n```',
    '```sh\n' + commandBlock + '\n```',
  )
  replaceInIfPresent(
    'STATUS.md',
    '| 单测 | **{{N}} 测试 / {{P}} 通过 / {{F}} 失败 / {{S}} 跳过**（{{M}} 个测试文件） |\n| 日常门禁 | {{通过 / N 项失败}} |\n| 操作门禁（编号 / 队列 / 登记） | {{通过 / N 项失败}} |\n| 提交门禁（同提交纪律） | {{K}} 个提交，漂移 0 |\n| 测试数对账（可选） | {{通过 / 不一致}} |',
    [
      '| 单测 | **{{N}} 测试 / {{P}} 通过 / {{F}} 失败 / {{S}} 跳过**（{{M}} 个测试文件） |',
      '| 日常门禁 | {{通过 / N 项失败}} |',
      '| 操作门禁（编号 / 队列 / 登记） | {{通过 / N 项失败}} |',
      '| 提交门禁（同提交纪律） | {{K}} 个提交，漂移 0 |',
      hasCountGate ? '| 测试数对账 | {{通过 / 不一致}} |' : null,
    ]
      .filter(Boolean)
      .join('\n'),
  )
  const verifyOld =
    '日常门禁：`npm test`（测试 + 日常门禁 + 操作门禁 + 测试数对账）。\n发布/合并门禁：`node tools/check-design.mjs --history --strict`（提交门禁：日常门禁 + 同提交纪律）。\n\n**测试 2 项**（2 通过 / 0 失败 / 0 跳过）。'
  const verifyNew = [
    `日常门禁：${dailyGateText}。`,
    `发布/合并门禁：\`${gateCommit}\`（提交门禁：日常门禁 + 同提交纪律）。`,
    '',
    testCountLine,
  ].join('\n')
  replaceBlockOrText('README.md', 'verify', verifyOld, verifyNew)
  replaceBlockOrText(
    'README.md',
    'quickstart',
    '```sh\nnpm install\nnpm test\n```',
    '```sh\n' + [installCommand, runTest].filter(Boolean).join('\n') + '\n```',
  )

  if (!requireCode) {
    for (const rel of fs.readdirSync(path.join(ROOT, 'docs', 'design')).filter((f) => f.endsWith('.md'))) {
      const p = path.join('docs', 'design', rel)
      if (fs.readFileSync(path.join(ROOT, p), 'utf8').includes('code: [src/example.js]')) {
        replaceIn(p, 'code: [src/example.js]', 'code: []')
        replaceIn('DESIGN.md', '| `src/example.js` |', '| — |')
      }
    }
  }
  // 模板已内嵌进本脚本，清掉旧的 init-templates 目录（老副本升级时才会存在）
  const tplDir = path.join(ROOT, 'tools', 'init-templates')
  if (fs.existsSync(tplDir)) {
    plan.push('删除 tools/init-templates（模板已内嵌到脚本）')
    if (!opts.dryRun) fs.rmSync(tplDir, { recursive: true, force: true })
  }
}

// ── 全项目填占位符（minimal 已单独处理，避免覆盖）────────────────────────
if (tier !== 'minimal') {
  const walkMd = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'tools') continue
      const p = path.join(dir, ent.name)
      if (ent.isDirectory()) walkMd(p)
      else if (ent.name.endsWith('.md')) fillPlaceholders(path.relative(ROOT, p))
    }
  }
  walkMd(ROOT)
}

// ── 结果与提示 ───────────────────────────────────────────────────────────
console.log(`\n档位=${tier}  类型=${profile}（${P.label}）  测试数模式=${testMode}  代码根=${codeRoots || '（无）'}  当前操作上限=${maxCurrent}`)
if (opts.dryRun) {
  console.log('\n[dry-run] 将要执行（未改任何文件）：')
  for (const p of plan) console.log(`  - ${p}`)
  process.exit(0)
}
console.log(`\n已执行 ${plan.length} 项操作。`)
if (warned > 0) console.log(`有 ${warned} 处需要你手动看一眼（见上面 ! 提示）。`)
if (testCount === null || testCount < 0) {
  console.log(
    hasCountGate
      ? '提醒：README 里的测试数还留着 {{N}} 占位符，填完之后 `node tools/check-test-count.mjs` 才会通过。'
      : '提醒：README 里的测试数还留着 {{N}} 占位符，请按实际情况填写。',
  )
}
console.log('\n下一步：')
if (hasGates) console.log('  1. 跑 `node tools/check-design.mjs` 看日常门禁是否通过，`node tools/check-ops.mjs` 看操作门禁')
else console.log('  1. 最小档没有门禁；以后需要设计合同时，把 skeleton 的 DESIGN.md / docs/ / tools/ 加回来再跑本脚本')
if (hasCountGate) console.log('  2. 跑 `node tools/check-test-count.mjs` 对账测试数')
if (hasGates) console.log(`  ${hasCountGate ? '3' : '2'}. 提交后用 \`${gateCommit}\` 开同提交纪律（.baseline 已是 ROOT）`)
console.log(
  hasGates
    ? '\n随时可用 `node tools/init-doc-system.mjs --check` 体检，`--dry-run` 预览。'
    : '\n最小档没有门禁脚本，`--check` 不可用；要升级请重新拷贝骨架后再跑本脚本。',
)

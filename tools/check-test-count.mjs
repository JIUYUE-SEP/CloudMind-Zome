#!/usr/bin/env node
/**
 * 测试数门禁：STATUS.md 的「测试规模」声明 ↔ 最近一次测试运行产出的权威 JSON 报告。
 *
 * 为什么不数 `test(`：字面计数对 `it.each` 展开、条件跳过（`it.skipIf`）、
 * describe 折叠都不可靠——实测 engine 字面计数约 1760，而 vitest 实际执行 1830。
 * 权威口径只有一个：测试运行器自己产出的报告。
 *
 * 口径（唯一来源）：
 *   - engine / web：`vitest run --reporter=json --outputFile=…` 报告
 *       用例数 = numTotalTests（含 skipped）；文件数 = testResults.length
 *   - e2e：`playwright test --list --reporter=json` 现场收集（不启动服务/浏览器）
 *       用例数 = 递归 suites[].tests 之和
 *   - sidecar：默认 SKIP（需 Rust 工具链）；`--with-cargo` 时 `cargo test -- --list` 计数
 *
 * 前置：`pnpm test` / `pnpm test:coverage` 已在各包 test 脚本里写报告到 `.tmp/`。
 * 用法：node tools/check-test-count.mjs [--with-cargo]
 * 退出码：0 通过（或无可比项）；1 缺报告/数字不一致；2 读取或解析失败。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const withCargo = process.argv.includes('--with-cargo')
const problems = []
const warnings = []
const fail = (msg) => problems.push(msg)

const rel = (abs) => path.relative(root, abs).replaceAll('\\', '/')

// ── git/CLI 输出捕获：受限沙箱下管道 stdio 可能被禁，改走临时文件 ───────────
function captureFile(cmd, args, cwd) {
  const tmp = path.join(os.tmpdir(), `check-test-count-${process.pid}-${Date.now()}.out`)
  const fd = fs.openSync(tmp, 'w')
  try {
    execFileSync(cmd, args, { cwd, stdio: ['ignore', fd, 'ignore'] })
  } finally {
    fs.closeSync(fd)
  }
  try {
    return fs.readFileSync(tmp, 'utf8')
  } finally {
    fs.unlinkSync(tmp)
  }
}

function newestMtimeMs(dir) {
  let newest = 0
  const walk = (d) => {
    let entries
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(test|spec)\.(ts|tsx|mts|js)$/.test(e.name)) {
        const t = fs.statSync(p).mtimeMs
        if (t > newest) newest = t
      }
    }
  }
  walk(dir)
  return newest
}

// ── 1. 读 STATUS.md 的声明 ───────────────────────────────────────────────
function parseStatus() {
  const file = path.join(root, 'STATUS.md')
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    fail(`读不到 STATUS.md（${e.code ?? e.message}）；它是测试数字的唯一维护点`)
    return null
  }
  const rows = new Map()
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map((s) => s.trim())
    if (cells.length < 2) continue
    rows.set(cells[0], cells[1])
  }
  const pick = (key) => {
    for (const [k, v] of rows) if (k.includes(key)) return { key: k, value: v }
    return null
  }
  const engine = pick('engine 单测')
  const web = pick('web 单测')
  const sidecar = pick('sidecar')
  const e2e = pick('e2e')
  const out = {}
  for (const [name, row] of [
    ['engine', engine],
    ['web', web],
    ['sidecar', sidecar],
    ['e2e', e2e],
  ]) {
    if (row === null) {
      fail(`STATUS.md「质量现状」表找不到「${name}」行`)
      continue
    }
    out[name] = { cell: row.value, raw: row.key }
  }
  if (problems.length > 0) return null

  const engineM = /(\d+)\s*文件\s*\/\s*(\d+)\s*用例/.exec(out.engine.cell)
  if (engineM === null) fail(`STATUS.md engine 行格式无法解析（期望「N 文件 / M 用例」）：${out.engine.cell}`)
  else out.engine.files = Number(engineM[1]), out.engine.cases = Number(engineM[2])

  const webM = /(\d+)\s*文件\s*\/\s*(\d+)\s*用例/.exec(out.web.cell)
  if (webM === null) fail(`STATUS.md web 行格式无法解析（期望「N 文件 / M 用例」）：${out.web.cell}`)
  else out.web.files = Number(webM[1]), out.web.cases = Number(webM[2])

  const sidecarM = /(\d+)\s*用例/.exec(out.sidecar.cell)
  if (sidecarM === null) fail(`STATUS.md sidecar 行格式无法解析（期望「… N 用例」）：${out.sidecar.cell}`)
  else out.sidecar.cases = Number(sidecarM[1])

  const e2eM = /(\d+)\s*例/.exec(out.e2e.cell)
  if (e2eM === null) fail(`STATUS.md e2e 行格式无法解析（期望「Playwright N 例」）：${out.e2e.cell}`)
  else out.e2e.cases = Number(e2eM[1])

  return problems.length > 0 ? null : out
}

// ── 2. 读 vitest JSON 报告 ────────────────────────────────────────────────
function readVitest(label, artifact) {
  if (!fs.existsSync(artifact)) {
    fail(
      `缺 ${label} 的测试报告 ${rel(artifact)}——先运行 \`pnpm test\`（各包 test 脚本已配置 ` +
        `--reporter=json --outputFile=该路径）；不要在没跑测试的情况下放行本门禁`,
    )
    return null
  }
  let report
  try {
    report = JSON.parse(fs.readFileSync(artifact, 'utf8'))
  } catch (e) {
    fail(`${rel(artifact)} 不是合法 JSON（${e.message}）`)
    return null
  }
  const results = Array.isArray(report.testResults) ? report.testResults : []
  const cases = Number.isFinite(report.numTotalTests)
    ? report.numTotalTests
    : results.reduce((n, r) => n + (Array.isArray(r.assertionResults) ? r.assertionResults.length : 0), 0)
  const out = {
    files: results.length,
    cases,
    failed: Number(report.numFailedTests ?? 0),
    mtime: fs.statSync(artifact).mtime,
    artifact,
  }
  if (out.cases === 0 || out.files === 0) {
    fail(`${rel(artifact)} 报告为空（用例 ${out.cases} / 文件 ${out.files}），拒绝按 0 通过`)
    return null
  }
  const newest = newestMtimeMs(label === 'engine' ? path.join(root, 'services/engine/tests') : path.join(root, 'apps/web/tests'))
  if (newest > out.mtime.getTime()) {
    warnings.push(
      `${label}：测试文件比报告新（${rel(artifact)}），报告可能过期——重跑 \`pnpm test\` 后再过门禁`,
    )
  }
  return out
}

// ── 3. e2e：playwright --list ────────────────────────────────────────────
function countPlaywrightTests() {
  const cli = path.join(root, 'node_modules', 'playwright', 'cli.js')
  if (!fs.existsSync(cli)) {
    fail('找不到 node_modules/playwright/cli.js——先在仓库根 `pnpm install`')
    return null
  }
  let text
  try {
    text = captureFile(process.execPath, [cli, 'test', '--list', '--reporter=json'], root)
  } catch {
    fail('`playwright test --list --reporter=json` 执行失败（e2e 配置或依赖有问题）')
    return null
  }
  const start = text.indexOf('{')
  if (start < 0) {
    fail('playwright --list 没产出 JSON')
    return null
  }
  let report
  try {
    report = JSON.parse(text.slice(start))
  } catch (e) {
    fail(`playwright --list JSON 解析失败（${e.message}）`)
    return null
  }
  const count = (suite) => {
    // playwright JSON：用例在 suite.specs[].tests[]，不是 suite.tests[]；
    // 一个 spec 可含多个 test（参数化），每个 test 计 1 例
    let n = 0
    for (const spec of suite.specs ?? []) n += Array.isArray(spec.tests) ? spec.tests.length : 1
    for (const s of suite.suites ?? []) n += count(s)
    return n
  }
  let total = 0
  for (const s of report.suites ?? []) total += count(s)
  return total
}

// ── 4. sidecar：cargo test -- --list（可选，需 Rust） ──────────────────────
function countCargoTests() {
  const manifest = path.join(root, 'crates', 'zome-sidecar', 'Cargo.toml')
  if (!fs.existsSync(manifest)) {
    warnings.push('sidecar：crates/zome-sidecar 不存在，跳过')
    return null
  }
  let text
  try {
    text = captureFile('cargo', ['test', '--manifest-path', manifest, '--', '--list'], root)
  } catch {
    warnings.push('sidecar：cargo 不可用或 cargo test -- --list 失败（本机无 Rust 工具链时属预期）')
    return null
  }
  return text.split(/\r?\n/).filter((l) => /: test$/.test(l.trim()) || /: benchmark$/.test(l.trim())).length
}

// ── 主流程 ──────────────────────────────────────────────────────────────
const status = parseStatus()
const engineReport = status === null ? null : readVitest('engine', path.join(root, '.tmp', 'test-results-engine.json'))
const webReport = status === null ? null : readVitest('web', path.join(root, '.tmp', 'test-results-web.json'))
const e2eCases = status === null ? null : countPlaywrightTests()
const cargoCases = withCargo ? countCargoTests() : null

const checks = []
if (status !== null) {
  checks.push({
    name: 'engine',
    declared: `${status.engine.files} 文件 / ${status.engine.cases} 用例`,
    actual: engineReport === null ? '—' : `${engineReport.files} 文件 / ${engineReport.cases} 用例`,
    ok: engineReport !== null && engineReport.files === status.engine.files && engineReport.cases === status.engine.cases,
    note: engineReport === null ? '' : `${rel(engineReport.artifact)}（${engineReport.mtime.toLocaleString('zh-CN')}）`,
  })
  checks.push({
    name: 'web',
    declared: `${status.web.files} 文件 / ${status.web.cases} 用例`,
    actual: webReport === null ? '—' : `${webReport.files} 文件 / ${webReport.cases} 用例`,
    ok: webReport !== null && webReport.files === status.web.files && webReport.cases === status.web.cases,
    note: webReport === null ? '' : `${rel(webReport.artifact)}（${webReport.mtime.toLocaleString('zh-CN')}）`,
  })
  checks.push({
    name: 'e2e',
    declared: `${status.e2e.cases} 例`,
    actual: e2eCases === null ? '—' : `${e2eCases} 例`,
    ok: e2eCases !== null && e2eCases === status.e2e.cases,
    note: 'playwright --list（现场收集）',
  })
  if (withCargo) {
    checks.push({
      name: 'sidecar',
      declared: `${status.sidecar.cases} 用例`,
      actual: cargoCases === null ? '—' : `${cargoCases} 用例`,
      ok: cargoCases !== null && cargoCases === status.sidecar.cases,
      note: 'cargo test -- --list',
    })
  } else {
    checks.push({
      name: 'sidecar',
      declared: `${status.sidecar.cases} 用例`,
      actual: 'SKIP',
      ok: true,
      note: '需 Rust；加 --with-cargo 才核对',
    })
  }
}

if (problems.length === 0) {
  console.log('[test-count] 测试数门禁（STATUS.md ↔ 测试运行 JSON 报告）')
  for (const c of checks) {
    const mark = c.actual === 'SKIP' ? 'SKIP' : c.ok ? '✓' : '✗'
    console.log(`  ${c.name.padEnd(8)}声明 ${c.declared.padEnd(20)}实测 ${c.actual.padEnd(20)}${mark}  ${c.note}`)
    if (!c.ok) fail(`${c.name}：STATUS.md 声明 ${c.declared}，实测 ${c.actual}`)
  }
  if (engineReport !== null && engineReport.failed > 0) {
    warnings.push(`engine 本次运行有 ${engineReport.failed} 例失败——本节只核对规模，通过率由 \`pnpm test\` 把关`)
  }
  if (webReport !== null && webReport.failed > 0) {
    warnings.push(`web 本次运行有 ${webReport.failed} 例失败——本节只核对规模，通过率由 \`pnpm test\` 把关`)
  }
}

for (const w of warnings) console.warn(`  ! ${w}`)
if (problems.length > 0) {
  console.error(`[test-count] 不通过（${problems.length} 项）：`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log('[test-count] 通过 ✓')

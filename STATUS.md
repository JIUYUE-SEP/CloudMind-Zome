# CloudMind-Zome 当前状态

> **本文是当前状态的唯一事实来源**（覆写式：每次发布 / 验证 / 里程碑后重写整篇）。
> 最后更新：2026-11-12
> 现行文档：[README](README.md) · [DESIGN](DESIGN.md) · [NEXT_STEPS](NEXT_STEPS.md) · [CHANGELOG](CHANGELOG.md) · [AGENTS](AGENTS.md)
> 历史与计划：[docs/legacy/completed.md](docs/legacy/completed.md)（完成登记）· docs/legacy/ops/（定稿计划）· [docs/legacy/README.md](docs/legacy/README.md)（历史台账）
> 文档地图：[docs/README.md](docs/README.md)；历史过程见 [docs/legacy/README.md](docs/legacy/README.md)。

## 版本与发布状态

| 项 | 值 |
|---|---|
| 仓库 | `JIUYUE-SEP/CloudMind-Zome`（public，GPL-3.0） |
| 工作树版本 | **2.0.0**（未发布） |
| 最新已发布 | —（本地 Web 应用，无正式发布物） |
| 下一版 | **2.0.0**（文档体系落地 + 现行功能收口） |
| 文档体系模板 | **v0.3.1**（2026-11-11 升级，见 CHANGELOG） |

## 质量现状

> 实测基准：2026-11-12（engine / web 全量测试 JSON 报告：`.tmp/test-results-engine.json` / `.tmp/test-results-web.json`；本机与 CI 的环境差异见「复现边界」）。
> 文档体系：模板 v0.3.1（OP-0001）；本行之后的测试数字含代码修复批次 1/2/3、话题分桶与跨场景召回（OP-0002 / OP-0003 / OP-0004 / OP-0005 / OP-0006 / OP-0007）。

| 项目 | 结果 |
|---|---|
| engine 单测 | **189 文件 / 1894 用例**（1893 通过 / 1 跳过；不含 3 个 `*.smoke.test.ts`） |
| web 单测 | **41 文件 / 313 用例**（Node 26 下 31 例既有环境失败，见「复现边界」） |
| sidecar | **cargo test 63 用例**（需 Rust 工具链） |
| e2e | **Playwright 8 例**（CI 不跑，本地 `pnpm test:e2e`） |
| 日常门禁（现行设计结构） | 通过（17 份设计文档、索引 18 行含 §0、代码归属 50 条） |
| 操作门禁（编号 / 队列 / 完成登记） | 通过（定稿计划 7 份、当前操作 0、排队 0、完成登记 7） |
| 设计语义审计（2026-11-10） | 通过 triage（四组全部发现已分类处置：文档 P0 = 0；1 条代码边界 C 转入代码审计） |
| 代码审计（2026-11-10，阶段C） | 完成（四组 55 条：0 P0 / 15 P1 / 40 P2；跨组重复 3 处已标注；K1–K10 全部复核，K7 排除） |
| 代码修复批次 1（OP-0002，2026-11-12） | 完成（7 项代码修复 + K15 文档收口；新增 17 例 engine 测试 + 4 例 web 测试；完成登记见 `docs/legacy/completed.md`） |
| 代码修复批次 2（OP-0003，2026-11-12） | 完成（7 项修复：K13/K16/K17/K18/K19/K20/K21/K22；新增 20 例 engine 测试；完成登记见 `docs/legacy/completed.md`） |
| 代码修复批次 3a（OP-0004，2026-11-12） | 完成（K14-D2 半截消息保留但不进 L4 语义索引；K2 止血：L5 注入按会话来源过滤；新增 4 例 engine 测试） |
| 代码修复批次 3b（OP-0005，2026-11-12） | 完成（K9-A `edit_file` 收窄到 `files/`，关闭 SOUL/MIND/_compressed/plugins.yml 改写旁路；16 例重基 + 5 例新增） |
| 话题场景分桶（OP-0006，2026-11-15） | 完成（K2 根治阶段 1+2：按 sourceId 独立切段/裁判/压缩、空闲 24h 收尾、多桶恢复；新增 13 例 engine 测试） |
| 跨场景召回（OP-0007，2026-11-15） | 完成（recall 工具来源标注 + 跨场景摘要自动召回，默认开、agent 级可关；新增 5 例 engine 测试） |
| 提交门禁（同提交纪律） | 通过（基线 `32e6cc3`，迁移后新提交漂移 0） |
| 文档区检查 check-docs | 通过（零死链 / 零孤儿 / legacy 台账一致） |
| 测试数门禁 check:test-count | 通过（engine 189/1894、web 41/313、e2e 8；sidecar 需 `--with-cargo`） |

## 下一个里程碑

**代码修复批次 4（可选 P2 收口）**：K2 阶段 1–3 已全部完成（OP-0006 / OP-0007）；待评估 K23 剩余 P2（群聊落盘失败仍入队、傀儡工具表、通知 at-most-once、`ensureBlurbs` 阻塞、体积上限、sidecar `top_k` 上限等）与 K8 安全残留；push / CI 待负责人授权。

## 验证与复现

```sh
pnpm verify        # lint + typecheck + docs check + vitest + 测试数门禁 + cargo（Rust 可选，但 verify 固定含 cargo 三关）
pnpm docs:check    # 日常门禁（现行设计结构）+ 操作门禁（编号/队列/登记）+ 文档区检查（链接/台账）
pnpm check:test-count   # 测试数门禁：STATUS 声明 ↔ 最近一次 pnpm test 写出的 .tmp/ JSON 报告
node tools/check-design.mjs --history --strict   # 提交门禁（同提交纪律，发布/合并门前）
```

**复现边界（本机 vs CI 口径）**：

- **Node**：CI 与 `.nvmrc` 为 22；本机曾以 26 复跑。Node 26 下 web 单测有 31 例失败（`localStorage` 全局行为差异，报错起点 `apps/web/stores/ui-mode.ts` 等），engine 1847 例正常——这是环境差异，未在 Node 22 复核前不要据此判断代码回归。
- **Rust / protoc**：本机无工具链，`pnpm verify` 的 cargo fmt/clippy/test 三关不可执行（sidecar 测试数同理只能 `--with-cargo` 时才核对）。
- **包管理器 / 测试执行**：本机 pnpm 与项目锁定版本冲突（store 操作锁在受限环境下不可用），本地测试直接跑仓库根 `node_modules/vitest/vitest.mjs run`（在 engine / web 包目录下执行），类型检查用 `node node_modules/typescript/bin/tsc --noEmit -p <pkg>`；CI 仍按锁定的 pnpm 10.33.0 执行。

> **数字只在这里维护**：README 只保留被门禁核对的声明；DESIGN / AGENTS / 其他文档一律引用本文件，不复制数字。

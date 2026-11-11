# CloudMind-Zome 当前状态

> **本文是当前状态的唯一事实来源**（覆写式：每次发布 / 验证 / 里程碑后重写整篇）。
> 最后更新：2026-11-11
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

> 实测基准：2026-11-05（用例数口径与 2026-11-10 门禁复跑一致；本机与 CI 的环境差异见下文「复现边界」）。
> 文档体系：模板 v0.3.1（2026-11-11 升级；本次升级不含代码变更，测试与覆盖率数字沿用 2026-11-05 实测）。

| 项目 | 结果 |
|---|---|
| engine 单测 | **189 文件 / 1830 用例**（1829 通过 / 1 跳过；不含 3 个 `*.smoke.test.ts`） |
| web 单测 | **40 文件 / 309 用例** |
| sidecar | **cargo test 63 用例**（需 Rust 工具链） |
| e2e | **Playwright 8 例**（CI 不跑，本地 `pnpm test:e2e`） |
| 日常门禁（现行设计结构） | 通过（17 份设计文档、索引 18 行含 §0、代码归属 50 条） |
| 操作门禁（编号 / 队列 / 完成登记） | 通过（定稿计划 1 份、当前操作 0、排队 0、完成登记 1） |
| 设计语义审计（2026-11-10） | 通过 triage（四组全部发现已分类处置：文档 P0 = 0；1 条代码边界 C 转入代码审计） |
| 代码审计（2026-11-10，阶段C） | 完成（四组 55 条：0 P0 / 15 P1 / 40 P2；跨组重复 3 处已标注；K1–K10 全部复核，K7 排除） |
| 提交门禁（同提交纪律） | 通过（基线 `32e6cc3`，迁移后新提交漂移 0） |
| 文档区检查 check-docs | 通过（零死链 / 零孤儿 / legacy 台账一致） |
| 测试数门禁 check:test-count | 通过（engine 189/1830、web 40/309、e2e 8；sidecar 需 `--with-cargo`） |

## 下一个里程碑

**代码修复批次 1（小修收口）**：等待负责人拍板开修（清单见 NEXT_STEPS「待设计池」R7 与 docs/ops/ 草稿）；开修后按批独立提交、行为变更必须带测试。

## 验证与复现

```sh
pnpm verify        # lint + typecheck + docs check + vitest + 测试数门禁 + cargo（Rust 可选，但 verify 固定含 cargo 三关）
pnpm docs:check    # 日常门禁（现行设计结构）+ 操作门禁（编号/队列/登记）+ 文档区检查（链接/台账）
pnpm check:test-count   # 测试数门禁：STATUS 声明 ↔ 最近一次 pnpm test 写出的 .tmp/ JSON 报告
node tools/check-design.mjs --history --strict   # 提交门禁（同提交纪律，发布/合并门前）
```

**复现边界（本机 vs CI 口径）**：

- **Node**：CI 与 `.nvmrc` 为 22；本机曾以 26 复跑。Node 26 下 web 单测有 31 例失败（`localStorage` 全局行为差异，报错起点 `apps/web/stores/ui-mode.ts` 等），engine 1830 例正常——这是环境差异，未在 Node 22 复核前不要据此判断代码回归。
- **Rust / protoc**：本机无工具链，`pnpm verify` 的 cargo fmt/clippy/test 三关不可执行（sidecar 测试数同理只能 `--with-cargo` 时才核对）。
- **包管理器**：本机无 corepack，pnpm 需外置（`npx pnpm@10.33.0`）。

> **数字只在这里维护**：README 只保留被门禁核对的声明；DESIGN / AGENTS / 其他文档一律引用本文件，不复制数字。

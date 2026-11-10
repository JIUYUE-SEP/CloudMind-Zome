# CloudMind-Zome 当前状态

> **本文是当前状态的唯一事实来源**（覆写式：每次发布 / 验证 / 里程碑后重写整篇）。
> 最后更新：2026-11-10
> 现行文档：[README](README.md) · [DESIGN](DESIGN.md) · [NEXT_STEPS](NEXT_STEPS.md) · [CHANGELOG](CHANGELOG.md) · [AGENTS](AGENTS.md)
> 文档地图：[docs/README.md](docs/README.md)；历史过程见 [docs/legacy/README.md](docs/legacy/README.md)。

## 版本与发布状态

| 项 | 值 |
|---|---|
| 仓库 | `JIUYUE-SEP/CloudMind-Zome`（public，GPL-3.0） |
| 工作树版本 | **2.0.0**（未发布） |
| 最新已发布 | —（本地 Web 应用，无正式发布物） |
| 下一版 | **2.0.0**（文档体系落地 + 现行功能收口） |

## 质量现状

> 实测基准：2026-11-05（迁移后未复跑；本机 Node 26 / 无 Rust，复跑边界见 [NEXT_STEPS](NEXT_STEPS.md)）。

| 项目 | 结果 |
|---|---|
| engine 单测 | **189 文件 / 1830 用例**（1829 通过 / 1 跳过；不含 3 个 `*.smoke.test.ts`） |
| web 单测 | **40 文件 / 309 用例** |
| sidecar | **cargo test 63 用例**（需 Rust 工具链） |
| e2e | **Playwright 8 例**（CI 不跑，本地 `pnpm test:e2e`） |
| 设计门禁 P0 | 通过（11 份设计文档、索引 12 行含 §0） |
| 设计门禁 P1（同提交纪律） | 通过（基线 `32e6cc3`，迁移后新提交漂移 0） |
| 文档门禁 check-docs | 通过（零死链 / 零孤儿 / legacy 台账一致） |

## 下一个里程碑

**文档体系迁移完成**：四区落位 + 双门禁绿 + 审计 P0 清零（批次 1/2 已提交；剩余 P1/P2 另单）。任务清单见 [NEXT_STEPS](NEXT_STEPS.md) §1。

## 验证与复现

```sh
pnpm verify        # lint + typecheck + vitest + cargo（Rust 可选，但 verify 固定含 cargo 三关）
pnpm docs:check    # 设计门禁 P0 + 文档链接/登记/legacy 台账
node tools/check-design.mjs --history --strict   # P1 同提交纪律（发布/合并门前）
```

> **数字只在这里维护**：README 只保留被门禁核对的声明；DESIGN / AGENTS / 其他文档一律引用本文件，不复制数字。

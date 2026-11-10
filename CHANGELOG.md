# Changelog

格式：版本 — 日期 / 主题；未发布版本置顶并标注「未发布」。只记录**版本级事实**（改了什么、为什么），当前数字与验证状态以 [STATUS.md](STATUS.md) 为准；详细实现见对应提交与 `docs/design/`。用户可见的特性文案在 web 端 `/changelog`（`apps/web/content/changelog.ts`），与本文件分工：本文件记版本事实，不复制特性文案。

## 2.0.0 — 未发布（文档体系落地）

> 发布物：暂无正式发布（本地 Web 应用）。验证状态：见 [STATUS.md](STATUS.md)「质量现状」。

- **文档体系**：引入根级 `STATUS` / `NEXT_STEPS` / `DESIGN` / `AGENTS` / `CHANGELOG`，文档按四区落位（`docs/design` 设计合同 / `docs/status` 现状参考 / `docs/legacy` 历史 / 根级状态与计划）。
- **门禁**：`check-design.mjs`（P0 结构 + P1 代码↔设计同提交纪律）+ `check-docs.mjs`（链接 / 登记 / legacy 台账），`pnpm docs:check` 接入本地验证链。
- **历史整理**：原 `docs/archive` 迁入 `docs/legacy`（49 篇，逐篇标结局）；原 `docs/status/README.md` 拆分进 `STATUS` / `NEXT_STEPS` / `docs/legacy/README.md` 后整篇留档。
- **测试**：沿用 2026-11-05 实测（engine 1830 用例 / web 309 / cargo 63 / e2e 8），本版未复跑。

# Changelog

格式：版本 — 日期 / 主题；未发布版本置顶并标注「未发布」。只记录**版本级事实**（改了什么、为什么），当前数字与验证状态以 [STATUS.md](STATUS.md) 为准；详细实现见对应提交与 `docs/design/`。用户可见的特性文案在 web 端 `/changelog`（`apps/web/content/changelog.ts`），与本文件分工：本文件记版本事实，不复制特性文案。涉及操作时，条目末尾引用操作编号（OP-xxxx），与 docs/legacy/ops/、docs/legacy/completed.md 对应。

## 2.0.0 — 未发布（文档体系落地）

> 发布物：暂无正式发布（本地 Web 应用）。验证状态：见 [STATUS.md](STATUS.md)「质量现状」。

- **文档体系 v0.3.1**：升级到模板 v0.3.1 模型——设计文档去状态化（front-matter 只留 id/title/verified/code；DESIGN 索引四列）、新增 OP 操作队列（docs/ops 草稿 → docs/legacy/ops 定稿冻结 → NEXT_STEPS 排队 → docs/legacy/completed.md 完成登记）、门禁拆为日常门禁 + 操作门禁 + 提交门禁（OP-0001）。
- **门禁**：check-design.mjs 升 v0.3（四列索引 / § 空号语义 / 批量提交门禁）；新增 check-ops.mjs；check-docs.mjs 适配 v0.3 legacy 模型；CI 增加文档门禁与提交门禁步骤。
- **历史整理**：原 `docs/archive` 迁入 `docs/legacy`（49 篇，逐篇标结局）；原 `docs/status/README.md` 拆分进 `STATUS` / `NEXT_STEPS` / `docs/legacy/README.md` 后整篇留档。
- **测试**：沿用 2026-11-05 实测（engine 1830 用例 / web 309 / cargo 63 / e2e 8），本版未复跑。

---
op: 1
title: "升级文档体系模板到 v0.3.1"
date: 2026-11-11
---

# OP-0001 升级文档体系模板到 v0.3.1

> 本文件是历史计划（定稿 2026-11-11），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。

## 目标

把仓库文档体系从模板 v0.2 模型升级到 v0.3.1 模型：设计文档只存现状、待办变成编号队列、历史计划冻结可查；日常门禁 / 操作门禁 / 提交门禁全部通过。

## 背景

- 2026-11-10 已按模板 v0.2 建立四区文档体系（根级 STATUS / NEXT_STEPS / DESIGN / AGENTS / CHANGELOG + `docs/design` § 合同 + `docs/legacy` + 门禁）。
- 模板于 2026-11-11 发布 v0.3.1：设计文档去状态化（front-matter 只留 `id / title / verified / code`）、DESIGN 索引五列改四列、新增 OP 操作队列与 `check-ops` 门禁、§ 编号允许空号（机制退役有出口）、提交门禁批量读取。
- 仓库现行文档大量使用 v0.2 的 `status / since / supersedes` 字段与「本期任务 / 未闭环风险 / 决策记录」结构；不升级会与新版 `check-design.mjs` 不兼容（判红）。

## 方案要点

- **工具**：`tools/check-design.mjs` 升到 v0.3（四列索引、§ 空号语义、批量提交门禁）；新增 `tools/check-ops.mjs`；收录 `tools/init-doc-system.mjs`；`tools/check-test-count.mjs` 保留项目版（vitest JSON 报告口径，不换成模板 count 模式）；`tools/check-docs.mjs` 适配 v0.3 legacy 模型。
- **配置**：`doc-system.config.json` 改 v0.3 结构（`template.version=0.3.1`、`design.sectionIdRule=increasing`、`ops` 段）；新增根级 `TEMPLATE_VERSION`。
- **设计**：17 份合同删除 front-matter `status / since / supersedes / superseded_by`，并清理正文的版本 / 日期 / 状态行与「对账修正 / 代码审计回填 / x.x 变更」修订记录行（历史归 git 与审计报告）；`DESIGN.md` 改四列索引、删除状态机与关键决策记录；§ 编号 1–17 与 `code:` 归属不变。
- **计划**：`NEXT_STEPS.md` 改为 v0.3 队列（当前操作 / 排队操作 / 待设计池）；新增 `docs/ops/`（草稿）、`docs/legacy/ops/`（定稿冻结）、`docs/legacy/completed.md`（完成登记）；代码审计修复候选移入 `docs/ops/` 草稿，待设计池保留触发条件。
- **门禁接线**：`pnpm docs:check` = 日常门禁 + 操作门禁 + 文档区检查；CI 增加文档门禁与提交门禁步骤（checkout `fetch-depth: 0`）。
- **边界**：`docs/status/` 保留为门禁外的现状参考区（模板允许门禁外的自由文档）；不改任何业务代码。

## 不做什么

- 不开始代码审计修复（K1–K23 修复另立批次，见 `docs/ops/代码审计修复计划.md` 草稿）。
- 不推送、不打 tag、不建 Release（需负责人明确授权）。
- 不改 `docs/legacy/` 已归档 49 篇正文（只更新索引与追加说明）。
- 不把 `check-test-count.mjs` 换成模板通用版（会丢失 vitest 权威计数口径）。

## 验收标准

- [x] `node tools/check-design.mjs`：17 份设计文档 / 索引 18 行（含 §0）/ 代码归属 50 条通过。
- [x] `node tools/check-ops.mjs`：OP 编号 / 队列 / 完成登记一致。
- [x] `node tools/check-docs.mjs`：链接 / 登记 / 旧路径 / legacy 台账通过。
- [x] `node tools/check-test-count.mjs`：STATUS 声明与最近报告一致。
- [x] `node tools/check-design.mjs --history --strict`：基线后漂移 0。
- [x] 设计文档正文不再含版本 / 日期 / 状态 / 修订记录行（v0.3 去历史化）。
- [x] 门禁文档（`DESIGN.md` / `AGENTS.md` / `docs/README.md` / `STATUS.md`）同步为 v0.3 口径。

## 风险与回滚

- **回滚**：`git revert` 本次升级提交即可（纯文档与工具变更，无数据/接口影响）。
- **风险**：`docs/status/` 留作门禁外参考区，与模板可选文档（`docs/guide` / `docs/runbook`）命名不同——记为后续可选项，不影响门禁。

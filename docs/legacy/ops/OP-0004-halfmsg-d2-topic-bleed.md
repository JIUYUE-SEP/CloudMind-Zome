---
op: 4
title: "半截消息 D2 + 话题注入止血（K14/K2）"
date: 2026-11-12
---

# OP-0004 半截消息 D2 + 话题注入止血（K14/K2）

> 本文件是历史计划（定稿 2026-11-12），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。

## 目标

1. **K14 走 D2**：把中断/流错误产生的「半截 assistant 消息」（`incomplete:true`）正式确立为第四种消息形态——保留在热存储 / 下一轮上下文 / 话题 / 压缩摘要，但**不进 L4 语义索引**；同提交把 `DESIGN.md` 不变量 #3、§5 §2.1 与 §12 口径改成与代码一致。
2. **K2 止血**：`latestSummaries` 增加按场景（`source_id`）过滤，L5 注入与 `usedSkills` 技能恢复只看当前场景的压缩档；压缩仍按 agent 单桶（根治方向 = 场景隔离 + 跨场景显式召回，另设计）。

## 背景

- 2026-11-12 负责人拍板：半截消息「讲了就应该有记忆」→ D2；话题先止血、根治方向选 C（场景隔离 + 跨场景显式召回），C 进设计计划另立操作；`edit_file` 收窄（K9-A）批准，单独立项。
- 审计证据：`docs-audit-design-2026-11-10/阶段C-代码审计-组1.md` C1-03（K14）、C1-08（K2）。

## 方案要点

### K14（D2）

- **不改落盘行为**：`core/react/turn.ts` 继续把 `StepStreamError.partialMessage` 落盘（现有测试锁定，保持）。
- **索引侧过滤**：`core/agent-worker.ts` 的 `indexTurnMessages` 跳过 `incomplete === true` 的消息（`reindexMessages` 同口径自动生效）；半截消息照常进话题快照与压缩档。
- **设计文档同提交**：
  - `DESIGN.md` 不变量 #3：改为「热存储只含完整 step **与中断产生的半截 assistant 消息（`incomplete:true`、无 toolCalls）**；后者不进 L4 语义索引」。
  - `docs/design/05-watchdog.md`：§2.1 决策改为 D2 口径（第四形态、进话题/压缩、不进语义索引、不触发语义裁判）；决策 5 与 §6 验收中的「只含完整 step」表述同步。
  - `docs/design/12-runtime.md`：补索引过滤合同口径（agent-worker 的 `code:` 声明文件）。
- **测试**：既有「向量索引同步覆盖半截消息」断言改为「半截消息不进语义索引、user 消息仍进」；落盘/话题断言保持不变。

### K2 止血

- `memory/topic/store.ts` 的 `latestSummaries(agentId, count, sourceId?)`：按压缩档 frontmatter `source_id` 过滤（含 P4-b 高重要常驻的追加扫描），返回仅当前场景的摘要。
- `core/agent-worker.ts` L5 注入调用点传当前 `sessionId`；`usedSkills` 恢复随摘要作用域自然隔离。
- 设计文档同提交：§1（已知限制行改为「已止血、分桶待设计」）、§4 §9.4 现状段、§12（agent-worker 归属）补注入侧过滤口径。
- 测试：`tests/topic/store.test.ts` 加 sourceId 过滤用例（含「最近 N 个都被过滤时继续取旧档」与「无匹配返回空」）；`tests/core/agent-worker.test.ts` 加 L5 注入只取当前场景摘要的用例。

## 不做什么

- 不做话题分桶（`topic-state.json` 格式变更 / 迁移）——根治方向 C 已进设计计划，另立操作。
- 不做 K9-A `edit_file` 收窄（批准后单独立项）。
- 不改压缩写入侧、不改归档/L4 其它链路、不改前端契约。

## 验收标准

- [ ] 两项各自独立提交，测试与文档同提交。
- [ ] 定向测试通过；engine 全量测试通过。
- [ ] `node tools/check-design.mjs`、`node tools/check-ops.mjs`、`node tools/check-docs.mjs` 全绿；`--history --strict` 漂移 0。
- [ ] `STATUS.md` 测试数按实测报告更新，`node tools/check-test-count.mjs` 通过。
- [ ] 完成登记：本文件移出队列、`docs/legacy/completed.md` 加一行、`CHANGELOG.md` 记条目（引用 OP-0004）。
- [ ] `docs/ops/代码审计修复计划.md` 标注 K14 已按 D2 收口、K2 已止血、根治进设计池。

## 风险与回滚

- K14：只加索引过滤，回滚 = 删 `incomplete` 跳过 + 恢复断言，不影响落盘。
- K2：`sourceId` 为可选参数，不传时行为与现在完全一致（其它调用点零改动）；回滚 = 调用点不传即可。
- 两处均无落盘格式变更。

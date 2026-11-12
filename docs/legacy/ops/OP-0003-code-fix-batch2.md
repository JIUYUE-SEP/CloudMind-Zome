---
op: 3
title: "代码修复批次 2：中等（7 项）"
date: 2026-11-12
---

# OP-0003 代码修复批次 2：中等（7 项）

> 本文件是历史计划（定稿 2026-11-12），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。

## 目标

把 2026-11-10 代码审计批次 2「中等」的 7 项落地（每项独立提交、行为变更带测试），修复并设计合同同步：K13（MIND 写串行化）/ K16（step 落盘回滚）/ K17（群聊 WS 监听窗口）/ K18（PUT /scheduler 类型校验）/ K19（群聊成员 id 归一）/ K20（blurb TOCTOU）/ K21（sidecar 自启关停同步）/ K22（连接测试超时）。完成后把对应风险从「未闭环」转已修。

## 背景

- 批次 1（OP-0002，2026-11-12 完成）已修 7 项小修收口；批次 2 清单见 `docs/ops/代码审计修复计划.md` §3，审计证据见 `docs-audit-design-2026-11-10/阶段C-代码审计-组1..4.md`（未跟踪资产）。
- 本批仍遵循「不顺手改设计给代码背书」：K14 / K2 分桶 / K9-A 收窄属设计决策（批次 3），不在本批。

## 方案要点

| # | 项 | 缺陷 | 代码范围 | 同提交设计文档 | 测试 |
|---|---|---|---|---|---|
| 1 | K13 / C1-01 | MIND.md 经验沉淀读-改-写无串行化，两代 worker 并发压缩丢经验 | `services/engine/src/mind/mind-files.ts` | §4（`code:` 声明文件） | `tests/mind/mind-append.test.ts` 加并发/交错用例 |
| 2 | K16 / C1-04 | step 落盘逐条 append 无回滚：中途失败留幽灵消息 | `services/engine/src/core/agent-worker.ts` | §12（`code:` 声明文件） | `tests/core/agent-worker.test.ts` 加「第 2 条 append 失败 → 已写内容回滚」用例 |
| 3 | K17 / C2-03 | 群聊 WS `message` 监听注册晚于首个 `await`，初始化窗口帧静默丢弃 | `services/engine/src/api/ws/session-handler.ts` | §15（`code:` 声明文件） | `tests/api/ws-session.test.ts` 加「ready 前到达帧先缓冲」用例（需可注入延迟） |
| 4 | K18 / C2-08 | `PUT /scheduler` 不校验 `enabled` 类型与空串：`"false"` 落盘仍启用 | `services/engine/src/api/routes/scheduler.ts` | 无 `code:` 归属（§2 可补校验口径，非门禁要求） | `tests/api/scheduler.test.ts` 加类型/空串 400 用例 |
| 5 | K19 / C2-09 | 群聊成员 id 不归一：重复成员导致消息重复落盘 + 同 agent 入队两轮 | `services/engine/src/api/routes/sessions.ts`、`services/engine/src/api/ws/session-handler.ts`、`services/engine/src/conductor/conductor.ts` | §15（`code:` 声明文件） | sessions/conductor/ws-session 各加去重用例 |
| 6 | K20 / C3-03 | blurb「用户编辑永不被覆盖」存 TOCTOU：并发 ensureBlurbs/regenerate 可覆盖 user 条目 | `services/engine/src/core/tool-blurb-store.ts`、`services/engine/src/core/dynamic-tool-loader.ts`、`services/engine/src/core/tool-catalog-service.ts` | §8、§9（`code:` 声明文件） | `tests/core/tool-blurb-loader.test.ts` / `tool-catalog-service.test.ts` 加交错用例 |
| 7 | K21 / C2-04 | sidecar 自启 fire-and-forget 与关停无同步：晚到 spawn 成孤儿进程 | `services/engine/src/sidecar/autostart.ts`（优先只改 autostart，`stopSidecar` 内部等待在途启动；若必须动 `bootstrap.ts` 才升级到 §1 同步） | §10（`code:` 声明文件） | `tests/sidecar/autostart.test.ts` 加「关停时在途启动」用例 |
| 8 | K22 / C2-05 | Provider 连接测试 OpenAI 分支无超时（SDK 缺省约 10 分钟、最多 3 次重试） | `services/engine/src/api/routes/compute.ts` | §5（同步「连接测试」记述） | `tests/api/compute.test.ts` 加超时传参断言 |

实现原则：

- 每项独立提交、可单独 revert；提交信息引用 OP-0003。
- 行为变更必须带测试；不删/不改既有断言（除确属与本项矛盾的注释性断言，需在提交信息说明）。
- 代码与设计同提交：改了 `docs/design/*.md` 的 `code:` 声明文件 → 同提交改那份文档。
- K18 / K22 属 REST 行为收紧：K18 只把「非 boolean / 空串」从落盘污染改为 400（与 POST 同口径）；K22 只给 OpenAI 分支加与 anthropic 分支一致的 `timeout: requestTimeout ?? 30s` + `maxRetries: 0`，不改字段语义、不改请求契约。

## 不做什么

- 不做批次 3（K2 话题分桶 / K14 半截 step 判类 / K9-A `edit_file` 收窄）。
- 不做其余 K23 P2（群聊落盘失败仍入队、傀儡恒失败工具、通知 at-most-once、ensureBlurbs 阻塞 worker、read_file/MCP 体积上限、sidecar top_k 上限、web 契约镜像、e2e 覆盖、CORS 口径等），除非与本批一项同文件且顺带免风险。
- 不引入新依赖；不改落盘格式（不改 `scheduler.jsonl` / blurb JSON 结构，只加校验与写周期保护）。
- 不推送、不打 tag。

## 验收标准

- [ ] 7 项修复各自独立提交，测试与修复同提交。
- [ ] 定向测试通过；engine 全量测试通过；web 改动（无）不受影响。
- [ ] `node tools/check-design.mjs`、`node tools/check-ops.mjs`、`node tools/check-docs.mjs` 全绿。
- [ ] `node tools/check-design.mjs --history --strict` 漂移 0。
- [ ] `STATUS.md` 测试数按实测报告更新，`node tools/check-test-count.mjs` 通过。
- [ ] 完成登记：本文件从 `NEXT_STEPS.md` 移除、`docs/legacy/completed.md` 加一行、`CHANGELOG.md` 记一条（引用 OP-0003）。
- [ ] `docs/ops/代码审计修复计划.md` 标注批次 2 完成与 K 表销项。

## 风险与回滚

- 每项单独提交，可逐项 `git revert`。
- K13 / K20 涉及并发：以「单进程内写队列 / 同一写周期内复检」最小改动，性能代价可接受（MIND 写频率低、blurb 写入为人工/低频率）。
- K16 回滚依赖 `DocumentStore` 既有原子读改写能力；若仓库接口不提供按 id 删除，改用「失败时整文件重写过滤已写 id」的最小实现。
- K17 监听前移要保证 token 校验失败仍先关闭连接（安全语义不变）。
- K21 只保证「关停等待在途自启」，不改变「运行期退出不重启」决策。

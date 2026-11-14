---
op: 6
title: "话题场景分桶（K2 根治阶段 1+2）"
date: 2026-11-14
---

# OP-0006 话题场景分桶（K2 根治阶段 1+2）

> 本文件是历史计划（定稿 2026-11-14），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。
> 设计依据：[话题场景分桶设计稿](../../ops/话题场景分桶设计稿.md)（已拍板，2026-11-14）。

## 目标

把话题台账从「per-agent 单桶」改为「按场景（sourceId）分桶」，让私聊/群聊/定时任务/subagent/通知各自的开放话题独立切段、独立裁判、独立压缩、摘要归属准确。**不做灰度开关**（拍板决定）：阶段 1+2 合并落地，默认即分桶。

具体：

1. `topic-state.json` 增加 `openBySource`（可选字段，**不升 `schemaVersion`**），旧文件读取归一；`open` 字段保留但新写路径恒为 `null`。
2. `TopicTracker` 内部改多桶（`Map<sourceId, Bucket>`），边界检测/计数/裁判/关闭按桶；跨场景切换不切段。
3. `AgentWorker` 落盘/恢复/技能收集全程按桶；每个 turn 结束扫描空闲桶（24h）并收尾。
4. `plugins/agents` 创建/替换 worker 时恢复全部桶；`reconcile`/`startup-reconcile` 遍历桶。
5. L5 注入保持 OP-0004 的按场景过滤（历史档防御）。

## 背景

- 现状单桶证据见设计稿 §1.1（tracker.ts:35-43、state.ts:30-55、agent-worker.ts:772-790、plugins/agents/index.ts:292-296、reconcile.ts:65-80）。
- 已止血（OP-0004）：L5 读取侧按 `source_id` 过滤；但压缩写入侧仍单桶，摘要可能混合场景、归属错。
- 拍板（2026-11-14）：不设灰度；空闲桶 24h 自动收尾；兜底桶 `default`。

## 方案要点

### 1. `memory/topic/state.ts`

- `TopicStateFile` 增 `openBySource?: Record<string, OpenTopicSnapshot>`；`open` 保留（兼容读）。
- 新增导出 `topicSourceKey(sourceId: string \| undefined): string`：`trim()` 后为空 → `"default"`。
- `loadTopicState` 归一：无 `openBySource` 且 `open !== null` → `{ [topicSourceKey(open.sourceId)]: open }`，返回对象里 `open: null`；不做回写。
- `saveTopicState(agentId, openBySource: Record<string, OpenTopicSnapshot>)`：`updateTopicState` 写 `{ ...current, open: null, openBySource }`，`pending` 原样保留；空对象允许（= 无开放桶）。
- `updateTopicState`/`addPendingSegment`/`removePendingSegment`/`clearTopicState` 语义不变；`clearTopicState` 仅由对账在全部消费后调用。
- 损坏隔离/高版本抛错逻辑不动。

### 2. `memory/topic/tracker.ts`

- 内部：`Map<string, Bucket>`，Bucket 含 `messages`、`sourceName?`、`roundsSinceJudge`、`lastRoundUserMessageId`；**全局至多一个在途裁判** `pendingJudge`（保留现状并发语义），裁判上下文带 `sourceId`。
- 对外：
  - `openTopics: OpenTopicSnapshot[]`（替换 `openTopic`；供落盘/交接）；
  - `restoreOpen(messages, sourceId, sourceName?)`：按 `topicSourceKey` 创建/覆盖该桶（可多次调用）；
  - `onUserMessage(msg, sourceId, sourceName?)`：只操作该桶；边界检测用该桶最后一条消息；命中 `new_topic` → 关闭该桶并作废属于该桶的在途裁判；
  - `onTurnAppended(messages, sourceId, sourceName?)`：并入该桶、`roundsSinceJudge+1`、阈值关闭；`roundsSinceJudge >= JUDGE_ROUND_INTERVAL` 且无全局在途裁判 → 以该桶构建裁判；
  - `peekPendingJudge`/`resolvePendingJudge(judgeId, verdict)`：按 `judge.sourceId` 定位桶；桶已不存在/被切走按现状作废；
  - **新增** `sweepIdle(nowMs: number, idleMinutes: number): TopicSegment[]`：遍历桶，最后一条消息距今超过阈值 → 关闭并返回段（短段 `archiveOnly`）；作废属于这些桶的在途裁判。
- `makeSegment(messages, sourceId, sourceName?)`：段标注必须来自**段所属桶**，不再用 `lastSourceId`。
- 关闭/切段后桶保留空 Map 条目？——关闭即删除该键（避免空桶占位）；下次消息重建。

### 3. `core/agent-worker.ts`

- `currentTopicSkills` 改 `Map<string, Set<string>>`；`wrapSkillTools` 写入「当前处理 job 的 sourceKey」；新增 `private activeTopicSourceId: string | null`，`processQueue` 进入时置 `topicSourceKey(sessionId)`，`finally` 清空。
- `drainTopicSkills(sourceId)`：按桶取并清空；全部调用点改为 `drainTopicSkills(closed.sourceId)`（`closed`/`closedByCount`/`closedOnError` 均带 sourceId）。
- `persistTopicState(extraMessages?, sourceId?)`：
  - `snapshots = this.topicTracker.openTopics`（转成 `Record<sourceKey, snapshot>`）；
  - 若 `extraMessages` 非空：并入 `sourceId` 对应快照（无快照则新建，`startedAt` 取首条消息时间）；
  - `await saveTopicState(agentId, map)`。
- `restoreTopicOpen(messages, sourceId, sourceName?)` 继续存在（按桶覆盖），供 `plugins/agents` 循环调用。
- 每轮收尾（persist 之后）调用 `sweepIdleTopics()`：
  - `const idleMinutes = parseTopicIdleCloseMinutes()`（`ZOME_TOPIC_IDLE_CLOSE_MINUTES`，缺省 1440；非法值 warn 用缺省）；
  - `segments = tracker.sweepIdle(Date.now(), idleMinutes)`；对每个段 `segment.usedSkills = drainTopicSkills(segment.sourceId)`、`await enqueueCompression(segment)`；
  - 最后 `persistTopicState()`。
  - 瞬态回合（`job.ephemeral`）跳过扫描与压缩（与现状同口径）。
- `maybeRunTopicJudge` 不变（全局单裁判）；裁判决议路径的 `drainTopicSkills` 用 `closed.sourceId`。
- 已知降级说明同步：pending 快照不带 usedSkills 的既有注记保留。

### 4. `plugins/agents/index.ts`

- worker 创建时 `loadTopicState` → 遍历 `openBySource`：对每个桶 `getByIds(snapshot.messageIds)`，为空跳过；逐桶 `restoreTopicOpen(messages, sourceId, sourceName)`；单桶失败只 warn 继续其它桶。

### 5. `memory/reconcile.ts` / `plugins/memory/startup-reconcile.ts`

- `reconcileOrphanedTopic`：遍历 `state.openBySource`，日志输出桶数与总消息数，仍**不消费**（返回 0）。
- `reconcilePendingSegments`：收尾判断改为「所有桶为空且 pending 为空」→ `clearTopicState`。
- `startup-reconcile.ts`：`hasOpen` 改为任一桶非空；其余逻辑不变。

### 6. 不动的部分

- 压缩队列、压缩档格式（已带 `source_id/source_name`）、归档、L4、MIND/SOUL、handoff、REST 契约（`/agents/:id/topics` 已返回来源字段）。
- `latestSummaries` 的 sourceId 过滤保留（历史混合档防御）。

## 测试要求

- **tracker 单测**（`tests/memory/topic/tracker*.test.ts`，若为内联测试则新建文件）：多桶新建/独立计数/独立切段/裁判只作用所属桶/跨桶切换不切段/restoreOpen 多次/`sweepIdle` 超时与不超时。
- **state 单测**：旧格式（只有 `open`）归一；多桶读写；`pending` 与 `openBySource` 并存；损坏隔离/高版本抛错不变。
- **worker 集成**：私聊 + 群聊交替（两个 sessionId）→ 两桶独立；各自关闭后压缩档 `source_id` 正确、L5 只注入当前场景；一个桶关闭不影响另一个；worker 重建（`plugins/agents` 路径或 `restoreTopicOpen` 多次）恢复全部桶；空闲扫描触发收尾并入队压缩；usedSkills 不串桶。
- **reconcile**：多桶保留；全部消费后清状态文件；pending 补压缩仍工作。
- **回归**：现有单桶假设的测试（搜索 `loadTopicState`、`state.open`、`restoreTopicOpen`、`topic-state.json`）按新形态重基；OP-0004 的 4 例语义保持。

## 设计文档（同提交，v0.3 只写现状）

- `docs/design/04-context-pipeline.md`（`code:` 声明含 `memory/reconcile.ts`）：§9.4 现状限制改为「按场景分桶：每桶独立切段/压缩，L5 只注入当前场景；空闲 24h 收尾；`topic-state.json` 为 `openBySource`」；对账段落同步。
- `docs/design/12-runtime.md`（`code:` 声明含 `core/agent-worker.ts`）：更新话题状态落盘/恢复/空闲扫描/技能按桶收集的现状句。
- `docs/design/01-architecture.md` §7 已知限制「话题跟踪」行：改为「按场景分桶（每桶独立；空 idle 收尾）」。
- 如其它 `docs/design/*.md` 出现 `topic-state.json` 单桶表述，一并同步（grep）。

## 不做什么

- 不做跨场景召回（OP-0007）。
- 不做前端来源分组展示（后续可选）。
- 不升 `schemaVersion`、不动压缩档格式、不动 L4。
- 不保留单桶代码路径（无灰度开关）。

## 验收标准

- [ ] 代码 + 测试 + 设计文档同提交（可拆 2–3 个提交，均引用 OP-0006）。
- [ ] 定向测试通过；engine 全量测试通过；`check-test-count` 按实测报告更新 STATUS。
- [ ] 四个门禁全绿（check-design / check-ops / check-docs / `--history --strict` 漂移 0）。
- [ ] 完成登记三件套（队列移除 / completed.md 加行 / CHANGELOG 引用 OP-0006）。
- [ ] `docs/ops/代码审计修复计划.md` 标注 K2 根治落地。

## 风险与回滚

- 行为变化：话题切分从「按 agent」变「按场景」；跨场景连续依赖 L4/recall（用户已选方向）。
- 落盘体积：每轮桶数 ×1KB（通常 <10KB）；空闲回收兜底。
- 回滚：`git revert`；旧版本读新 state 时 `openBySource` 被忽略、视为无开放话题（消息不丢，升级后恢复）——已拍板接受，需在测试里覆盖「旧格式读新形态」的兼容路径。
- 测试重基量最大：现有 worker/topic 测试大量直接用 `state.open`，需全部改到 `openBySource`。

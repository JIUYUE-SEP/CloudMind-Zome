---
op: 7
title: "跨场景显式召回（K2 根治阶段 3）"
date: 2026-11-14
---

# OP-0007 跨场景显式召回（K2 根治阶段 3）

> 本文件是历史计划（定稿 2026-11-14），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。
> 设计依据：[话题场景分桶设计稿](../../ops/话题场景分桶设计稿.md) §6（阶段 3 已拍板：recall 工具增强 + 自动注入同时做，默认开）。

## 目标

分桶之后，私聊/群聊的「最近话题摘要」互相隔离；本操作让 Agent 在需要时仍能想起**其他场景**的内容：

1. **recall 工具增强**：`topics` 输出带 `sourceId/sourceName`；`read` 明确提示结果可能来自其他对话（归档原文本就跨场景）。
2. **自动跨场景召回（默认开）**：当用户消息命中跨场景指代（“上次/之前/还记得/另一个对话/私聊里”等）或当前场景 L5 不足时，自动取**其他场景**最近 1–2 条摘要，以「在另一个对话里……」自然化标注注入；agent 级配置 `crossSceneRecall` 缺省 `true`，可关。
3. 隐私口径写入设计文档：自动注入只给摘要（不含原文）；群聊场景开启后模型可能引用私聊摘要，风险由配置承担（本地单用户）。

## 方案要点

### 1. `memory/topic/store.ts`

- `TopicSummary`（`context/layers.ts`）增可选 `sourceId?: string`、`sourceName?: string`（仅跨场景召回时填充；当前场景摘要不填）。
- 新增 `latestSummariesFromOtherSources(agentId, excludeSourceId, count): Promise<TopicSummary[]>`：
  - 复用现有读档逻辑（`ParseCompressedFile` 已有 `sourceId`）；
  - 跳过 `source_id === excludeSourceId` 与空 sourceId 的档（无法判断来源的不召回）；
  - 按文件倒序取最近 `count` 条（优先 high importance：先扫 high，不足再补最近）；返回时填 `sourceId/sourceName`。
- 不修改 `latestSummaries` 既有签名与行为。

### 2. `core/agent-worker.ts`

- 新增配置字段（见 §3）：`this.config.crossSceneRecall`（布尔，缺省由装配层给 `true`）。
- 计算 L5 时：
  1. 现有 `topicSummaries = latestSummaries(agentId, hotMemoryCount, sessionId)` 不变；
  2. 若 `crossSceneRecall === true` 且（`topicSummaries.length < hotMemoryCount` **或** `looksLikeCrossSceneReference(lastUserText)`），取 `latestSummariesFromOtherSources(agentId, sessionId, 2)`；
  3. 合并进注入列表：优先当前场景在前、跨场景摘要追加在后；每回合最多 2 条；失败只 warn，不影响主链路。
- `looksLikeCrossSceneReference(text)`：中文/英文指代正则（`上次|之前|以前|我们聊过|还记得|那天|另一个对话|其它对话|私聊里|earlier|last time|remember when` 等），纯函数放在 `context/recall.ts` 或 `memory/topic/store.ts`（取一处，附单测）。
- 去重：pipeline 已按 `topic:${id}` 多轮去重，跨场景摘要同样受益；无需额外状态。

### 3. 配置接入

- `packages/shared` 的 `AgentConfig`（或现有 agent 配置类型）增 `crossSceneRecall?: boolean`，缺省语义 = `true`；`plugins/agents/index.ts` 构建 worker config 时透传（`agentConfig.crossSceneRecall ?? true`）。
- 如 REST `PUT /agents/:id` 有字段白名单/校验，同提交放行该字段（先 grep `semanticSearchEnabled` 等既有布尔字段的实现照抄）。
- 前端设置页暴露开关属可选（本操作可只做后端字段 + 默认开；若成本低可顺手加，但不作为验收门槛）。

### 4. `context/recall.ts` / `context/assembler.ts`

- `topicToMessage`：当 `topic.sourceId` 非空（跨场景摘要）→ 文案加「在另一个对话里」，例如 `用户之前在另一个对话里聊过「label」这个话题：…`；当前场景摘要保持不变。`topicToMessage` 纯函数加单测。
- 跨场景摘要与当前场景摘要共用 L5 层与降级顺序（不新增层）；总预算/降级不受影响。

### 5. `tools/builtin/recall.ts`

- `action=topics` 输出项增加 `sourceId`、`sourceName`（`listCompressedTopicMeta` 已返回）；保留分页与 total。
- `action=read`（query/topicId）输出附一句边界说明：「归档原文可能来自其他对话」，不改数据边界声明。
- 不改 `RecallService` 的读取逻辑。

## 测试要求

- store：`latestSummariesFromOtherSources` 过滤同来源/空来源、倒序、high 优先、无匹配返回空。
- worker：命中指代词 → 注入其他场景摘要（带来源标注）；未命中原词但当前场景 L5 不足 → 也注入；`crossSceneRecall=false` → 完全不注入；每回合上限 2 条；失败不阻断回合。
- recall 文案：`topicToMessage` 跨场景标注、当前场景不标注。
- recall 工具：topics 输出含 sourceId/sourceName；read 输出含边界说明。
- 回归：OP-0004 的 L5 过滤用例（当前场景）仍通过。

## 设计文档（同提交，v0.3 只写现状）

- `docs/design/04-context-pipeline.md`：L5/召回段补「跨场景摘要自动召回（默认开、上限 2 条、带『在另一个对话里』标注、agent 级可关）」；§9.4 同步。
- `docs/design/01-architecture.md` §7 话题行：补「跨场景由 L4 + recall + 可选自动召回承担」。
- `docs/design/12-runtime.md`：worker L5 计算与跨场景召回注入口径。
- `docs/design/14-tools.md`：`recall` 工具行/说明（topics 带来源、read 跨对话提示）。
- `docs/design/11-memory-recall.md`（若涉及 recall 能力描述）同步。

## 不做什么

- 不做摘要级向量索引（压缩档全文检索另议）。
- 不做跨 agent 记忆共享（intermind 独立通道）。
- 不做前端「跨场景召回」专属 UI（设置页开关可选）。

## 验收标准

- [ ] 代码 + 测试 + 设计文档同提交（可拆 2 个提交，均引用 OP-0007）。
- [ ] 定向测试通过；engine 全量测试通过；`check-test-count` 按实测报告更新 STATUS。
- [ ] 四门禁全绿（含 `--history --strict` 漂移 0）。
- [ ] 完成登记三件套 + `docs/ops/代码审计修复计划.md` 标注。

## 风险与回滚

- 隐私：自动注入把其他场景摘要带入当前场景（用户已选默认开）；设计文档明确口径，配置可关。
- 噪声：指代误报导致多注入 1–2 条；上限 2 条 + 摘要长度既有 500 字符上限兜底。
- 回滚：`crossSceneRecall=false` 即回到 OP-0004 行为（无需回滚代码）。

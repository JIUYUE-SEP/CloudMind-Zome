---
id: 13
title: "记忆存储与向量索引"
verified: 2026-11-10
code: ["services/engine/src/plugins/memory/document-store.ts", "services/engine/src/memory/repositories/message.ts", "services/engine/src/memory/indexer.ts", "crates/zome-sidecar/src/vector/mod.rs"]
---

# 记忆存储与向量索引

> 本文是 §13 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。

> 拆自 §1《系统总览与启动链》原 §4.5（记忆系统）与 §9.1（embeddings 内存增长评估，2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用）。
> 一句话边界：本文管「记忆怎么落盘、怎么索引、怎么取回、驻留多少」；每轮怎么把这些内容组装进上下文见 §4《ContextPipeline 分层与降级》，语义召回为什么要判 similarity 而不是 score 见 §11《长期记忆召回对齐》。

## 1. 存储栈（DocumentStore / Repositories / MemoryIndexer）

```
┌─────────────────────────────────────────────┐
│  DocumentStore（plugins/memory/）            │
│  - 泛型 JSON/JSONL 文件存储                  │
│  - tmp+rename 原子写，按文件串行写队列        │
│  - Windows EPERM/EBUSY 递增退避重试 5 次     │
│  - readLines 读缓存（mtime+size 指纹失效，    │
│    进程内写主动失效，返回深拷贝防污染）        │
│  - schemaVersion 版本戳 + MigrationChain     │
│    读时惰性迁移（P1-1；高版本显式报错，       │
│    versioning.ts）                           │
│  - readLines / readLinesCachedWhere 有        │
│    100MB 硬上限；归档读走 readLastLine /      │
│    readLinesWhere / readLinesLazy，归档写走   │
│    rewriteLines（内存与文件大小无关）          │
├─────────────────────────────────────────────┤
│  Repositories（memory/repositories/）        │
│  - agent.ts     → agents/<id>/agent.json     │
│  - message.ts   → agents/<id>/messages.jsonl │
│  - memory.ts    → agents/<id>/memories.jsonl │
│  - action.ts    → agents/<id>/actions.jsonl  │
│  - llm-call.ts  → agents/<id>/llm_calls.jsonl│
├─────────────────────────────────────────────┤
│  MemoryIndexer（memory/indexer.ts）          │
│  - embed：OpenAI SDK embedder（5s 超时包装） │
│  - upsert/search：sidecar gRPC（HNSW）       │
│  - sidecar 不可用时整体静默跳过              │
└─────────────────────────────────────────────┘
```

> 路径口径：`DocumentStore` 实现在 `services/engine/src/plugins/memory/document-store.ts`（随 Cordis 插件迁移从 `src/memory/` 迁出）；框内其余为 `src/memory/` 下现状。

## 2. 数据目录（消息双轨）

热存储 `messages.jsonl` 之外，话题压缩把原文归档进 `messages_archived.jsonl`；用户可见的聊天接口（`GET /chat/:agentId/messages`）跨存储读取两者（`listBySessionWithArchived`，按 createdAt 归并、limit/before 真分页）——用户看的完整历史不因压缩消失；她的上下文（L1/L3-L6 组装 / L4 的归档排除（`importance=high` 除外） / reconcile / 压缩）仍只走热存储，不受影响。

`POST /agents/:id/topics/:topicId/restore` 把归档原文写回热存储且**保留归档行**（双轨各归其位）→ 跨存储读按「热存储优先」同 id 去重（`memory/repositories/message.ts` 的 P4-d 去重）；归档写入按消息 id 幂等（写入前先流式读一次归档、取这批 id 的已存在行，同 id 重复 append 被过滤——崩溃窗口/重跑不产重复归档行；「先写归档、后删热存储」的原子序不变），recall 读取按消息 id 去重（历史遗留重复行保留首次出现、分页 `total` 按去重后计，见本文 §3），历史接口已按 P4-d 去重。

热存储另有 `removeByIds(ids)`（DocumentStore 原子过滤重写、只删不归档）：供 step 落盘中途失败时回滚本 step 已写入的消息（见 §12《核心运行时（AgentWorker / ReAct / 换班移交）》），保证热存储只含完整 step——与 `archiveAndRemove`「先归档后删」语义相反，两者不可混用。

> `DATA_DIR` 完整目录树见 §16《配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）》§3。

## 3. 回忆工具（recall，有损在场 + 无损可及）

L5 摘要在场维持连续，归档原文经 `recall` 工具主动取回（topics 浏览记忆目录 → read 按 topicId/关键词分页读原文）——「阁楼永远在，上去要费劲（分页），她想上才上（主动调用）」；read 结果按消息 id 去重（同一 id 的重复归档行只保留首次出现顺序中的那一条，不重复呈现；分页 `offset`/`limit` 语义不变、`total` 按去重后条数计），**普通**归档原文不经 L4 语义检索自动注入，`importance=high` 话题原文例外（保留向量并经 `highKept` 从归档回读，见 §11《长期记忆召回对齐》）。

## 4. 跨会话语义检索

已实现为 ContextPipeline 的 L4 层（`context/semantic.ts` 的 `SemanticRetriever`，见 §4《ContextPipeline 分层与降级》）——embedder + sidecar HNSW 由 `MemoryIndexer` 承载，检索结果经 pipeline 注入、参与预算与降级；sidecar 不可用时（不可达 / 超时 / embed 失败）静默降级为空；**明确报错（`SidecarCallError`）不静默降级而上抛**，由组装层 `retrievalFailed` 告知（见 §4《ContextPipeline 分层与降级》）。

`importance=high` 话题的归档原文是例外（保留向量并从归档回读），准入/排序口径见 §11《长期记忆召回对齐》。

## 5. embeddings 内存增长评估与触发条件（P1-5，review M9）

> 本节数值口径的实现见 `crates/zome-sidecar/src/vector/mod.rs`（`estimate_resident_bytes` / `MEM_WARN_DOCS` / `MEM_LOG_STRIDE_DOCS` 等常量），现纳入本文 `code:` 归属，改动须同提交同步本节。

**现状**：sidecar `get_or_load` 把每个 agent 的全部向量驻留内存（`docs` HashMap 与 HNSW 图各持一份，hnsw_rs 的 Point 按值持有数据），无淘汰无上限。磁盘侧已由 P0-5 治理（启动 compaction 重写去重）；M14 起已压缩归档话题的消息向量经 `DeleteDocs` tombstone 删除（docs/doc_ids 移除即不可检索，墓碑行落盘；**`importance=high` 话题除外**——决策 6 要求保留更多原文引用，其向量不删且 L4 可跨档召回，见 §11《长期记忆召回对齐》），M47 起孤儿点（重复 upsert 旧点 + 已删文档点）超阈值触发运行期 compaction 物理剔除；P1-5 治理观测——冷载入与每跨 1 万条记录驻留估算日志，≥5 万条升 warn。

**量化**（默认 text-embedding-3-small，1536 维）：

| 指标 | 数值 |
|------|------|
| 每 doc 驻留 | ≈ 13.3KB（向量 6KB × 2 份 + ~1KB 映射/链接开销） |
| 磁盘每行 JSON | ≈ 14KB |
| 索引速率 | 每轮对话的用户与 assistant 消息全部入索引 |
| 中度使用 60 条/天 | ≈ 2.2 万条/年 ≈ 驻留 290MB |
| 重度使用 150 条/天 | ≈ 5.5 万条/年 ≈ 驻留 730MB |
| 10 万条 | ≈ 驻留 1.3GB / 磁盘 1.4GB |
| high 话题永久驻留 | 按 10–20% 话题判 high、2000 话题/年、20 条/话题估 ≈ **53–106MB/年**（2000×10–20%×20×13.3KB；这部分不随归档删除，见 §11《长期记忆召回对齐》high 跨档召回） |

**不设驻留上限的方案评估**：

- **A（内存上限 + LRU 逐出）**：hnsw_rs 不支持删点且 Point 按值持有向量——逐出 `docs` 并不释放图内存；真逐出需重建热图 + 冷数据按需回载并合并结果，改动落在召回路径上，高复杂高风险。
- **B（热冷分层）**：冷侧留磁盘意味着每次 search 解析数百 MB JSON，不可行；冷侧再建索引等于自建向量库，过度设计。
- **C（图/向量分离）**：hnsw_rs 不支持向量与图分离；换支持 mmap 的 usearch 在 P0-5 已因 C++ 工具链风险否决，当前栈不可行。
- **D（监控 + 文档化，所选）**：16GB 内存机器下中度使用 4-5 年、重度约 2 年才到 1.3GB 痛点；观测成本极低，把根治留到规模临近，成本收益最匹配。

**回来做根治的量化触发条件（满足任一即启动）**：

1. 单 agent 文档数 > 100,000（1536 维 ≈ 1.3GB 驻留；sidecar 每跨 1 万条有 info 日志可直接观测，≥5 万条时 warn 已提前报警）
2. `embeddings.jsonl` 单文件 > 1GB
3. sidecar 进程 RSS 观测值 > 2GB（人工观测项，无自动指标——代码只按条数估算驻留与告警）
4. 换更高维 embedding 模型（如 3072 维）时按 `docs × (dim×4×2 + 1KB)` 重新折算，上述阈值等比下调

**根治方向预选**：优先评估支持向量外置/mmap 的嵌入式向量库（usearch、sqlite-vec、lancedb），不在 hnsw_rs 上自研 LRU。

## 6. 相邻设计合同

- 检索结果的准入、置信度分档与自然化注入：§4《ContextPipeline 分层与降级》、§11《长期记忆召回对齐》
- 向量引擎侧车怎么起来（可选、缺省关、关停按平台：POSIX 两段式 / Windows 单步）：§10《sidecar 自启唤醒》
- `DATA_DIR` 目录树与 `config.json`：§16《配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）》

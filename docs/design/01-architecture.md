---
id: 1
title: "系统总览与启动链"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/bootstrap.ts"]
supersedes: []
superseded_by: null
---

# CloudMind-Zome 系统总览与启动链

> 本文是 §1 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。
> 2026-11-10 对账修正：已知限制分页口径（sessions 用 before 游标）、功能表补后台看护/换班移交/外部插件、关停双超时、bootstrap 行数与 plugins 目录口径、层间边界代理特例、新增两条已知限制（话题单桶 / Provider 退役范围）、Engine 首现写法。
> 2026-11-10 代码审计回填：Provider 退役范围的已知限制补「嵌入 provider 查无时回退 Mock → 该 worker 不建索引器、语义检索整体静默关闭（不污染索引）」。

> 版本：2.8 | 日期：2026-11-10 | 分支：main
> 本文是设计的**总览与入口**：项目定位、技术栈、后端分层、启动链、机制索引、能力边界，描述代码的**当前状态**。机制细则按机制拆到 §4–§17，每份是那份机制的单一事实源——本文不复述，只索引。
> 注：下面 2.4 / 2.5 / 2.7 三行变更记录里的 `§N` 是**拆分前**的章节号，与现行 § 编号无关；新旧对应关系见本文 §5。
> 2.8 变更（2026-11-10 按机制拆分）：原 §4–§9 正文迁出为 §12–§17 六份设计合同（§12 核心运行时 / §13 记忆存储与向量索引 / §14 工具系统 / §15 通信协议 / §16 配置系统与数据目录 / §17 错误处理、安全模型与已知限制）；原 §4.4 ContextPipeline 与 §5.3 Intermind 正文收敛为简述 + 指向 §4/§11 与 §6；新增「启动链」「核心机制去向」「机制索引」三节。内容不删减，只迁位与去重。
> 2.7 变更（2026-11-10 文档体系迁移）：turn.end `aborted.reason` 五值均可产出（`user` / `watchdog` / `stalled` / `timeout` 计划步骤硬超时 / `shutdown` 优雅关停；2026-11-05 审计 P1-7 补齐）；内置工具表补齐 generate_image / load_tool；Provider 装配、数据目录与 §8 路径校验按当前实现校正；source 行号校订。
> 2.5 变更（2026-11-01 看门狗 P3）：插件数 22 → 23（新增 `plugins/watchdog`，可整体摘除）；bootstrap 166 → 178 行；工具接口新增可选 `timeoutMs` 执行上限声明；新增 `GET /system/watchdog` 与 `settings.watchdog` 运行期参数。
> 2.4 变更（2026-11-01 文档对账）：内置工具数 13 → 15（generate_image / load_tool 已落地，从「未实现」表移除）；上下文层表述对齐 L2 已删事实；WS 帧补齐 turn.end / handoff.update；§9 表格行错位归位。

---

## 1. 项目定位

CloudMind-Zome 是一个**单用户本地 Web 应用**（Engine（引擎） + Nuxt 前端），核心定位是"数字生命 / 人形栖息地"（多 Agent 协作是能力，不是产品定位）。

- **单用户**：无登录/注册流程，所有数据本地存储
- **本地优先**：运行时数据默认落在 `~/.cloudmind-zome`（sidecar 若运行会解析统一数据目录并在其启动 engine 时注入；旧默认目录数据由 sidecar 启动时一次性迁移）。均可用 `CLOUDMIND_DATA_DIR` 覆盖（详见 §16《配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）》§3）
- **形态**：Web 应用（engine + web 前端）；Rust sidecar 为可选性能组件（向量记忆），不启动则语义检索静默降级

### 1.1 核心功能（当前已实现）

| 功能 | 说明 | 关键代码 |
|------|------|----------|
| 私聊 | 用户与单个 Agent 一对一对话，流式输出 | `services/engine/src/api/ws/handler.ts` |
| 群聊 | 多 Agent 群组对话，@mention 路由 | `services/engine/src/conductor/` |
| Intermind | 人形间私信一期：`send_private_message` 写信 + 唤醒/搭车感知回合 + 独立 intermind 会话空间（邮箱对称双写）+ 审计 + REST 只读 | `services/engine/src/intermind/`、`tools/builtin/send_private_message.ts`、`api/routes/intermind.ts` |
| Agent 编辑 | Agent 数字生命资料编辑与管理 | `apps/web/pages/agents/`（列表 `index.vue`、新建 `new.vue`、编辑 `[id]/edit.vue`） |
| 工具调用 | 15 个内置工具 + MCP 动态工具，写类/出网操作需人工审批（私信免审批但审计留痕；recall 读自己的记忆免审批） | `services/engine/src/tools/` |
| ContextPipeline | L1/L3/L4/L5/L6 分层组装（L2 @提及层已删）+ 降级 + 话题压缩归档 + L4 语义检索 + 记忆自然化注入（Phase 1–7 全部完成） | `services/engine/src/context/`、`services/engine/src/memory/topic/`、`services/engine/src/mind/` |
| 算力平台 | 管理 LLM Provider（API Key、Base URL、模型列表） | `services/engine/src/api/routes/compute.ts` |
| 记忆系统 | per-Agent JSON/JSONL + 跨会话语义检索 | `services/engine/src/memory/` |
| 任务调度 | Cron 定时任务 | `services/engine/src/scheduler/` |
| 蓝图工作流 | start/llm/tool/end 节点，线性链执行 | `services/engine/src/blueprint/` |
| Plan | 计划创建/执行/暂停/重试（REST，plans.jsonl 持久化，重启 running 回退 pending 续跑） | `services/engine/src/plan/` + `api/routes/plans.ts` |
| Subagent | `dispatch_subagent`（delegate 借用人形 / puppet 傀儡分身）+ `dispatch_subagent_batch`（swarm 批量傀儡）；后台任务持久化、重启标 lost、输出双轨、终态可 resume、完成通知注入 owner | `services/engine/src/subagent/` |
| 换班移交（§12） | 上下文水位撞顶写交接书并自动续跑：棒数保险丝、打断、链代际闩锁 | `services/engine/src/handoff/`、`services/engine/src/plugins/handoff/` |
| Skill 系统 | 已工具化：L1 注技能目录（发现），正文经 `skill` 工具按名取回；活跃保护（压缩摘要记 usedSkills，组装自动重取）、hot reload、调用记录；SKILL.md 双格式：YAML frontmatter（生态对齐，优先）与行前缀（`Name:` 等，兼容回退） | `services/engine/src/skills/` + `tools/builtin/skill.ts` |
| MCP 接入 | stdio MCP server（mcp-servers.json），工具 `mcp__` 命名注入同管线；审批 fail-closed + toolOverrides 覆盖；调用失败自愈封顶一次（single-flight 重连）、断线保注册 | `services/engine/src/tools/mcp/` |
| 外部插件（器官） | 用户自装纯 JS 插件：清单驱动加载（`plugins.json` / per-agent `plugins.yml`）、`ext__` 工具注册、全局/per-agent 启用与 config 管理面（变更**重启 engine 生效**，无热重载） | `services/engine/src/plugins/external/`、`services/engine/src/api/routes/plugins.ts` |
| 向量记忆 | 消息 embed 后经 sidecar HNSW 索引，检索注入上下文 | `services/engine/src/memory/indexer.ts` + `sidecar/client.ts` |
| 用户档案 / 心智侧写 | 昵称/简介/代表色，**纯前端 localStorage**，不经 engine | `apps/web/stores/user-profile.ts`、`stores/self-image.ts` |
| 日志 | pino 统一出口（stdout + 内存环形缓冲多流，`ZOME_LOG_LEVEL` 控级别）+ REST 查询 + 前端 LogPanel | `services/engine/src/plugins/log/` + `routes/logs.ts` |
| 后台看护（§5） | turn 级卡死检测与中断：L0 流空闲超时 / L1 step 心跳 / L2 语义审查 | `services/engine/src/plugins/watchdog/` |

### 1.2 明确未实现的功能

| 功能 | 状态 | 说明 |
|------|------|------|
| 公共 Skill 池 | ❌ 未实现 | 已支持三目录加载：`packages/skills`、`DATA_DIR/skills`、Agent 私有目录 |
| 蓝图分支/条件/审批 | ❌ 未实现 | 蓝图仅线性链执行；`requiresApproval` 工具在蓝图中直接拒绝 |
| 限流机制（通用） | ❌ 未实现 | 仅 swarm 批量派发有 429 限流自适应续跑，非通用限流 |
| 多用户支持 | ❌ 未实现 | 单用户本地应用，无用户隔离 |

---

## 2. 技术栈

| 层级 | 技术 |
|------|------|
| 后端框架 | Node.js 22 + Fastify 5 |
| 数据存储 | 文件系统（per-Agent JSON/JSONL，无数据库） |
| 向量检索 | Rust sidecar HNSW（hnsw_rs，余弦距离，单点增量插入；append-only JSONL 增量持久化 + 启动/运行期 compaction；归档消息向量经 DeleteDocs tombstone 删除） |
| LLM 客户端 | Provider 协议族（2026-08-08）：responses / anthropic / chat_completions 三适配器，统一实现 `LLMProvider` 接口；chat 兼容层走 OpenAI SDK，responses/anthropic 走 fetch + 手写 SSE |
| Token 计数 | engine 内 `@dqbd/tiktoken`（cl100k_base） |
| 任务调度 | cron-parser + setInterval 轮询（`services/engine/src/scheduler/`） |
| 前端 | Nuxt 3 + Vue 3 + Pinia + TypeScript |
| 实时通信 | WebSocket（`@fastify/websocket`） |
| 进程守护 | sidecar supervisor（可选；健康检查复用静态 reqwest 客户端 + 指数退避重启，永不放弃） |

---

## 3. 后端分层架构

### 3.1 目录结构

```
├── services/engine/        # Node.js 引擎核心
│   ├── src/bootstrap.ts   # 薄组合根（P9 收官 + 第二阶段）：23 插件挂载 → assertServices → engine/ready → http.listen → sidecar 自启唤醒（可选默认关）→ 关停钩（含 sidecar 两段式终止）
│   ├── src/plugins/       # Cordis 内部插件，23 个（P0–P9 全部进场：log/config/llm/tools/skills/memory/mind/pipeline/compute/agents/conductor/blueprint/handoff/scheduler/plans/intermind/subagents/perception/invariants/sidecar/http/external/watchdog；`plugins/` 下 24 个子目录，其中 approval-audit 为被 import 的模块、非挂载插件；另有 _template.ts/README.md/require-services.ts 模块文件）
│   ├── src/api/           # Fastify REST + WebSocket + Swagger(/docs)
│   ├── src/core/          # AgentWorker、ReAct 循环（react/）、pipeline-factory
│   ├── src/compute/       # 上下文窗口（W）解析与 LLM usage 聚合
│   ├── src/context/       # ContextPipeline（layers/downgrade/assembler/recall/semantic/token-counter/truncate/pipeline）
│   ├── src/mind/          # SOUL.md/MIND.md 加载、规则检索、经验沉淀（Phase 6/7）
│   ├── src/memory/        # indexer、recall、reconcile、repositories/、topic/（话题检测/压缩/归档）；DocumentStore 在 plugins/memory/
│   ├── src/tools/         # 工具类型 + builtin/ 15 个内置工具 + mcp/（MCP 客户端与工具包装）+ external/（命名规范化）；注册表面在 plugins/tools/
│   ├── src/provider/      # LLM / Embedder / ImageGen Provider
│   │   └── protocols/     # Provider 协议族：openai-compatible-chat / openai-responses / anthropic-messages + 共享 SSE/HTTP 基建
│   ├── src/scheduler/     # 定时任务
│   ├── src/blueprint/     # 蓝图工作流
│   ├── src/conductor/     # 群聊 @mention 路由
│   ├── src/handoff/       # 换班移交控制面（manager/state/registry/resume-loop；实例由 plugins/handoff 持有）
│   ├── src/intermind/     # 人形间私信服务（实例由 plugins/intermind 持有）
│   ├── src/plan/          # PlanManager + plans.jsonl 持久化（重启 running 回退 pending）
│   ├── src/subagent/      # 派发（delegate/puppet）、任务持久化（task-repository）、swarm 调度核（agent-run-batch）、终态通知（notify）、Puppet 型号库（puppet-models）
│   ├── src/skills/        # SKILL.md 加载（loader）+ 技能服务（service：目录/取正文/调用记录）
│   ├── src/config/        # config.json、路径、AES-256-GCM 加密
│   └── src/sidecar/       # sidecar gRPC 客户端
├── crates/zome-sidecar/   # Rust 性能侧车
│   ├── src/vector/        # HNSW 向量索引
│   └── src/supervisor/    # engine 进程守护
├── apps/web/              # Nuxt 前端（dev 端口 3000）
└── packages/              # shared（共享类型）、skills（内置 SKILL.md）
```

### 3.2 层间边界

**前端（`apps/web/`）→ 引擎（`services/engine/`）**：主 API（REST / WebSocket）直连（无网关层，engine 绑定 `127.0.0.1:8848`）；生图取图与 dev token 两个特例经 Nuxt/nitro 服务端路由（见 §2）
**引擎（`services/engine/`）→ Rust sidecar（`crates/zome-sidecar/`）**：通过 gRPC（默认 `127.0.0.1:50051`）调用；sidecar **可选**，不可用时向量记忆静默降级，其余功能不受影响。启动路径两条：手动 `cargo run`（engine 纳用不重复拉起），或自启唤醒（`settings.sidecarAutoStart` 默认关——engine listen 后 fire-and-forget 拉起，五档二进制发现序，全灭 warn 降级不炸启动；engine 关停两段式终止子进程；其 supervisor 收编拓扑既有——sidecar 启动见 engine.pid 纳管不重复 spawn）

---

## 4. 启动链

`services/engine/src/bootstrap.ts` 是薄组合根：**装配顺序本身是合同的一部分**——每条边的位次都有时序理由，改序前先读对应插件的头注。按发生顺序：

| # | 步骤 | 事实要点 |
|---|---|---|
| 1 | 建根 context | `new Context()`；根 fiber 不可 dispose（dispose 根 = restart，P3 实证），关停只处置子 fiber |
| 2 | 挂 23 个 Cordis 插件（逐个 await） | log → config → llm → tools → memory → mind → pipeline → compute → conductor → blueprint → handoff → sidecar → skills → agents → scheduler → plans → perception → invariants → intermind → subagents → watchdog → http → external |
| 3 | `assertServices`（fail-fast） | 断言 22 个服务就位；cordis 对 PENDING 纤维的 `await plugin()` 立即落定（promise 兑现 ≠ 激活），故挂载完成即断言——缺失启动即炸，不带病进运行时。watchdog 可整体摘除，不在断言列表（摘除后 `GET /system/watchdog` 如实报 `enabled: false`，见 §5） |
| 4 | `engine/ready`（serial 派发一次） | 监听按注册序执行：memory 启动对账先落定，`scheduler.start()` 后起轮询——原「启动对账 → scheduler.start() → createServer」先后序的事件化表达 |
| 5 | `http.listen()` | createServer → token 就绪 → EADDRINUSE exit 2 → banner，全部收在 http 插件 `listen()` 面内；`engine.pid` 在 listen 成功后写（sidecar 收编/击杀用） |
| 6 | sidecar 自启唤醒（fire-and-forget） | `void startSidecarIfEnabled({...}).catch(warn)`；锚点在 listen 之后（sidecar 不服务启动路径，listen 优先）；开关缺省 `false` 时函数内直返零副作用；二进制全灭 warn 降级不炸启动（细节见 §10《sidecar 自启唤醒》） |
| 7 | 注册关停钩 | `registerShutdownHandlers`，drain 超时 10s、close 超时 5s 双兜底（stop 段不设超时、全程 try/catch 不阻断），分 stop / drain / close 三段（见下） |

**挂载序上的三个 config 回调（过渡形态）**：`memory.onTopicArchived`、`skills.getAgentConfig`、`agents.getSubagentServices` / `agents.getSidecar`——闭包延迟求值，首个 worker 创建时才取，届时下游插件（intermind / subagents / sidecar）已上架；http 侧对 watchdog 用 config 回调（`onProvide` / `getWatchdog`）而非 `inject`，否则摘掉 watchdog 会让 http 永远 PENDING。

**关停钩三段**（`registerShutdownHandlers`）：

1. **stop** — 先停收新任务：`scheduler.stop()`（不再触发新压缩段）→ 对 `workerRegistry.all()` 逐个 `abortCurrentTurn("shutdown")`（显式标 `shutdown`，否则终帧 reason 经 `resolveAbortReason` 退成 `user`，前端把「引擎重启」显示成「用户点了停止」）。放在 stop 段而非 drain 段：先让回合开始收尾，drain 才有稳定队列可等。
2. **drain** — `Promise.allSettled` 等全部 worker 的 `drainCompression()`，存量清零。
3. **close** — `toolsFiber.dispose()`（MCP close 挂 tools 插件 disposer）→ `httpFiber.dispose()`（`app.close()` 挂 http 插件 disposer）→ `stopSidecar()`（sidecar 两段式终止，自身全 catch 不抛）。只处置子 fiber，严禁碰根 fiber。

Windows 上 `taskkill /F` 强杀不触发本 handler——那条路径的重启孤儿由启动对账兜底（对账在 memory 插件，由 `engine/ready` 驱动）。

**启动失败**：`main()` 抛错 → `logger.error` → `flushStdout()` → `process.exit(1)`。先冲刷 stdout 缓冲，否则 POSIX 管道下启动失败日志可能被截断，恰是排障最需要的证据。

---

## 5. 核心机制去向（原 §4–§9）

原 §4–§9 的正文已按机制迁出（对应关系：原 §4.1–§4.3 → §12、原 §4.4 → §4/§11、原 §4.5 + 原 §9.1 → §13、原 §4.6 → §14、原 §5.1–§5.2 → §15、原 §5.3 → §6、原 §6 → §16、原 §7–§9 → §17）。本文只保留两段入口简述，细节不再在这里维护。

**ContextPipeline（原 §4.4）**：每轮 LLM 调用前由 `services/engine/src/context/pipeline.ts` 组装上下文——L1/L3/L4/L5/L6-core/L6-ext 分层，降级顺序 L5 → L4 → L6-ext → L3，预算按型号表 `contextWindow` → Agent `maxContextTokens` → 缺省 `80000` 三档解析（`reserveRatio=0.1`）；话题压缩归档、L4 语义检索与记忆自然化注入（Phase 1–7 全部完成）。分层/降级/话题压缩/MIND 沉淀见 §4《ContextPipeline 分层与降级》；L4 的准入与排序拆分、`importance=high` 话题跨档召回见 §11《长期记忆召回对齐》。

**Intermind（原 §5.3）**：人形间私信一期——`send_private_message` 写信、唤醒/搭车感知回合、邮箱对称双写、三防线、REST 只读、热存储 200 条封顶。见 §6《Intermind 人形间私信》。

---

## 6. 机制索引

新读者从这里按机制跳转；每份文档各自维护自己的 `code:` 归属（同提交纪律由 `node tools/check-design.mjs --history` 看住）。

| § | 主题 | 一句话职责 | 文档 |
|---|---|---|---|
| §4 | ContextPipeline 分层与降级 | 每轮怎么组装上下文：分层、降级顺序、预算、话题压缩与记忆自然化注入 | [04-context-pipeline.md](04-context-pipeline.md) |
| §5 | 后台看护（心跳 + 语义审查） | turn 级卡死检测与中断：L0 流空闲超时 / L1 step 心跳 / L2 语义审查 | [05-watchdog.md](05-watchdog.md) |
| §6 | Intermind 人形间私信 | 人形对人形的私信通道：对称双写、唤醒与搭车、三防线、REST 只读 | [06-intermind.md](06-intermind.md) |
| §7 | 动态工具按需目录 | 动态工具（`mcp__`/`ext__`）缩略目录常驻 + `load_tool` 取回即注入 | [07-tool-catalog.md](07-tool-catalog.md) |
| §8 | 动态工具 blurb LLM 策展 | 目录 blurb 首现一次批量概括、落盘永久复用、失败回退机械截断 | [08-tool-blurb.md](08-tool-blurb.md) |
| §9 | blurb 管理面 v3 | blurb 四态可见、手动重生成、用户编辑永不被覆盖、设置子页 | [09-blurb-management.md](09-blurb-management.md) |
| §10 | sidecar 自启唤醒 | engine listen 后可选拉起 sidecar：纳用优先、五档发现序、两段式关停 | [10-sidecar-autostart.md](10-sidecar-autostart.md) |
| §11 | 长期记忆召回对齐 | L4 准入判 `similarity`、`score` 只排序；high 话题保留向量并从归档回读 | [11-memory-recall.md](11-memory-recall.md) |
| §12 | 核心运行时（AgentWorker / ReAct / 换班移交） | 单 Agent 串行队列、ReAct 水位与兜底、撞顶换班（交接书四件套 + 仲裁面） | [12-runtime.md](12-runtime.md) |
| §13 | 记忆存储与向量索引 | DocumentStore / Repositories / MemoryIndexer、消息双轨、recall、向量驻留评估 | [13-memory-storage.md](13-memory-storage.md) |
| §14 | 工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号） | 15 个内置工具与审批矩阵、`Tool.timeoutMs`、全部信任开关、傀儡型号、MCP 包装 | [14-tools.md](14-tools.md) |
| §15 | 通信协议（WebSocket / 群聊路由） | WS 两条路径与帧契约、握手校验、群聊 @mention 路由 | [15-communication.md](15-communication.md) |
| §16 | 配置系统与数据目录（config.json / Provider 装配 / DATA_DIR） | 配置骨架与加密、Provider 协议族与热更、DATA_DIR 目录树 | [16-config-and-data.md](16-config-and-data.md) |
| §17 | 错误处理、安全模型与已知限制 | 韧性层与 SmartStop 现状、安全模型与脱敏红线、已知限制索引 | [17-errors-and-security.md](17-errors-and-security.md) |
| —（§3 §5.7） | 外部插件（器官） | 用户自装纯 JS 插件的加载/清单/管理面与开发约定（无独立 § 合同，详见 §3 §5.7） | [03-engineering.md](03-engineering.md) §5.7 |

---

## 7. 已知限制

| 限制 | 现状 | 影响 |
|------|------|------|
| 消息历史读取 | 已分页：chat 与 sessions 历史走 before 游标（跨存储 / 跨成员合并）；actions / memory 走 limit+offset（缺省 100、上限 500，非法值回落缺省，见 §2《REST / WebSocket 接口合同》） | 超长会话需多次请求，不一次性全量加载 |
| sidecar 可选 | 不可用时向量记忆静默降级 | 无语义检索但对话正常 |
| HNSW 索引 | 全量驻留内存 + 增量持久化（P0-5 增量插入/启动 compaction；M14 归档 tombstone 删除；M47 运行期 compaction；P1-5 驻留估算监控） | 无驻留上限，根治触发条件见 §13《记忆存储与向量索引》§5 |
| run_command 无沙箱 | 依赖人工审批兜底（不可免问，每次必批） | 审批误放行即任意执行 |
| 话题跟踪 | per-agent 单桶（不分会话）：跨场景消息可进同一话题段，L5 摘要可能串味（见 NEXT_STEPS K2 / §4 §9.4） | 话题边界按 agent 而非会话判定 |
| Provider 热更/删除 | 只退役主算力链与 fallback 链 worker；`embedderProviderId` / `imageProviderId` 引用不退役（配置变更下次 worker 重建生效；删除后嵌入 provider 查无时回退 `MockEmbedderProvider`——该 worker 不建 `MemoryIndexer`，语义检索整体静默关闭、不污染索引；生图报未配置） | 嵌入/生图 provider 改配不即时生效 |

> 本表是跨机制的能力边界，唯一维护点在本文；§17《错误处理、安全模型与已知限制》只补记与错误处理/安全直接相关的机制细节，不重复此表。

---

## 8. 文档维护原则

1. **本文是 §1 设计合同**：只放总览、技术栈、分层、启动链、机制索引与能力边界；机制细则在 §4–§17，冲突以 `DESIGN.md` 不变量为准，且必须同提交修订。
2. **改代码就改对应那份 § 文档**：某份设计文档 `code:` 声明的文件被改，同提交改那份文档（`Design: none` 例外）；本文只在启动链、分层边界、机制索引或限制表变化时更新。
3. **分区记录**：当前状态写 `docs/design/`；未实施写 `NEXT_STEPS.md`；历史与已移除写 `docs/legacy/`（只增不改）；不混写。
4. **数字不写在这里**：测试数 / 版本 / 门禁状态以 `STATUS.md` 为唯一来源。
5. **§ 编号永久冻结**：新增机制才新增 §，不重排、不复用。新增 § 必须同时登记 `DESIGN.md` 设计树索引与本文「机制索引」，`code:` 路径全仓唯一归属（门禁 P0 校验）。
6. **发现与代码不符的内容立即删除或修正**，不留过时信息。

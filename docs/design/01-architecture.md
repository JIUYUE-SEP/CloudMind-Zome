---
id: 1
title: "系统架构与启动链"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/bootstrap.ts"]
supersedes: []
superseded_by: null
---

# CloudMind-Zome 架构文档

> 本文是 §1 设计合同；原则与不变量见 `DESIGN.md`，当前数字见 `STATUS.md`，历史版本见 `docs/legacy/`。

> 版本：2.7 | 日期：2026-11-10 | 分支：main
> 本文档是唯一的架构真相源，描述代码的**当前状态**。
> 2.7 变更（2026-11-10 文档体系迁移）：turn.end `aborted.reason` 五值均可产出（`user` / `watchdog` / `stalled` / `timeout` 计划步骤硬超时 / `shutdown` 优雅关停；2026-11-05 审计 P1-7 补齐）；内置工具表补齐 generate_image / load_tool；Provider 装配、数据目录与 §8 路径校验按当前实现校正；source 行号校订。
> 2.5 变更（2026-11-01 看门狗 P3）：插件数 22 → 23（新增 `plugins/watchdog`，可整体摘除）；bootstrap 166 → 178 行；工具接口新增可选 `timeoutMs` 执行上限声明；新增 `GET /system/watchdog` 与 `settings.watchdog` 运行期参数。
> 2.4 变更（2026-11-01 文档对账）：内置工具数 13 → 15（generate_image / load_tool 已落地，从「未实现」表移除）；上下文层表述对齐 L2 已删事实；WS 帧补齐 turn.end / handoff.update；bootstrap 行数与插件口径校正；§9 表格行错位归位。

---

## 1. 项目定位

CloudMind-Zome 是一个**单用户本地 Web 应用**（engine + Nuxt 前端），核心定位是"数字生命 / 人形栖息地"（多 Agent 协作是能力，不是产品定位）。

- **单用户**：无登录/注册流程，所有数据本地存储
- **本地优先**：运行时数据默认落在 `~/.cloudmind-zome`（sidecar 若运行会解析统一数据目录并在其启动 engine 时注入；旧默认目录数据由 sidecar 启动时一次性迁移）。均可用 `CLOUDMIND_DATA_DIR` 覆盖（详见 §6.3）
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
| Skill 系统 | 已工具化：L1 注技能目录（发现），正文经 `skill` 工具按名取回；活跃保护（压缩摘要记 usedSkills，组装自动重取）、hot reload、调用记录；SKILL.md 双格式：YAML frontmatter（生态对齐，优先）与行前缀（`Name:` 等，兼容回退） | `services/engine/src/skills/` + `tools/builtin/skill.ts` |
| MCP 接入 | stdio MCP server（mcp-servers.json），工具 `mcp__` 命名注入同管线；审批 fail-closed + toolOverrides 覆盖；调用失败自愈封顶一次（single-flight 重连）、断线保注册 | `services/engine/src/tools/mcp/` |
| 向量记忆 | 消息 embed 后经 sidecar HNSW 索引，检索注入上下文 | `services/engine/src/memory/indexer.ts` + `sidecar/client.ts` |
| 用户档案 / 心智侧写 | 昵称/简介/代表色，**纯前端 localStorage**，不经 engine | `apps/web/stores/user-profile.ts`、`stores/self-image.ts` |
| 日志 | pino 统一出口（stdout + 内存环形缓冲多流，`ZOME_LOG_LEVEL` 控级别）+ REST 查询 + 前端 LogPanel | `services/engine/src/plugins/log/` + `routes/logs.ts` |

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
│   ├── src/bootstrap.ts   # 薄组合根（P9 收官 + 第二阶段，约 178 行）：23 插件挂载 → assertServices → engine/ready → http.listen → sidecar 自启唤醒（可选默认关）→ 关停钩（含 sidecar 两段式终止）
│   ├── src/plugins/       # Cordis 内部插件，23 个（P0–P9 全部进场：log/config/llm/tools/skills/memory/mind/pipeline/compute/agents/conductor/blueprint/handoff/scheduler/plans/intermind/subagents/perception/invariants/sidecar/http/external/watchdog）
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

**前端（`apps/web/`）→ 引擎（`services/engine/`）**：通过 REST / WebSocket 直连（无代理，engine 绑定 `127.0.0.1:8848`）
**引擎（`services/engine/`）→ Rust sidecar（`crates/zome-sidecar/`）**：通过 gRPC（默认 `127.0.0.1:50051`）调用；sidecar **可选**，不可用时向量记忆静默降级，其余功能不受影响。启动路径两条：手动 `cargo run`（engine 纳用不重复拉起），或自启唤醒（`settings.sidecarAutoStart` 默认关——engine listen 后 fire-and-forget 拉起，五档二进制发现序，全灭 warn 降级不炸启动；engine 关停两段式终止子进程；其 supervisor 收编拓扑既有——sidecar 启动见 engine.pid 纳管不重复 spawn）

---

## 4. 核心机制

### 4.1 AgentWorker — 单一数字生命

每个 Agent 对应全局唯一的 `AgentWorker`（`services/engine/src/core/agent-worker.ts`）：

- **一个内部队列** — FIFO 串行处理所有 Jobs
- **一个状态** — `idle` / `busy` / `paused`，由 Worker 单点维护
- **`runTurn()` 调用** — 每轮通过 `services/engine/src/core/react/turn.ts` 执行 ReAct 步骤
- **配置变更联动** — worker 生命周期由 `WorkerRegistry`（`core/worker-registry.ts`，P3-6）单点权威：配置变更经 `retire()` 退役旧 worker（排队 job 显式 settle、在途 turn 排空后才替换，FIFO 串行不变量不破），下次 `getOrCreate` 按新配置懒重建

**Job 类型**：
- 正常对话 — 流式输出 text / thinking / tool_call
- 定时任务 — 由 Scheduler 触发，先持久化用户消息再入队
- Subagent 派发 — `runAgentCollect`，独立 `subagent_<uuid>` sessionId 收集完整输出
- 系统通知 — Subagent 终态经 `enqueueSystemNotice` 注入的 `[系统通知]` 感知回合（通用注入通道；产出写历史；开关 `subagentNotify` 缺省开；notified 幂等）——Intermind inbox 地基
- 瞬态回合 — 蓝图等非人形工作流置 `ephemeral` 标记（`core/agent-worker.ts` Job.ephemeral）：本轮不落 agent 热存储、不进话题 tracker/压缩/向量索引、不触发话题裁判（`core/agent-worker.ts` onStepAppended 与 turn 收尾分支、`blueprint/engine.ts`），会话历史与人格记忆零污染；LLM 调用记录（`llm_calls.jsonl`）由 provider 包装层负责，不受该标记影响

### 4.2 ReAct 循环

```
用户消息 → ContextPipeline.assemble 组装 → LLM 流式调用 → 解析响应
                                                        ↓
                                              ┌─────────┴─────────┐
                                              ↓                   ↓
                                        [普通回复]           [Tool Calls]
                                              ↓                   ↓
                                        保存并结束        执行工具 → 结果加入消息
                                                                    ↓
                                                            继续下一轮 LLM
```

- 单轮以**上下文水位**为主判据（70% 提醒、90% 撞顶兜底）；`reactMaxSteps` 退化为防空转保险丝（缺省 100，agent 可配，clamp 1-500）；撞顶后追加一次无工具总结调用强制产出最终回复，兜底也失败则回复兜底话术（保险丝耗尽/空内容收尾为「我查了很多资料但没能整理好答案，请再问我一次」，水位撞顶为「本轮上下文已接近窗口上限，未能整理好答案，请再问我一次」）——回合永远有 assistant 回复，绝不静默
- **首步预检（G1）**：循环开始前先算一次水位——≥90% 不进循环直接走水位兜底、70%-90% 先注入 system 提醒再进循环（与循环内检查共享"每回合至多一次"语义）；预检前先调 `provider.refresh()`，型号表 PUT 改 apiMode 后本轮预检即新口径（`core/react/turn.ts`）
- **水位口径（H3/F1）**：U = max(实测, 估算)——实测 = provider `step.end` 透传 usage（权威回报；`promptTokens`/`completionTokens` 分别过 `Number.isFinite`，任一 NaN 即弃用该路，防 NaN 静默改判水位）；估算 = 本地 token 计数（当前 messages 含刚追加的工具结果 + 工具定义，与 pipeline 预算同口径），缺哪路用哪路。估算默认剥 thinking：chat_completions 请求回传不含 think 块；Anthropic/Responses 真回传 thinking，由实测口径兜底计入（取大不低估）。首步预检无实测可用，调用方按 `provider.protocol` 显式传入是否剥 thinking（`core/react/turn.ts` contextUsedTokens）
- **降级协议口径（S2/F1）**：`ResilientLLMProvider.protocol` 跟随当前活跃 provider——降级到不同协议的备用后预检口径跟着换；每次 chat 调用开始与 finally 双复位回主 provider，新回合预检读到的仍是主协议（`provider/resilient.ts`）
- **不变量（R2）**：`protocol()` 是单值口径（绑定 Router.defaultModel 生效协议），runTurn 必须以 provider.defaultModel 发起；传入其他型号时 warn 一次留痕、不 crash（`core/react/turn.ts` + `provider/protocols/index.ts`）
- **撞顶 = 换班移交**：水位撞顶不静默死亡，产出交接书并走自动续跑（见 §4.3）
- **流式事件**（`LLMEvent`，`provider/types.ts`）：
  - `thinking.delta` — 推理内容（折叠显示）
  - `text.delta` — 正文内容
  - `tool.call` — 工具调用
  - `tool.result` — 工具执行结果
  - `step.end` — 单步结束（每个 ReAct step 都发，tool_use 时循环继续）
  - `turn.end` — 一轮结束（正常路径由 runTurn 在 ReAct 循环退出后发出，异常/中断由 AgentWorker 补发；前端只在此时复位"生成中"状态）

### 4.3 换班移交（交接书四件套 + 仲裁面）

**水位撞顶 = 换班移交（换班不死）**：撞顶兜底不静默死亡——runTurn 产出交接书消息载体，续跑循环自动换棒；连续撞顶由棒数保险丝封顶。

**交接书四件套**：

1. **三分法写作指引（件1）**：撞顶兜底后按【任务目的】【已完成】【未来方向】三节写交接书——任务目的用用户原话锚定（防目标漂移）、已完成每项一句话+指针 id 且把上一棒已完成滚动并入（防重复劳动）、未来方向给下一步具体动作/id（防重新规划）；体积约束写进指引（每项一句话、发现清单超长自行合并）（`core/react/handoff-book.ts` HANDOFF_WRITING_GUIDANCE）
2. **足迹机械附（件2）**：引擎扫本回合 assistant 消息的 `toolCalls` 生成打卡清单（`name(参数JSON)`，单条 80 字符 / 总长 500 字符截断，无工具调用省略）——事实层由引擎机械生成，模型只写意义层（三分法正文），不靠模型回忆打卡（`core/react/handoff-book.ts` formatFootprintItem / formatHandoffFootprint）
3. **瘦身写作间（件3）**：交接书正文改**独立小调用**（单步、无工具、no-op emit 不向用户流式转发），材料包四样 = 任务原消息（截 2000；优先 `repository.firstUserMessageBySession` 跨热存储+归档按 createdAt 时间序扫描，不受续跑最近 20 条窗口限制，查不到退回窗口内首条用户消息）+ 上一棒交接书（优先控制面 `handoff.bookText`，窗口扫描仅兜底；截 3000 且保尾切头标注，【未来方向】存活）+ 本棒足迹 + 本棒回顾（截 2000）；产出截 3000；失败/空文本/违规工具调用降级为兜底总结文本装入（`core/react/handoff-book.ts` writeHandoffBookContent）
4. **开工指引（件4）**：续跑 job 由 pipeline `handoffPinned` 置顶注入固定指引 + 交接书原文——「从【未来方向】直接继续执行，不要重复已完成步骤/重新汇报已知进展；需要历史细节用 recall 按指针取回，不要凭印象编造」，固定层注入、不参与降级（`core/agent-worker.ts` HANDOFF_RESUME_GUIDE / contextPipeline input.handoffPinned）

**消息载体与事件**：交接书是 `[交接书]` 前缀 system 消息（内容 = 三分法正文或降级兜底；元信息 = 已用/窗口与百分比、棒次 `shift/maxShifts`、足迹行），随 `onStepAppended` 落历史可回溯（`core/react/handoff-book.ts` makeHandoffBook）；撞顶后 AgentWorker 补发 `handoff.book` 事件（shift/maxShifts/used/window/bookMessageId/bookText；`chainId` 由 ws 层按链代际补标），ws 层续跑循环据此写控制面（`core/agent-worker.ts`、`provider/types.ts` HandoffBookEvent、`plugins/handoff/connection-bridge.ts`）。

**仲裁面（loop 每连接一份 vs record 全局单条目）**：

- 控制面 `handoff-state.json`（DocumentStore 原子写 + schemaVersion 戳；损坏隔离 `.corrupt-<ts>-<随机后缀>` 空态启动，不覆盖坏数据）：同一 agent+session 只有一条活跃 record（稳定 id `ho_<agent>_<session>`，换棒覆盖不堆积）；状态机 pending→scheduled→running→completed/fused/aborted/lost，终态不可再转移，`record()` 重建 pending 是"新链"语义（`handoff/types.ts`、`handoff/state.ts`、`handoff/manager.ts`）
- **不对称起源**：续跑 loop 是每 WS 连接一个（各自持定时器与 AbortController），manager 是全局单例；`HandoffLoopRegistry` 是两者之间的唯一桥——cancel 统一走 registry 的 **agent+session 维度仲裁入口**（用户消息 / REST DELETE / 断连共用），一次完成"全局 record 取消 + 该维度下所有连接的 loop 打断（清定时器 + abort 在途 job）"，不存在只扫本连接的路径（`handoff/registry.ts`、`api/ws/handler.ts`）
- **断连专用 cancelConnection（V3 半开重连）**：注销本连接 loop；维度内仍有其他活跃链持有者时只取消本连接资源、不触碰全局 record（旧连接迟到 close 不杀新连接活跃链）；无其他连接/本连接是唯一持有者才落全局 aborted（`handoff/registry.ts` cancelConnection）
- **chainId 随 record 持久化**：首棒入控制面时由 `beginNewChain` 签发代际，续跑棒继承并落盘（重启后闩锁/对账仍可追溯旧链）；`beginNewChain` **只在打断了在途活跃链时轮换**——无活跃链沿用当前代际（连发两条消息、第一条撞顶产 book 时不误杀）；abort/断连清空本地代际（`handoff/types.ts` chainId、`handoff/resume-loop.ts` beginNewChain/cancel）
- **闩锁锚点 = record.chainId（P2-1）**：`handleBook` 入口对活跃 record 比对持久化 chainId，只有同链 book 才能覆盖/续跑——双 tab 竞态下 B 的 book 不顶替 A 的 record；aborted/lost 后旧链迟到 book 仅在代际匹配当前链时放行；`startResume` 入队前再与最新 record.chainId 复核，不一致不调度（`handoff/resume-loop.ts` handleBook/startResume）
- **onJobDone 代际复核 + 防御**：job 快照与控制面条目双重代际比对，控制面不存在/状态非 running/本 job 已产 book（booked，链由下一环接管）时跳过收尾；状态转移异常 try/catch 记档不浮空；`resume_history_failed` 等失败收尾同样走 registry 仲裁面（`handoff/resume-loop.ts` onJobDone、`api/ws/handler.ts`）
- **启动对账**：活跃条目（pending/scheduled/running）一律标 lost + `abortReason=engine_restart`，重启后不再自动续跑（同 subagent lost 语义，现场已毁交人工决策）（`handoff/state.ts` markActiveAsLost）
- **保险丝**：`shift >= maxShifts` → fused 停止自动续跑；缺省 5 棒，clamp 1-10，agent 可配 `handoffMaxShifts`（`handoff/types.ts`、`handoff/resume-loop.ts` handleBook）
- **群聊暂不自动续跑**（交接书照常落历史）：续跑循环只在私聊连接上建立（`api/ws/handler.ts`）

（来源：services/engine/src/core/react/turn.ts（主循环/水位判定）；core/react/handoff-book.ts（交接书四件套）；core/react/summary.ts（兜底总结）；core/react/watermark.ts（水位口径）；core/agent-worker.ts；handoff/（types/state/manager/registry/resume-loop）；plugins/handoff/connection-bridge.ts；api/ws/handler.ts；provider/types.ts）

### 4.4 ContextPipeline — L1/L3/L4/L5/L6 分层组装（Phase 1–7 全部完成）

`ContextPipeline`（`services/engine/src/context/pipeline.ts`）在每轮 LLM 调用前组装上下文（`core/react/turn.ts` 接入），预算按型号表 `contextWindow` → Agent `maxContextTokens` → 缺省 `80000` 三档解析，`reserveRatio=0.1`（`core/pipeline-factory.ts`、`compute/context-window.ts`）。

| 层级 | 内容 | 降级策略 |
|------|------|----------|
| L1 | 人格系统提示（SOUL.md + 人设 persona + 安全准则 + 技能纪律与技能目录——目录仅名字+一句话，正文经 skill 工具按需取回；另有「# 按需工具」目录段——`mcp__`/`ext__` 动态工具未取回时仅占一行 `- 限定名 — blurb`（TOOL_CATALOG_DISCIPLINE 纪律；blurb 为 LLM 策展：首现一次批量概括落盘 tool-blurbs.json 永久复用、降级回退机械截断不落盘、描述做注入防御处理），无动态工具不渲染（恒等）；`src/mind/mind-files.ts`、`core/agent-worker.ts`） | 不降级 |
| L3 | Hot Context（当前会话近期消息） | keep-15 → keep-10 → keep-5 截断 |
| L4 | 语义检索结果（`SemanticMemory[]`，score 降序；经 recall 自然化为伪装 user 历史消息，见下） | keep-10 → 5 → 3 → 丢弃（保留高相关） |
| L5 | 话题摘要（最近压缩档，时间倒序；同经 recall 自然化） | drop-oldest 逐条丢弃最旧 |
| L6-core | 核心工具描述（内置 15 工具含 dispatch 系，2026-08-26 分流封口） | 不降级 |
| L6-ext | 扩展工具描述（`mcp__`/`ext__` 前缀动态工具——MCP/外部插件，经 `context/tool-classify.ts` 名字前缀分流；读不到合法名字 fail-safe 归 core。2026-08-26 按需工具目录：未取回的动态工具不进本层（只占 L1 目录一行），经 `load_tool` 取回即注入——session 粘性 loaded set（LRU 16 取回序、MRU 在前）、turn 每步 refreshTools 步前重读并与 assemble 存活集对账（被裁件不因 refresh 复活，显式重复取回合法复活）） | halve（MRU 保前部=保最近取回）→ 丢弃 |

MIND.md 经验检索（`src/mind/mind-files.ts`，Phase 6 框架）不占独立层级：每轮按当前用户输入做规则版检索（关键词/bigram 匹配 `##` 分块，上限 3 块），命中时伪装成一条 assistant 历史消息注入 L3 之后；不参与降级与多轮去重。SOUL.md/MIND.md 位于 `agents/{agentId}/`，新建 Agent 时生成默认文件。

L1 人格层合成（`mind-files.composePersonaLayer`）：`AgentConfig.persona`（编辑器「人设」页那份）与 SOUL.md 合成同一段人格文本——SOUL.md 仍是默认模板（从未自定义）时 persona **取代**模板（避免「新诞生的数字心智」与用户自定人设互相打架）；SOUL.md 已被自定义时 persona 作为「# 人设补充」段追加在 SOUL 之后；persona 为空/纯空白则 L1 与只注入 SOUL 的旧行为逐字节一致（缓存前缀不破）。persona 是配置字段，改动经 agents 插件 retire 旧 worker 生效，不进 MIND.md 的经验沉淀链路。

MIND.md 经验自动沉淀（Phase 7）：话题压缩落档时，同一次压缩 LLM 调用额外输出 0-N 条经验（颗粒度为经验/教训/偏好，非事实流水账），`appendMindExperiences` 以 append-only 方式写入 MIND.md（每块带 frontmatter：source/created/confidence，≤ 0.5 不落盘；双重门槛去重——标题整体 token Jaccard ≥ 0.6 且主体段有共享 token，才并入已有块追加一行补充，绝不原地改写或删除）；frontmatter 仅审计用，不进检索打分与注入消息。

**Phase 4（2026-08-19 完成）**：

- **memory flush（设计决策 6 落地）**：压缩调用新增「长期记忆」产出区——值得跨话题记住的事实/决策/情感表达（一句话一条 + 置信度，≤0.5 不落盘、上限 5 条/话题，防注入声明覆盖），归档成功后落 `memories.jsonl`（其首个生产写入方）+ embed 入向量索引（doc_id `mem:<recordId>`，L4 可召回）；写入前文本精确去重（防队列重试/重复压缩重复落盘）。MIND=经验（我学到什么）与 memories=事实（发生了什么）分工
- **importance 真实赋值 + 差异化保留**：importance 由压缩调用评（high/normal/low，落压缩档 frontmatter）；L5 在最近 hotMemoryCount 个之外追加最近一个 high 档常驻注入（不被新话题挤出；追加档置末尾，drop-oldest 口径不破）；L4 的 mem: flush 条目继承话题 importance，high 恒不衰减（兑现决策 5 的未实现承诺）
- **双程压缩（Agent 级 `twoPassCompression`，缺省关）**：草稿→修订两程（同模型各带超时），第二程失败/空输出回退草稿（永不更差），缺省关的 agent 行为逐字节不变
- **用户可审计接口**：`GET /agents/:id/topics`（列表）/ `GET .../topics/:topicId`（全文）/ `POST .../restore`（恢复即删档：原文写回热存储 + 删档 + reindex；归档缺行计数 missing；重复 404 幂等）——归并读同 id 去重（热存储副本为幸存权威）
- 存量压缩档 importance=normal 无需迁移；对账补压缩路径不接 flush/twoPass（维持现状，永不更差）

**降级顺序：L5 → L4 → L6-ext → L3**（`context/layers.ts` `DOWNGRADE_ORDER`）。

- Token 计数：`@dqbd/tiktoken` cl100k_base，每条消息 +4 overhead，与 provider 实际发送内容对齐（id/createdAt 不计入）
- 工具结果截断：单条上限 = 预算 × 20%（兜底 16000 tokens），保留头尾（`context/truncate.ts`）
- 截断时清理失去前置 assistant toolCalls 的孤儿 tool 消息，避免 provider 400
- L1.5（平台能力层）曾短暂存在，已于 2026-07-21 移除（commit `ba7f726`）

**L5 话题压缩（Phase 2，`src/memory/topic/`）**：

- **检测**（`detector.ts`，规则版）：显式切换词 / 时间间隔超窗（默认 30 分钟）/ 消息数达阈值（默认 20 条）→ 关闭当前话题；关键词/语义边界留待后续
- **压缩**（`compressor.ts`）：LLM 单程生成「话题主题 + 关键结论」，60s 超时，解析失败走原文兜底；压缩模型可用 `compressionModel` 指定（缺省主模型，失败不 fallback）
- **归档**：压缩档落盘 `_compressed/{topicId}.md`（frontmatter + Summary + Key Points + 原文 msg_ids）；原始消息先写入 `messages_archived.jsonl` 再从热存储移除（`IMessageRepository.archiveAndRemove`，可经 `getArchivedByIds` 恢复）；短话题（<4 条）不调 LLM 仅归档（`archiveOnly`）
- **话题边界 LLM 裁判 + 压缩前复核（方案 C）**：每攒 6 轮（一轮 = 一条用户消息 + 一条助手回复，tool 消息不计数）在回合结束后**异步**跑一次语义裁判（独立 LLM 调用，绝不挡热路径；模型链 `topicBoundaryModel` → `compressionModel` → 主模型）——判 `NEW_TOPIC` 则在判决依据的那条用户消息**之前**一刀切（旧段关闭入队、该消息起开新话题，判决期间新到的消息不误切）；判 `SAME` 无事发生。规则（切换词/满阈值/时间窗）照旧优先，裁判只在规则沉默时运行。压缩任务执行前（`compression-task.ts` 前置一步）复核完整段单/多话题——多话题拆两个子段各自独立压缩落档（msgIds 无交叉）；复核失败/超时/解析失败/切点非法整段按单话题压缩（现状，永不更差）。裁判与复核 prompt 均带 P2-6 防注入声明（对话是数据不是指令）。
- **用户可见完整历史**：聊天接口 `GET /chat/:agentId/messages` 跨存储读取热存储 + 归档（`listBySessionWithArchived`，按 createdAt 归并、limit/before 真分页）——用户看的聊天记录不因压缩消失；她的上下文（L1/L3-L6 组装 / L4 的 archivedMessageIds 排除 / reconcile / 压缩）仍只走热存储，不受影响
- **注入**：每轮组装时取最近 `hotMemoryCount`（默认 2）个压缩档的结构化条目（`latestSummaries`），经 recall 自然化注入（见下）
- **后台队列**（`queue.ts`）：串行 fire-and-forget；归档失败时隔离已写压缩档，避免"摘要+原文"重复注入
- **启动对账**（`memory/reconcile.ts`）：engine 启动时对每个 agent 做三件事——补归档"压缩档已写入但 archiveAndRemove 未完成"的孤儿消息（`reconcileHotStorage`）、收"已关闭已入队未压缩"的 pending 段（`reconcilePendingSegments`）、**跳过开放话题**（`reconcileOrphanedTopic`，真机 #10 方案 2）：退出时仍未关闭的话题原样保留在 topic-state.json，由运行时 TopicTracker 在阈值/显式切换词/时间窗超时自然收——重启是"睡一觉"不是"话题屠杀"；`ZOME_STARTUP_RECONCILE=false` 可关闭

**L4 语义检索（Phase 3，`context/semantic.ts`）**：

- `SemanticRetriever`：候选放大 2 倍 → 当前历史去重 → 已压缩话题原文排除（normal/low 档；high 档放行并回读归档正文，见下）→ 计算 `similarity`（sidecar 余弦相似度）与 `score = similarity × 分段时间衰减`（<7d 1.0 / <30d 0.8 / <90d 0.5 / 保底 0.3）→ **`semanticMinScore` 过滤 `similarity`**（不看衰减，旧记忆不因年龄被挡）→ 按 `score` 降序取 `semanticTopK`（默认 10）；检索侧单条文本按 2000 字符截断（`MAX_INJECT_CHARS`，与索引侧一致）
- **准入与排序分工**（2026-11-04）：`similarity` 决定「要不要」与置信度分档，`score` 只决定「排多前」。两者曾混用同一个数——`decay ≤ 0.5` 时（≥30 天）无论多相关都必然被挡，且「旧」被渲染成「模糊」。旧 ≠ 不确定：久远由时间戳表达，不靠压低可信度
- **high 话题跨档召回**（决策 6 兑现）：`importance=high` 的话题归档时保留向量（`compression-task.ts#deleteArchivedVectorsUnlessHigh`），`store.ts#archivedIdsByKeep` 返回 `{all, highKept}`，L4 对 `highKept` 放行并从 `messages_archived.jsonl` 流式回读正文（只补缺口，不全量扫）。代价：high 话题向量永久驻留，见 §9.1
- sidecar 原始返回为**距离**（`1-cosine`），`MemoryIndexer.search` 出口统一换算为相似度
- 压缩档 msg_ids 汇总（`archivedMessageIds`）按档缓存，(mtimeMs, size) 指纹失效，L4 检索与启动对账复用，不再每轮全量读 `_compressed/*.md`

**L4/L5 注入（Phase 5 记忆自然化，`context/recall.ts` + `assembler.ts`）**：

- 不以 system 元信息注入，而是改写为第三人称、带原始时间戳的**伪装 user 历史消息**，与 L3 真实历史按 createdAt 归并穿插（`assembler.ts`）；L1 保持固定前缀（缓存友好；原 L2 @提及层已于 2026-08-18 随 M7 删除）
- 置信度三档（`classifySimilarity`，判 `similarity` 不判 `score`）：> 0.7 正常注入；(0.5, 0.7] 模糊化（"好像提到过…这段记忆有些模糊"）；≤ 0.5 丢弃——pipeline 层的 `CONFIDENCE_DROP` 过滤是 `semanticMinScore` 之外的额外门槛。"模糊"只表示「不确定是不是这件事」，与时间久远无关
- 单条注入上限 **500 字符**（`MAX_MEMORY_CHARS`，超出摘要化：保留首尾、标注中段省略字数）；2000 字符上限只在检索/索引侧，不是注入上限
- 跨场景命中自然化标注"在另一个对话里"（旧的 `[来自: sessionId]` 标注已移除）
- 时间真实：正文渲染 `[YYYY-MM-DD HH:mm · N天前]`，伪装消息 createdAt 保留原始时间戳
- 多轮去重：同会话（sourceId）已注入条目 id 记录跳过（64 会话 FIFO）；检索失败不伪装，尾随 system 消息明确告知（`retrievalFailedMessage`）
- 规程自动恢复（skillRestore 通道，阶段 5 二期）：最近一条 L5 摘要 frontmatter 记 `usedSkills` 时，组装经 skillService 重取这些技能正文，以尾部独立 system 消息注入（不碰 L1 固定前缀；声明「规程数据、安全准则优先」；单技能截 4000 / 总量截 8000；取失败静默跳过；保护期 = 该摘要为最新 L5 的窗口）

**Agent 级配置**（`packages/shared` `AgentConfig`，`plugins/agents` 装配时逐项透传）：`maxContextTokens`、`reactMaxSteps`（ReAct 防空转保险丝，缺省 100，clamp 1-500）、`handoffMaxShifts`（棒数保险丝，缺省 5，clamp 1-10）、`compressionModel`、`topicBoundaryModel`（话题边界裁判/复核模型）、`twoPassCompression`（双程压缩，缺省关）、`topicDetectionWindowMinutes`、`topicMessageThreshold`、`semanticSearchEnabled`（同时门控检索与索引）、`semanticTopK`、`semanticMinScore`、`subagentNotify`（终态通知注入，缺省开）、`trustAllTools`（全部信任开关，缺省关）。非法取值在引擎侧 clamp 并 warn。

### 4.5 记忆系统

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

**数据目录（消息双轨）**：热存储 `messages.jsonl` 之外，话题压缩把原文归档进 `messages_archived.jsonl`；用户可见的聊天接口（`GET /chat/:agentId/messages`）跨存储读取两者（`listBySessionWithArchived`，按 createdAt 归并、limit/before 真分页）——用户看的完整历史不因压缩消失；她的上下文（L1/L3-L6 组装 / L4 的 archivedMessageIds 排除 / reconcile / 压缩）仍只走热存储，不受影响。

**回忆工具（recall，有损在场 + 无损可及）**：L5 摘要在场维持连续，归档原文经 `recall` 工具主动取回（topics 浏览记忆目录 → read 按 topicId/关键词分页读原文）——「阁楼永远在，上去要费劲（分页），她想上才上（主动调用）」；归档原文仍不被 L4 语义检索自动注入。

**跨会话语义检索**：已实现为 ContextPipeline 的 L4 层（`context/semantic.ts` 的 `SemanticRetriever`，见 §4.4）——embedder + sidecar HNSW 由 `MemoryIndexer` 承载，检索结果经 pipeline 注入、参与预算与降级；sidecar 不可用时静默降级为空。

### 4.6 工具系统

内置工具位于 `services/engine/src/tools/builtin/`，按 `agentConfig.tools` 名单启用：

| 工具 | 文件 | 审批 | 功能 |
|---|---|---|---|
| `read_file` | `builtin/read.ts` | 否 | 读取工作区文件 |
| `write_file` | `builtin/write.ts` | 是（不可免问） | 写入工作区 `files/` 子目录 |
| `edit_file` | `builtin/edit_file.ts` | 是（不可免问） | oldString/newString 唯一匹配替换 |
| `list_files` | `builtin/list_files.ts` | 否 | 列目录（`recursive` 参数未实现） |
| `bash` | `builtin/bash.ts` | 是 | 白名单命令，禁 shell 元字符与脚本执行 |
| `run_command` | `builtin/run_command.ts` | 是（不可免问） | **无沙箱**任意 shell，timeout 上限 600s |
| `dispatch_subagent` | `builtin/dispatch_subagent.ts` | 是（不可免问） | 借用其他 Agent（delegate）或派一次性傀儡分身（puppet）执行子任务（前台/后台；后台任务持久化、lost 语义、输出双轨、可 resume）；kind=puppet 可选 `puppetModel` 型号——persona 片段注入傀儡基础设定、推荐工具白名单按交集窄化（型号不存在/交集为空返回明确错误） |
| `dispatch_subagent_batch` | `builtin/dispatch_subagent_batch.ts` | 是（不可免问） | swarm 批量派发：模板 × ≤16 items 全傀儡（无审批桥接，写类 fail-closed）；burst 坡道 + 429 限流自适应续跑；结果 XML 原位聚合 |
| `skill` | `builtin/skill.ts` | 否（只读） | 按名取技能规程正文（SKILL.md 原样）；不存在返回可用列表（fail-closed）；调用记录落 skill-history.jsonl |
| `web_search` | `builtin/web-search.ts` | 是（可本会话免问） | Tavily 联网搜索（`tavilyApiKey` 来自系统设置），返回 title/url/content 紧凑列表（content 截断 ~500 字符、总输出 ≤ ~4000 字符）；未配置 key 时返回明确错误；10s 超时 |
| `generate_image` | `builtin/generate_image.ts` | 是（可本会话免问） | 调用生图 Provider 生成图片并落盘 `files/images/`（url 结果 15s 下载 / 20MB 上限 / png/jpeg/webp/gif 白名单；data/base64 直接解码写盘；下载失败回退 `persisted:false` + `sourceUrl`；未配置生图 provider 返回配置指引） |
| `send_private_message` | `builtin/send_private_message.ts` | 否（审计留痕） | Intermind 人形间私信：写信进双方 intermind 会话并触发接收方感知回合（搭车回合回信不唤醒）；免审批但需白名单授权；傀儡上下文硬拒（傀儡无社交权） |
| `read_private_messages` | `builtin/read_private_messages.ts` | 否（只读） | Intermind 读全文：从本 agent 的 `intermind:<from>` 会话读完整来往信件（含方向/时间/全文）；免审批但需白名单授权；傀儡上下文硬拒；对端无会话返回空列表 |
| `recall` | `builtin/recall.ts` | 否（只读） | 回忆工具（上阁楼）：topics 浏览压缩档目录（label/起止时间/msgCount，时间倒序分页）+ read 按 topicId/关键词取归档原文（带时间戳，分页 + 翻页指引）；单条/总输出截断护栏；免审批、需白名单授权；傀儡硬禁（傀儡无记忆）；L4 排除语义不受影响 |
| `load_tool` | `builtin/load_tool.ts` | 否（只读元数据） | 按需工具目录取回入口：把 `mcp__`/`ext__` 动态工具的完整说明与参数 schema 注入本会话后续步骤（loaded set LRU 16）；未知名/内置名 fail-closed，任一非法整体不写 loaded set |

**工具执行上限声明（`Tool.timeoutMs`，P3）**：可选字段，工具自报单次执行的最长阻塞时长，只影响看护判定、不产生实际中断（真正的超时由工具自己实现）。看门狗在工具执行期间按 `max(停滞阈值, timeoutMs + 60s 宽限)` 放宽——不声明的话，`run_command` 跑满 600s（它自己的合法上限）会被当成卡死杀掉。已声明：`bash` 30s、`run_command` 600s、`web_search` 10s、`dispatch_subagent` / `_batch` 前台上限 300s、MCP 包装按 server 的 `callTimeoutMs`（或协议缺省）。`generate_image` 已声明 120s（`IMAGE_GENERATE_TIMEOUT_MS`，provider 层 timeout 与 maxRetries=0 共用；2026-11-05 审计 P1-6）。

**工具审批**：标记 `requiresApproval` 的工具（write_file / edit_file / bash / run_command / dispatch_subagent / dispatch_subagent_batch / web_search / generate_image）执行前需人工审批——交互式 WS 会话中前端弹出 inline 确认（`tool.approval_request` → `tool.approval`，60s 超时视为拒绝，可选"本会话不再询问"）；其中 `run_command` / `write_file` / `edit_file` / `dispatch_subagent` / `dispatch_subagent_batch` 不参与免问（`NO_REMEMBER_TOOLS`，`packages/shared/src/constants.ts`）——裸 shell、写操作与跨 agent 派发"remember 一次 = 放行一切"，一律每次批；`web_search` 不在不可免问名单，可「本会话免问」；无审批通道的调用方（定时任务、蓝图、subagent）一律拒绝。`send_private_message` 是社交动作：免审批、需白名单显式授权、每次写信写 warn 级审计（谁给谁写了什么，内容摘要截 200）。

**全部信任开关（`AgentConfig.trustAllTools`）**：agent 级开关，缺省 `false`（安全默认）。开启后该 agent 的需审批工具在**有审批通道**时自动批准（含不可免问五工具——用户明确信任即放行，这正是开关的意义），不再询问前端；每次自动放行写审计事件 `trusted-auto-approve`（工具名 + 参数摘要，沿用既有脱敏）——用户主权最终体现，审计留痕。无审批通道的路径（定时任务、蓝图、无桥接 subagent/后台傀儡）不受开关影响，仍 fail-closed 拒绝，防止静默越权。

**Puppet 型号库**（`subagent/puppet-models.ts`）：型号 = 命名预设包（`{ name, description, personaSnippet, suggestedTools? }`）。内置四型号（规划师/码农/调研员/审查员，代码常量）；自定义走 `DATA_DIR/puppet-models/*.json`（每型号一文件，zod 字段校验，坏文件跳过 warn，缺失目录按空），同名自定义覆盖内置并 warn（用户主权）。`dispatch_subagent` 的 `kind=puppet` 可选 `puppetModel`：persona 片段拼入傀儡基础设定（不改变傀儡制语义——仍无 SOUL/无 MIND）；`suggestedTools` 有值时傀儡最终工具 = 调用方 agent 白名单 ∩ 型号推荐（只窄化绝不扩权，交集为空拒绝派遣并明确报错）；型号不存在返回明确错误并列出可用型号。只读端点 `GET /puppet-models`（每项带 `source: builtin/custom`），第一版无 CRUD 写端点。

**写入限制**：`write_file` 通过路径解析限制只能写入工作区 `files/` 子目录；`write_file`/`edit_file` 共同保护 `agent.json`、`messages.jsonl`、`scheduler.jsonl`、`memories.jsonl`、`actions.jsonl`、`config.json`、`.master-key` 等关键文件。

**MCP 工具**（`tools/mcp/`）：`DATA_DIR/mcp-servers.json` 配置 stdio server，engine 启动连接（单 server 失败降级不阻塞整体）；每个 MCP tool 包装为 `mcp__<server>__<tool>` 命名工具（白名单字符 + 下划线折叠，64 字符封顶 FNV-1a 哈希后缀；同名冲突跳过记 warn），与内置工具同管线注入。审批 fail-closed：仅 `readOnlyHint===true` 免审批；`toolOverrides` 按限定名覆盖（显式免审批 / 强制审批 / `allowRemember` 放行——`mcp__` 前缀默认禁「本会话免问」）。调用失败自愈封顶一次（ping 探活分流 + single-flight 重连后重试，at-least-once 取舍）；server 断线工具保注册（调用时重连）。Windows 经 shim 启动并清理进程树。

---

## 5. 通信架构

### 5.1 WebSocket 协议

两条路径（均无 `/api/v1` 前缀）：

- `GET /ws/:agentId?sessionId=xxx` — 私聊（`handler.ts`，sessionId 缺省 `"default"`）
- `GET /ws/sessions/:sessionId` — 群聊/会话（`session-handler.ts`）

**Client → Server**：
- `{ "text": "..." }` — 聊天消息（**无 type 字段**，最长 10000 字符）
- `turn.cancel` — 停止生成：中断本连接全部在途回合（群聊含本次投递的多个 Agent；排队 job 一并取消）。作用域按连接而非 agent，同 agent 多标签页互不波及
- `tool.approval` — 审批回执（`approvalId` / `approved` / `remember`；remember 对 `NO_REMEMBER_TOOLS` 五工具无效，见 §4.6）
- 未知 type 帧静默忽略

**Server → Client**：
- `text.delta` / `thinking.delta` — 流式正文 / 推理
- `tool.call` / `tool.result` — 工具调用与执行结果
- `step.end` — ReAct 单步结束（每个 step 都发，tool_use 时循环继续）
- `turn.end` — 一轮生成结束（正常由 ReAct 循环退出后 runTurn 发出，异常/中断由 AgentWorker 补发；前端只在此复位「生成中」状态）。**中断结束时**附 `aborted: { reason }`，`TurnAbortReason` 五值现均可产出：`user` 用户停止/外部取消 / `watchdog` 心跳判停滞 / `stalled` 语义审查判打转 / `timeout` 计划步骤硬超时（`api/routes/plans.ts` 显式 `abort("timeout")`）/ `shutdown` 优雅关停（`bootstrap.ts` 关停时中断在途 turn）——后两者 2026-11-05 补上产出路径（审计 P1-7）。注：LLM 流空闲超时走异常路径（`StreamIdleTimeoutError`，不 abort 回合 signal），终帧不带 `aborted`——那是故障不是中断。正常结束不带该字段
- `handoff.update` — 换班移交状态变化（status / shift / maxShifts / bookMessageId? / reason?；仅私聊连接推送）
- `tool.approval_request` — 审批请求（60s 未回视为拒绝）
- `error` — 错误

握手校验 Origin（`api/ws/validation.ts`，防 CSWSH；无 Origin 的非浏览器客户端放行，`NODE_ENV=e2e` 全放行）。

### 5.2 群聊路由

```
用户消息
    │
    ▼
┌─────────────────────┐
│ Conductor           │
│ - @mention 精确路由  │（按成员 id 或 name 匹配）
│ - @all / @所有人     │ → 广播
│ - 无 @              │ → 广播给会话全部 Agent
└──────────┬──────────┘
           │
           ▼
    并行派发各 Agent Worker（各自串行回复）
```

> 旧架构的"语义意图路由 / 随机兜底"未迁入新架构，不存在。

### 5.3 心智互聊 (Intermind)

已实现一期（人形间私信）：`send_private_message` 工具写信——邮箱对称双写（接收方 `intermind:<fromAgentId>` 来信线程 + 发送方 `intermind:<toAgentId>` 来往线程留底），信到后经 `enqueueSystemNotice` 触发接收方一轮感知回合（通知文本「【来自 {name} 的私信】{摘要}」，注入接收方主会话 sourceId `default`，与前端私聊同会话）；感知回合带 `intermindRide` 标记，回信只入队不再次唤醒（搭车）。通知摘要截断（200 字）时追加读全文指引，接收方可用 `read_private_messages`（`from: {senderId}`）从自己信箱取完整来往信件（免审批、需白名单授权、傀儡硬禁）。防连环唤醒三防线：搭车标记 + 感知回合无审批通道（写类/派发 fail-closed，无法在感知回合内再派分身）+ 傀儡上下文硬拒。REST 只读：`GET /agents/:id/intermind`、`GET /agents/:id/intermind/:peerId/messages`。容量治理（2026-08-17，H8）：intermind 会话不参与话题压缩，热存储按条数封顶（`INTERMIND_HOT_LIMIT=200`），写信后溢出部分经 `archiveAndRemove` 先归档后删热存储（`messages_archived.jsonl`，可恢复），归档失败仅 warn 不炸写信；读取走 `listBySessionWithArchived` 跨存储归并（before 游标校验同跨热存储+归档），归档后历史完整可读。设计文档：`docs/design/06-intermind.md`。免打扰开关与前端 UI 尚未实现。

---

## 6. 配置系统

### 6.1 引擎配置（`config.json`）

运行时从 `CLOUDMIND_DATA_DIR/config.json` 加载，由 `ConfigRepository`（`services/engine/src/config/repository.ts`）管理：

```json
{
  "providers": [],
  "settings": {
    "memory": {
      "compactThreshold": 0.8,
      "keepRecent": 3,
      "hotMemoryLimit": 10,
      "warmMemoryLimit": 20
    },
    "tavilyApiKey": "tvly-...",
    "sidecarAutoStart": false,
    "watchdog": {
      "enabled": true,
      "stallThresholdMs": 600000,
      "scanIntervalMs": 30000,
      "semanticReview": {
        "enabled": false,
        "afterMs": 300000,
        "cooldownMs": 120000
      }
    }
  }
}
```

> 以上为**全字段骨架**（值列缺省）。`settings` 全部字段可选，缺席按缺省处理，老 `config.json` 无需迁移：
> `memory` 四个参数是早期「阈值压缩」记忆管线的遗留字段——当前版本由话题压缩（Phase 2）接管，**引擎侧已无消费方**（读写接口保留以免破坏老配置，设置页已改为只读废弃说明；话题边界与压缩节奏改在 Agent 级配置 `topicMessageThreshold` / `topicDetectionWindowMinutes` / `compressionModel`）；`sidecarAutoStart` 缺省 `false`（与不启用恒等）；`watchdog.enabled` 缺省 **true**（故障恢复不该要用户先发现），`semanticReview.enabled` 缺省 **false**（会产生额外模型调用，不能升级后自动烧钱），`afterMs` 缺省取 `stallThresholdMs` 一半。
> 看门狗参数怎么调、按症状怎么查见 [`看门狗调参.md`](../status/看门狗调参.md)；`sidecarAutoStart` 的运行路径见 §3.2。

> 凭据（Provider API Key、`tavilyApiKey`）以 `enc:` 前缀经 `services/engine/src/config/crypto.ts` AES-256-GCM 加密后落盘；API 返回时脱敏为 `"***"`。

### 6.2 Provider 配置

Provider 配置统一存放在 `config.json` 的 `providers` 数组中，由算力平台界面（`apps/web/pages/compute/index.vue` 列表页与 `apps/web/pages/compute/[id].vue` 管理页）通过 REST API（`services/engine/src/api/routes/compute.ts`）读写。

- **前端入口**：`apps/web/pages/compute/index.vue`（Provider 列表）与 `apps/web/pages/compute/[id].vue`（型号管理）
- **后端路由**：`services/engine/src/api/routes/compute.ts`
- **配置仓库**：`services/engine/src/config/repository.ts`
- **协议工厂**：`services/engine/src/provider/protocols/index.ts`（`createProtocolProvider(apiMode)`）
- **凭据加密**：`services/engine/src/config/crypto.ts`（AES-256-GCM，主密钥来自 `CLOUDMIND_MASTER_KEY` 或自动生成的 `.master-key`）
- **SSRF 校验**：Provider `baseUrl` 禁止内网地址与文件协议（含 `::ffff:` hex 归一化与主机名 DNS 解析逐记录内网判定；已知残余：解析失败放行 + DNS 重绑定 TOCTOU，见 §9）
- **启动加载**：`plugins/config` 上架 `ConfigRepository`（`services/engine/src/config/repository.ts`，负责读取/迁移/解密 `config.json`）；Provider 实例由 `plugins/llm` 工厂按 Agent 配置懒建（`findProviderConfig` / `createProvider`）

#### 协议族（2026-08-08）

Provider 协议族按 opencode `packages/llm/src/protocols/` 的形状迁移（耦合评估见
`docs/legacy/reviews/2026-08-08-opencode-provider-protocols-耦合评估.md`），三个适配器
统一实现 `LLMProvider.chat()`（异步迭代器产出 `LLMEvent`），上层
worker / 压缩 / 裁判零改动；resilient 重试包装对三个适配器一视同仁。

```text
                       ┌──────────────────────────────────────────┐
                       │        createProtocolProvider(apiMode)   │
                       └───────────────┬──────────┬───────────────┘
                                       │          │
              responses（主路新推荐）    │          │ anthropic（主路）
              POST {baseURL}/responses │          │ POST {baseURL}/anthropic/v1/messages
              input items / output_text│          │ system 独立字段 / content blocks /
              .delta / function_call…  │          │ tool_use/tool_result / SSE 事件
                                       ▼          ▼
                       openai-responses.ts    anthropic-messages.ts

              chat_completions（兼容层，缺省）
              POST {baseURL}/chat/completions（OpenAI SDK）
                       openai-compatible-chat.ts（原 llm.ts 归位改名）
```

定位：**responses 与 anthropic 为主路**（DeepSeek 官方支持、可绕开 chat 路径
吐 DSML 纯文本工具调用的问题）；**chat 为兼容层**（行为零变化，旧配置零破坏）。
`ProviderConfig.apiMode` 取值 `"responses" | "anthropic" | "chat_completions"`，
缺省 `chat_completions`；POST/PUT Provider 时校验三值，非法值 400。
responses 适配器的 reasoning 输入 item 按 DeepSeek 文档用 plain-text `content`；
anthropic 适配器按 DeepSeek 文档忽略 cache_control/is_error，端点归一支持
`{baseURL}/anthropic/v1/messages` 与 `{baseURL}/anthropic` 两种 baseUrl 写法。

#### 型号级 apiMode 覆盖（2026-08-10 B 方案）

- `ModelInfo.apiMode`（三族值，可选）：型号级协议覆盖，**缺省 = 沿用 `ProviderConfig.apiMode`**；仅当型号表存在至少一个 apiMode 覆盖时 `plugins/llm` 的 createProvider 才走 `ModelApiModeRouter`，无覆盖保持既有 per-provider 单实例路径、行为完全不变（`provider/protocols/index.ts` hasModelApiModeOverride、`plugins/llm/index.ts` createProvider）
- **路由与预检口径**：Router 按 `(providerId, effectiveApiMode)` 建/缓存协议适配器（同一生效模式共享单实例）；chat 按当前型号生效 apiMode 选路（型号无覆盖 → provider 级 → chat_completions 兜底）；`protocol()` 预检口径固定**主型号（defaultModel）的生效协议**，不回落 provider 级（`provider/protocols/index.ts` ModelApiModeRouter）
- **R1 型号表热更**：生产路径注入 `resolveProvider`（ConfigRepository.load + find）+ `getConfigFileStamp`（config.json mtime+size）；每次 chat/refresh 从活配置重算生效 apiMode 与协议口径（stamp 短缓存避免逐 step 整文件读+解密），型号表 PUT 加/改/删覆盖后**下一次调用即走新协议**，无需重建 Router/重启；provider 级选项（baseUrl/apiKey/requestTimeout）变化时同键适配器自动重建；活配置解析失败回落缓存/创建时快照并 warn 一次（`provider/protocols/index.ts` liveProvider、`config/repository.ts` getConfigFileStamp）
- **PUT/DELETE provider 热更（P1-7）**：`PUT /compute/providers/:id` 与 `DELETE /compute/providers/:id` 后 `retireWorkersUsingProvider` 退役**引用它的全部 worker**（主算力链 + fallbackProviderIds 降级链），下一次 getOrCreate 按活配置重建——改 key/协议/超时即刻生效；DELETE 后走 `plugins/llm` createProvider 的"provider 不存在"明确报错，而不是 Router 回落创建时快照继续打旧端点（`api/routes/compute.ts` retireWorkersUsingProvider）

（来源：services/engine/src/provider/protocols/index.ts:62-71,136-248；plugins/llm/index.ts:57-101；config/repository.ts:116-127；api/routes/compute.ts:195-206,348-393）

### 6.3 数据目录

```
DATA_DIR/  （独立 dev（pnpm dev 直跑 engine）默认 ~/.cloudmind-zome；
            sidecar 运行时由其解析统一目录并在 spawn engine 时注入）
├── config.json            # 全局配置（Provider、记忆参数）
├── .master-key            # 自动生成的 AES 主密钥（权限 0o600）
├── blueprints.jsonl       # 蓝图定义
├── sessions.jsonl         # 群聊会话记录（SessionRepository）
├── mcp-servers.json       # MCP server 配置（stdio；缺失/解析失败按空配置）
├── tool-blurbs.json       # 动态工具目录 blurb 策展缓存（{限定名: {blurb, descHash, source, updatedAt}}——只存四字段不存描述原文；命中=名字+哈希一致，跨 worker/重启零 LLM；损坏 .corrupt 隔离空态重建。source: "llm"=自动策展 / "user"=用户编辑（全链路永不被自动覆盖，含描述哈希变）；skill 经 `skill:<name>` 命名空间纳入同文件——命中条目（user 源或哈希一致）覆盖 L1 skill 目录行，SKILL.md 原文不动；v3 管理面端点 GET tool-catalog / POST regenerate / PUT 见 API.md）
├── handoff-state.json     # 换班移交控制面（同一 agent+session 一条活跃 record；损坏 .corrupt 隔离空态启动）
├── approval-audit.jsonl   # 工具审批审计事件（请求/批准/拒绝/记住/超时/信任自动放行）
├── subagent-tasks.jsonl   # 后台子代理任务表（全局一份；重启 running 标 lost）
├── auth-token             # REST/WS 鉴权 token（0600，自动生成）
├── engine.pid             # engine 进程 pid（listen 成功后写；sidecar 收编/击杀用）
├── plugins.json           # 全局器官清单（E1；缺失=无外部全局插件）
├── plugins/               # 外部插件居住地（<name>/index.mjs 纯 JS ESM）
├── skills/                # 全局 Skill 目录
├── puppet-models/         # 傀儡型号自定义（每型号一 json；同名覆盖内置并 warn）
└── agents/{agent_id}/     # Agent 工作区
    ├── agent.json         # Agent 元数据
    ├── plugins.yml        # per-agent 器官清单（E2；缺失=该 agent 无外部插件）
    ├── messages.jsonl     # 会话消息（热存储）
    ├── messages_archived.jsonl  # 已归档消息（话题压缩后移入，可恢复）
    ├── _compressed/       # 话题压缩档（markdown + frontmatter）
    ├── topic-state.json   # 话题跟踪器开放话题状态（P1-2；重启对账保留开放话题，由运行时自然收）
    ├── memories.jsonl     # 长期记忆
    ├── actions.jsonl      # 动作记录
    ├── llm_calls.jsonl    # LLM 调用记录
    ├── scheduler.jsonl    # 定时任务
    ├── subagent-tasks/    # 子代理任务全量输出（<taskId>.output.log）
    ├── skill-history.jsonl # Skill 工具调用记录
    ├── files/             # 工具可读写目录
    ├── skills/            # Agent 私有 Skill
    └── indices/hnsw/      # 向量索引（sidecar 写入）
```

> 目录统一（P1-3）：sidecar 解析出的数据目录是权威源——supervisor spawn
> engine 时注入 `CLOUDMIND_DATA_DIR`（sidecar 不运行时 engine 用自身缺省）。
> 旧默认目录 `~/.cloudmind-zome` 的数据由 sidecar 启动时一次性迁移
> （`migrate_legacy_data_dir`）。

---

## 7. 错误处理与恢复

### 7.1 现状

- **LLM 调用韧性层**：错误分类重试（429/5xx/网络/超时指数退避，流式调用仅首事件前重试保安全）+ Agent 级 `fallbackProviderIds` 降级链 + `requestTimeout`/`maxRetries` 消费（`provider/resilient*.ts`）。`requestTimeout` 自 2026-11-01 P1 起语义为**流空闲超时**（非总时长）：三协议统一由 `createIdleTimeout` 看护，缺省 180s、传 0 关闭、超时判**不可重试**（已产出内容重试会重复输出）；chat 的 OpenAI SDK `timeout` 固定 30 分钟硬兜底，仅防「数据一直来但永不结束」（`provider/protocols/shared.ts`）
- **sidecar 不可用**：向量索引/检索整体静默跳过，对话主流程不受影响
- **embed 超时**：5s `Promise.race` 包装，超时返回空结果
- **WS 脏帧**：非 string delta 帧丢弃并 warn；未知 type 帧静默忽略

### 7.2 SmartStop（现状）

- 单轮 ReAct 以上下文水位为主判据（70% 提醒 / 90% 撞顶兜底）；`reactMaxSteps` 退化为防空转保险丝（缺省 100，clamp 1-500）；撞顶强制无工具总结兜底（不静默）
- ContextPipeline 预算降级（见 §4.4）防止超窗口
- 工具结果按预算 20% 截断，防止单条大结果击穿窗口
- 循环检测、token 上限熔断等完整 SmartStop 未实现

---

## 8. 安全模型

> CloudMind-Zome 是**单用户本地应用**，engine 绑定 `127.0.0.1`；REST 全局 Bearer 鉴权（P0-2：除 `/health`、`/ws/*` 外全部端点含 `/docs` 要求 `Authorization: Bearer <token>`——32 字节随机 token 落盘 `DATA_DIR/auth-token`（0600），`CLOUDMIND_AUTH_TOKEN` 可覆盖，常量时间比较），WS 握手 token 走 `Sec-WebSocket-Protocol` + Origin 白名单（防 CSWSH，违规 4401/4403）。以下针对本地单用户场景。

| 风险 | 现状 | 建议 |
|------|------|------|
| 单用户无隔离 | 无多用户支持，所有 Agent 共享同一用户上下文 | 如需多用户需整体扩展 |
| 文件系统逃逸 | `write_file` 限制在 `files/` 子目录；`resolveProjectPath` 做词法比较 + realpath 二次包含判定（symlink/junction 逃逸被拒，Windows 保留设备名拒绝） | 已实现 realpath 校验；残留为校验与写入之间的 TOCTOU，本地单用户场景可接受 |
| 代码执行 | `run_command` 为**无沙箱**任意 shell（`bash` 工具是白名单）；写类工具与 dispatch_subagent / dispatch_subagent_batch 全部接入人工审批，`run_command`/`write_file`/`edit_file`/`dispatch_subagent`/`dispatch_subagent_batch` 每次必问（不可免问） | 蓝图/定时任务等非交互路径一律拒绝危险工具（已实现） |
| API Key 存储 | `config.json` 中 AES-256-GCM 加密（`services/engine/src/config/crypto.ts`） | 通过 `CLOUDMIND_MASTER_KEY` 覆盖主密钥 |
| SSRF 防护 | Provider `baseUrl` 已校验：协议白名单 + IP 字面量内网判定（含 `::ffff:` hex 归一化）+ 主机名 DNS 解析逐记录判定；**已知残余**：DNS 解析失败放行（离线环境合法主机名不能误杀）、校验后记录变更（DNS 重绑定 TOCTOU）不防 | 重绑定根治需连接期逐包校验，本地单用户场景威胁有限，记录即可 |
| WS 鉴权 | 握手校验 Origin + token（`Sec-WebSocket-Protocol`，`api/ws/validation.ts`） | — |

**日志与错误脱敏（隐私红线）**：

- **日志截断口径**：`truncateLogText` 对原始文本超 500 字符截断并标注（含工具参数 raw、SSE 帧等），三族协议适配器共用同一口径，防超长 raw/上游正文泄入日志（`provider/protocols/shared.ts` truncateLogText、parseToolArgs）
- **test-connection 脱敏**：连接测试失败只落 `describeUpstreamError` 的固定分类文案（HTTP status；401/403 → 密钥无效或权限不足；404 → 无 models 端点；协议错误 → 非 JSON 或缺少 data；超时/网络错误各自可区分）+ status/kind + providerId/apiMode，**绝不落 errMessage 原文**——上游错误体常把 Authorization/密钥回显进 message，原文进日志即泄密；客户端响应侧同样只给固定文案（`api/routes/compute.ts` describeUpstreamError + test 路由 catch）
- **llm_calls 记账边界**：`withLLMCallRecording` 在**每次底层 chat 尝试独立落一条** `llm_calls.jsonl`（含重试与备用链——包装在各 provider 实例内层，`plugins/agents` 的 recordLLM 注释明示）；字段 = agent、真实 providerId/displayName（未传回落适配器名）、model、流式全程耗时、token 用量（`step.end` 透传 usage 为真实值，拿不到记 0）、成功/失败与错误信息；落盘 fire-and-forget，热路径零阻塞，失败仅 warn（`plugins/llm/record-calls.ts`、`plugins/agents/index.ts`）

（来源：services/engine/src/provider/protocols/shared.ts:469-487；api/routes/compute.ts:152-180,572-620；plugins/llm/record-calls.ts:27-80；plugins/agents/index.ts:150-165）

---

## 9. 已知限制

| 限制 | 现状 | 影响 |
|------|------|------|
| 消息历史读取 | 已分页：chat 历史跨存储 before 游标；sessions/actions/memory 走 limit+offset（缺省 100、上限 500，非法值回落缺省，见 API.md） | 超长会话需多次请求，不一次性全量加载 |
| sidecar 可选 | 不可用时向量记忆静默降级 | 无语义检索但对话正常 |
| HNSW 索引 | 全量驻留内存 + 增量持久化（P0-5 增量插入/启动 compaction；M14 归档 tombstone 删除；M47 运行期 compaction；P1-5 驻留估算监控） | 无驻留上限，根治触发条件见 §9.1 |
| run_command 无沙箱 | 依赖人工审批兜底（不可免问，每次必批） | 审批误放行即任意执行 |

### 9.1 embeddings 内存增长评估与触发条件（P1-5，review M9）

**现状**：sidecar `get_or_load` 把每个 agent 的全部向量驻留内存（`docs` HashMap 与 HNSW 图各持一份，hnsw_rs 的 Point 按值持有数据），无淘汰无上限。磁盘侧已由 P0-5 治理（启动 compaction 重写去重）；M14 起已压缩归档话题的消息向量经 `DeleteDocs` tombstone 删除（docs/doc_ids 移除即不可检索，墓碑行落盘；**`importance=high` 话题除外**——决策 6 要求保留更多原文引用，其向量不删且 L4 可跨档召回，见 §4.4），M47 起孤儿点（重复 upsert 旧点 + 已删文档点）超阈值触发运行期 compaction 物理剔除；P1-5 治理观测——冷载入与每跨 1 万条记录驻留估算日志，≥5 万条升 warn。

**量化**（默认 text-embedding-3-small，1536 维）：

| 指标 | 数值 |
|------|------|
| 每 doc 驻留 | ≈ 13.3KB（向量 6KB × 2 份 + ~1KB 映射/链接开销） |
| 磁盘每行 JSON | ≈ 14KB |
| 索引速率 | 每轮对话的用户与 assistant 消息全部入索引 |
| 中度使用 60 条/天 | ≈ 2.2 万条/年 ≈ 驻留 290MB |
| 重度使用 150 条/天 | ≈ 5.5 万条/年 ≈ 驻留 730MB |
| 10 万条 | ≈ 驻留 1.3GB / 磁盘 1.4GB |
| high 话题永久驻留 | 按 10–20% 话题判 high、2000 话题/年、20 条/话题估 ≈ **53–106MB/年**（2000×10–20%×20×13.3KB；这部分不随归档删除，见 §4.4 high 跨档召回） |

**不设驻留上限的方案评估**：

- **A（内存上限 + LRU 逐出）**：hnsw_rs 不支持删点且 Point 按值持有向量——逐出 `docs` 并不释放图内存；真逐出需重建热图 + 冷数据按需回载并合并结果，改动落在召回路径上，高复杂高风险。
- **B（热冷分层）**：冷侧留磁盘意味着每次 search 解析数百 MB JSON，不可行；冷侧再建索引等于自建向量库，过度设计。
- **C（图/向量分离）**：hnsw_rs 不支持向量与图分离；换支持 mmap 的 usearch 在 P0-5 已因 C++ 工具链风险否决，当前栈不可行。
- **D（监控 + 文档化，所选）**：16GB 内存机器下中度使用 4-5 年、重度约 2 年才到 1.3GB 痛点；观测成本极低，把根治留到规模临近，成本收益最匹配。

**回来做根治的量化触发条件（满足任一即启动）**：

1. 单 agent 文档数 > 100,000（1536 维 ≈ 1.3GB 驻留；sidecar 每跨 1 万条有 info 日志可直接观测，≥5 万条时 warn 已提前报警）
2. `embeddings.jsonl` 单文件 > 1GB
3. sidecar 进程 RSS 观测值 > 2GB
4. 换更高维 embedding 模型（如 3072 维）时按 `docs × (dim×4×2 + 1KB)` 重新折算，上述阈值等比下调

**根治方向预选**：优先评估支持向量外置/mmap 的嵌入式向量库（usearch、sqlite-vec、lancedb），不在 hnsw_rs 上自研 LRU。

---

## 10. 文档维护原则

1. **本文档是架构机制的合同**（§1）；设计总览与不变量见 `DESIGN.md`，其余设计见 `docs/design/`
2. **每次重大代码变更后更新本文档**，保持与代码一致
3. **分区记录**：当前状态写本文与 `docs/design/`；未实施写 `NEXT_STEPS.md`；历史与已移除写 `docs/legacy/`（只增不改）；不混写
4. **数字不写在这里**：测试数 / 版本 / 门禁状态以 `STATUS.md` 为唯一来源
6. **发现与代码不符的内容立即删除或修正**，不留过时信息

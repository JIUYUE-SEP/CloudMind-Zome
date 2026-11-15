---
id: 12
title: "核心运行时（AgentWorker / ReAct / 换班移交）"
verified: 2026-11-10
code: ["services/engine/src/core/agent-worker.ts", "services/engine/src/core/react/turn.ts", "services/engine/src/handoff/registry.ts", "services/engine/src/handoff/manager.ts", "services/engine/src/handoff/state.ts", "services/engine/src/handoff/resume-loop.ts", "services/engine/src/core/react/handoff-book.ts"]
---

# 核心运行时（AgentWorker / ReAct / 换班移交）

> 本文是 §12 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。

> 拆自 §1《系统总览与启动链》原 §4.1–§4.3（2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用）。
> 一句话边界：本文管「一个 Agent 怎么串行干活、一轮怎么循环、撞顶怎么换班」；上下文怎么组装降级见 §4《ContextPipeline 分层与降级》，看护怎么中断见 §5《后台看护（心跳 + 语义审查）》，帧怎么送出去见 §15《通信协议（WebSocket / 群聊路由）》。

## 1. AgentWorker — 单一数字生命

每个 Agent 对应全局唯一的 `AgentWorker`（`services/engine/src/core/agent-worker.ts`）：

- **一个内部队列** — FIFO 串行处理所有 Jobs
- **一个状态** — `idle` / `busy` / `paused`，由 Worker 单点维护
- **`runTurn()` 调用** — 每轮通过 `services/engine/src/core/react/turn.ts` 执行 ReAct 步骤
- **配置变更联动** — worker 生命周期由 `WorkerRegistry`（`core/worker-registry.ts`，P3-6）单点权威：配置变更经 `retire()` 退役旧 worker（排队 job 显式 settle、在途 turn 排空后才替换，FIFO 串行不变量不破），下次 `getOrCreate` 按新配置懒重建
- **retire 的两条已知边界** — ① 压缩队列不随 `retire()` 排空：`retire()` 只收口 job 队列与在途 turn，压缩队列的排空入口是 `drainCompression()`（仅关停链调用），故配置热更时两代 worker 的压缩任务可并行（NEXT_STEPS K4）；② `waitForIdle()` 无超时、无 abort——provider 流永久挂起时旧 worker 永不排空、新 worker 不创建，该 agent 全通道静默等待直到重启（设计取舍，登记不做，见 `core/worker-registry.ts` 头注）
- **L5 注入按会话来源过滤** — `latestSummaries` 只取 frontmatter `source_id` 等于本轮 `sessionId` 的压缩档（数量按过滤后计）：群聊/定时任务/subagent 的摘要不串进当前上下文，`usedSkills` 自动恢复随之只含当前场景技能（`core/agent-worker.ts`；话题台账分桶见下条）
- **话题状态按场景分桶** — `topic-state.json` 以 `openBySource` 保存每个 sourceId 的开放话题（`open` 为兼容旧字段、新写恒为 null）：turn/step 边界按桶落盘，重启/worker 替换时逐桶恢复；每轮结束扫描空闲桶（缺省 24h，`ZOME_TOPIC_IDLE_CLOSE_MINUTES`）关闭并压缩/归档；Skill 使用按桶收集、关闭该桶时写入摘要（OP-0006）
- **跨场景摘要自动召回** — 当前场景 L5 不足（少于 `hotMemoryCount`）或用户消息命中跨场景指代（上次/之前/聊过/还记得/另一个对话等）时，取其他场景最近 1–2 条压缩档摘要（high 优先，跳过同场景与无来源旧档），以「在另一个对话里」标注追加注入 L5；agent 级 `crossSceneRecall` 缺省 true、可关（OP-0007）

**Job 类型**：

- 正常对话 — 流式输出 text / thinking / tool_call
- 定时任务 — 由 Scheduler 触发，先持久化用户消息再入队
- Subagent 派发 — `runAgentCollect`，独立 `subagent_<uuid>` sessionId 收集完整输出
- 系统通知 — Subagent 终态经 `enqueueSystemNotice` 注入的 `[系统通知]` 感知回合（通用注入通道；产出写历史；开关 `subagentNotify` 缺省开；notified 幂等）——Intermind inbox 地基
- 瞬态回合 — 蓝图等非人形工作流置 `ephemeral` 标记（`core/agent-worker.ts` Job.ephemeral）：本轮不落 agent 热存储、不进话题 tracker/压缩/向量索引、不触发话题裁判（`core/agent-worker.ts` onStepAppended 与 turn 收尾分支、`blueprint/engine.ts`），会话历史与人格记忆零污染；LLM 调用记录（`llm_calls.jsonl`）由 provider 包装层负责，不受该标记影响
- 中断半截消息（`incomplete:true`）— 中断/流错误时已上屏内容以半截 assistant 消息落盘：照常进话题/压缩/归档，但**不进 L4 语义索引**（`indexTurnMessages` 跳过 `incomplete`）；形态定义见 §5 §2.1（D2，OP-0004）

## 2. ReAct 循环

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
- **撞顶 = 换班移交**：水位撞顶不静默死亡，产出交接书并走自动续跑（见本文 §3）
- **step 落盘回滚（K16）**：每个 ReAct step 由 `onStepAppended` 逐条 append；任一条落盘失败即按本 step 已成功写入的消息 id 回滚（`memory/repositories/message.ts` 的 `removeByIds`，DocumentStore 原子过滤重写、只删不归档）——本 step 要么全落盘、要么全不落盘（热存储只含完整 step，即不变量 #3 的失败路径）；回滚自身失败只 warn，原始落盘错误照常上抛中止回合（`core/agent-worker.ts` onStepAppended / rollbackPartialStep）。
- **流式事件**（`LLMEvent`，`provider/types.ts`）：
  - `thinking.delta` — 推理内容（折叠显示）
  - `text.delta` — 正文内容
  - `tool.call` — 工具调用
  - `tool.result` — 工具执行结果
  - `step.end` — 单步结束（每个 ReAct step 都发，tool_use 时循环继续）
  - `turn.end` — 一轮结束（正常路径由 runTurn 在 ReAct 循环退出后发出，异常/中断由 AgentWorker 补发；前端只在此时复位"生成中"状态）。**单发由机制保证**：worker 在传给 runTurn 的 emit 上记录 `turnEndEmitted`，runTurn 已发终帧后 catch 不再补发；runTurn 返回后的收尾段（交接书事件、话题并入/压缩、落盘、索引）失败降级为 warn，不改变「回复已完成」语义

## 3. 换班移交（交接书四件套 + 仲裁面）

**水位撞顶 = 换班移交（换班不死）**：撞顶兜底不静默死亡——runTurn 产出交接书消息载体，续跑循环自动换棒；连续撞顶由棒数保险丝封顶。

**交接书四件套**：

1. **三分法写作指引（件1）**：撞顶兜底后按【任务目的】【已完成】【未来方向】三节写交接书——任务目的用用户原话锚定（防目标漂移）、已完成每项一句话+指针 id 且把上一棒已完成滚动并入（防重复劳动）、未来方向给下一步具体动作/id（防重新规划）；体积约束写进指引（每项一句话、发现清单超长自行合并）（`core/react/handoff-book.ts` HANDOFF_WRITING_GUIDANCE）
2. **足迹机械附（件2）**：引擎扫本回合 assistant 消息的 `toolCalls` 生成打卡清单（`name(参数JSON)`，单条 80 字符 / 总长 500 字符截断，无工具调用省略）——事实层由引擎机械生成，模型只写意义层（三分法正文），不靠模型回忆打卡（`core/react/handoff-book.ts` formatFootprintItem / formatHandoffFootprint）
3. **瘦身写作间（件3）**：交接书正文改**独立小调用**（单步、无工具、no-op emit 不向用户流式转发），材料包四样 = 任务原消息（截 2000；优先 `repository.firstUserMessageBySession` 跨热存储+归档按 createdAt 时间序扫描，不受续跑热历史窗口（随棒递减，见下）限制，查不到退回窗口内首条用户消息）+ 上一棒交接书（优先控制面 `handoff.bookText`，窗口扫描仅兜底；截 3000 且保尾切头标注，【未来方向】存活）+ 本棒足迹 + 本棒回顾（截 2000）；产出截 3000；失败/空文本/违规工具调用降级为兜底总结文本装入（`core/react/handoff-book.ts` writeHandoffBookContent）
4. **开工指引（件4）**：续跑 job 由 pipeline `handoffPinned` 置顶注入固定指引 + 交接书原文——「从【未来方向】直接继续执行，不要重复已完成步骤/重新汇报已知进展；需要历史细节用 recall 按指针取回，不要凭印象编造」，固定层注入、不参与降级（`core/agent-worker.ts` HANDOFF_RESUME_GUIDE / contextPipeline input.handoffPinned）

**消息载体与事件**：交接书是 `[交接书]` 前缀 system 消息（内容 = 三分法正文或降级兜底；元信息 = 已用/窗口与百分比、棒次 `shift/maxShifts`、足迹行），随 `onStepAppended` 落历史可回溯（`core/react/handoff-book.ts` makeHandoffBook）；撞顶后 AgentWorker 补发 `handoff.book` 事件（shift/maxShifts/used/window/bookMessageId/bookText；`chainId` 由 ws 层按链代际补标），ws 层续跑循环据此写控制面（`core/agent-worker.ts`、`provider/types.ts` HandoffBookEvent、`plugins/handoff/connection-bridge.ts`）。

**续跑热历史窗口**：每次续跑加载本会话最近历史时按棒次递减——`handoffHistoryLimit(nextShift) = max(5, 20 − (nextShift−1) × 5)`，即第 2/3/4 棒分别 15/10/5 条，之后保持 5 条（跨棒长期上下文由置顶交接书承载，热历史只需补最近衔接）；续跑 job 入队前另有 600ms 默认延迟（`HANDOFF_RESUME_DELAY_MS`，给前端「换班中」可感知窗口，测试可注入 0）（`plugins/handoff/connection-bridge.ts` handoffHistoryLimit、`handoff/types.ts` HANDOFF_RESUME_DELAY_MS）。

**仲裁面（loop 每连接一份 vs record 全局单条目）**：

- 控制面 `handoff-state.json`（DocumentStore 原子写 + schemaVersion 戳；损坏隔离 `.corrupt-<ts>-<随机后缀>` 空态启动，不覆盖坏数据）：同一 agent+session 只有一条活跃 record（稳定 id `ho_<agent>_<session>`，换棒覆盖不堆积）；状态机 pending→scheduled→running→completed/fused/aborted/lost，终态不可再转移，`record()` 重建 pending 是"新链"语义（`handoff/types.ts`、`handoff/state.ts`、`handoff/manager.ts`）
- **不对称起源**：续跑 loop 是每 WS 连接一个（各自持定时器与 AbortController），manager 是全局单例；`HandoffLoopRegistry` 是两者之间的唯一桥——cancel 统一走 registry 的 **agent+session 维度仲裁入口**（用户消息 / REST DELETE / 断连共用），一次完成"全局 record 取消 + 该维度下所有连接的 loop 打断（清定时器 + abort 在途 job）"，不存在只扫本连接的路径（`handoff/registry.ts`、`api/ws/handler.ts`）
- **断连专用 cancelConnection（V3 半开重连）**：注销本连接 loop；维度内仍有其他活跃链持有者时只取消本连接资源、不触碰全局 record（旧连接迟到 close 不杀新连接活跃链）；无其他连接/本连接是唯一持有者才落全局 aborted（`handoff/registry.ts` cancelConnection）
- **chainId 随 record 持久化**：新链在用户消息入队时由 `beginNewChain` 签发（只在打断在途活跃链时轮换——无活跃链沿用当前代际，连发两条消息、第一条撞顶产 book 时不误杀；abort/断连清空本地代际），撞顶后 `handoff.book` 事件由 ws 层补标 `chainId`、再由 `record()` 随 record 落盘；续跑棒继承该代际（重启后闩锁/对账仍可追溯旧链）（`handoff/types.ts` chainId、`handoff/resume-loop.ts` beginNewChain、`plugins/handoff/connection-bridge.ts` onEventWithChain/cancelUserMessage）
- **闩锁锚点 = record.chainId（P2-1）**：`handleBook` 入口对活跃 record 比对持久化 chainId，只有同链 book 才能覆盖/续跑——双 tab 竞态下 B 的 book 不顶替 A 的 record；aborted/lost 后旧链迟到 book 仅在代际匹配当前链时放行；`startResume` 入队前再与最新 record.chainId 复核，不一致不调度（`handoff/resume-loop.ts` handleBook/startResume）
- **onJobDone 代际复核 + 防御**：job 快照与控制面条目双重代际比对，控制面不存在/状态非 running/本 job 已产 book（booked，链由下一环接管）时跳过收尾；状态转移异常 try/catch 记档不浮空；`resume_history_failed` 等失败收尾同样走 registry 仲裁面（`handoff/resume-loop.ts` onJobDone、`api/ws/handler.ts`）
- **启动对账**：活跃条目（pending/scheduled/running）一律标 lost + `abortReason=engine_restart`，重启后不再自动续跑（同 subagent lost 语义，现场已毁交人工决策）（`handoff/state.ts` markActiveAsLost）
- **保险丝**：`shift >= maxShifts` → fused 停止自动续跑；缺省 5 棒，clamp 1-10，agent 可配 `handoffMaxShifts`（`handoff/types.ts`、`handoff/resume-loop.ts` handleBook）
- **群聊暂不自动续跑**（交接书照常落历史）：续跑循环只在私聊连接上建立（`api/ws/handler.ts`）

（来源：services/engine/src/core/react/turn.ts（主循环/水位判定）；core/react/handoff-book.ts（交接书四件套）；core/react/summary.ts（兜底总结）；core/react/watermark.ts（水位口径）；core/agent-worker.ts；handoff/（types/state/manager/registry/resume-loop）；plugins/handoff/connection-bridge.ts；api/ws/handler.ts；provider/types.ts）

## 4. 相邻设计合同

- 上下文组装与降级（本文 §2 里 `ContextPipeline.assemble` 那一步）：§4《ContextPipeline 分层与降级》；记忆检索侧的准入与注入：§11《长期记忆召回对齐》
- 中断归因（`aborted.reason` 五值中的 `watchdog` / `stalled` / `shutdown` 由谁产出）：§5《后台看护（心跳 + 语义审查）》
- 帧契约（`turn.end` / `handoff.update` 的形状与推送范围）：§15《通信协议（WebSocket / 群聊路由）》
- 审批通道（ReAct 里工具调用的 `tool.approval_request` 往返）：§14《工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）》

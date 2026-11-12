# CloudMind-Zome 设计总览

> **状态**：现行设计（只描述现状，不存过去、不存未来）｜**最后核实**：2026-11-10
> **读者**：改代码的人 / AI agent｜**本文不负责**：现状数字与验证状态（`STATUS.md`）、版本历史（`CHANGELOG.md`）、待办与排队（`NEXT_STEPS.md`）
> **编号纪律**：§ 编号永久冻结，不重排、不复用；文件名前缀 = § 号（`01-architecture.md` ↔ §1）。代码注释、测试、计划里的 `§N` 引用都指这套编号。
> **机制退役**：机制下线时删设计文档 + 删索引行，编号留空号、永不复用（空号 = 机制已退役，原因写 `CHANGELOG.md` 或冻结计划）；不要为了让编号连续而重排。
> **两层设计**：本文只放总览与合同（原则 / 不变量 / 术语 / 不做清单 / 索引）；机制细则在 `docs/design/`，冲突时以本文不变量为准，且必须同提交修订。
> **历史与计划**：定稿计划冻结在 `docs/legacy/ops/`，完成登记在 `docs/legacy/completed.md`——它们不代表现状；现状只看本文与 `docs/design/`。

## 0. 核心原则（按优先级排序）

1. **本地优先、单用户**：所有数据留在本机 `~/.cloudmind-zome`（`CLOUDMIND_DATA_DIR` 可覆盖），无登录/注册，不做多用户隔离。
2. **数字生命 / 人形栖息地**：每个 Agent 是有持久状态与人格的数字生命；工具、记忆、任务都服务于这个定位，而不是"多 Agent 协作平台"。
3. **单一事实来源**：每类事实只写一处（数字→`STATUS.md`、设计→本文与 `docs/design/`、待办/计划→`NEXT_STEPS.md`（草稿在 `docs/ops/`，定稿冻结在 `docs/legacy/ops/`）、历史→`docs/legacy/`（含 `completed.md`）），其余引用而不抄写。
4. **失败可见、默认安全**：写类/出网/跨 Agent 操作默认需人工审批；不可用组件（如 sidecar）静默降级但不影响主流程；不静默失败。
5. **历史只增不改**：已发生的计划、审计、决策进入 `docs/legacy/` 后只读；纠正用追加编者注，不改写历史。
6. **门禁优于自觉**：文档与代码的漂移、数字与索引的不一致，由 `pnpm docs:check`（日常门禁 + 操作门禁）与提交门禁（同提交纪律）机械拦截。

## 设计树索引

| § | 主题 | 文件 | 代码入口 |
|---|---|---|---|
| §0 | 核心原则 / 不变量 / 术语 / 不做清单 | 本文 | — |
| §1 | 系统总览与启动链 | [01-architecture.md](docs/design/01-architecture.md) | `services/engine/src/bootstrap.ts` |
| §2 | REST / WebSocket 接口合同 | [02-api.md](docs/design/02-api.md) | `services/engine/src/api/server.ts` |
| §3 | 工程约定与开发流程 | [03-engineering.md](docs/design/03-engineering.md) | `package.json`、`scripts/verify-local.mjs`、`.github/workflows/ci.yml`、`tools/check-test-count.mjs` |
| §4 | ContextPipeline 分层与降级 | [04-context-pipeline.md](docs/design/04-context-pipeline.md) | `services/engine/src/context/pipeline.ts`、`services/engine/src/memory/topic/compressor.ts`、`services/engine/src/memory/topic/queue.ts`、`services/engine/src/memory/reconcile.ts`、`services/engine/src/mind/mind-files.ts` |
| §5 | 后台看护（心跳 + 语义审查） | [05-watchdog.md](docs/design/05-watchdog.md) | `services/engine/src/plugins/watchdog/index.ts` |
| §6 | Intermind 人形间私信 | [06-intermind.md](docs/design/06-intermind.md) | `services/engine/src/intermind/service.ts`、`services/engine/src/tools/builtin/send_private_message.ts`、`services/engine/src/api/routes/intermind.ts` |
| §7 | 动态工具按需目录 | [07-tool-catalog.md](docs/design/07-tool-catalog.md) | `services/engine/src/core/dynamic-tool-loader.ts`、`services/engine/src/tools/builtin/load_tool.ts` |
| §8 | 动态工具 blurb LLM 策展 | [08-tool-blurb.md](docs/design/08-tool-blurb.md) | `services/engine/src/core/tool-blurb-summarizer.ts`、`services/engine/src/core/tool-blurb-store.ts` |
| §9 | blurb 管理面 v3 | [09-blurb-management.md](docs/design/09-blurb-management.md) | `services/engine/src/core/tool-catalog-service.ts`、`services/engine/src/api/routes/tool-blurbs.ts` |
| §10 | sidecar 自启唤醒 | [10-sidecar-autostart.md](docs/design/10-sidecar-autostart.md) | `services/engine/src/sidecar/autostart.ts` |
| §11 | 长期记忆召回对齐 | [11-memory-recall.md](docs/design/11-memory-recall.md) | `services/engine/src/context/semantic.ts` |
| §12 | 核心运行时（AgentWorker / ReAct / 换班移交） | [12-runtime.md](docs/design/12-runtime.md) | `services/engine/src/core/agent-worker.ts`、`services/engine/src/core/react/turn.ts`、`services/engine/src/handoff/registry.ts`、`services/engine/src/handoff/manager.ts`、`services/engine/src/handoff/state.ts`、`services/engine/src/handoff/resume-loop.ts`、`services/engine/src/core/react/handoff-book.ts` |
| §13 | 记忆存储与向量索引 | [13-memory-storage.md](docs/design/13-memory-storage.md) | `services/engine/src/plugins/memory/document-store.ts`、`services/engine/src/memory/repositories/message.ts`、`services/engine/src/memory/indexer.ts`、`crates/zome-sidecar/src/vector/mod.rs` |
| §14 | 工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号） | [14-tools.md](docs/design/14-tools.md) | `services/engine/src/tools/builtin/index.ts`、`services/engine/src/tools/mcp/wrapper.ts`、`services/engine/src/subagent/puppet-models.ts`、`services/engine/src/tools/mcp/client-manager.ts` |
| §15 | 通信协议（WebSocket / 群聊路由） | [15-communication.md](docs/design/15-communication.md) | `services/engine/src/api/ws/handler.ts`、`services/engine/src/api/ws/validation.ts`、`services/engine/src/conductor/conductor.ts`、`services/engine/src/api/ws/session-handler.ts` |
| §16 | 配置系统与数据目录（config.json / Provider 装配 / DATA_DIR） | [16-config-and-data.md](docs/design/16-config-and-data.md) | `services/engine/src/config/repository.ts`、`services/engine/src/config/crypto.ts`、`services/engine/src/provider/protocols/index.ts`、`services/engine/src/config/paths.ts`、`services/engine/src/plugins/llm/index.ts` |
| §17 | 错误处理、安全模型与已知限制 | [17-errors-and-security.md](docs/design/17-errors-and-security.md) | `services/engine/src/provider/protocols/shared.ts`、`services/engine/src/config/auth-token.ts`、`services/engine/src/tools/project-paths.ts` |

## 1. 不变量（最重要、不能被局部优化打破的条目）

1. **鉴权不可绕过**：REST 除 `GET /health` 与 `/ws/*` 外一律要求 `Authorization: Bearer <token>`（含 `/docs`）；WS 握手校验 token + Origin 白名单。
2. **turn.end 单发**：一轮对话只发一次 `turn.end`；异常/中断由 AgentWorker 补发，前端只在此时复位"生成中"状态；中断才带 `aborted.reason`。
3. **热存储只含完整 step 与中断半截消息**：中断时正在进行的 step 只落盘已上屏的 `incomplete:true` 半截 assistant 消息（不得携带 toolCalls），它进话题/压缩/归档但**不进 L4 语义索引**；其余热存储仍只含完整 step，话题/记忆不变量依赖此条，取消/中断必须走统一收尾路径。
4. **写路径收口**：`write_file` 与 `edit_file` 均只能操作 Agent 工作区 `files/` 子目录（`edit_file` 只做 oldString/newString 替换，与 `write_file` 同构）；引擎自管状态文件在保护名单（`agent.json`/`messages.jsonl`/`scheduler.jsonl`/`memories.jsonl`/`actions.jsonl`/`config.json`/`.master-key`/`messages_archived.jsonl`/`llm_calls.jsonl`/`topic-state.json`/`handoff-state.json`）一律拒改（`files/` 内同名文件同样拒改，保护名单保留为纵深防御）；`write_file`/`edit_file`/`run_command` 均不可免问、每次审批，`run_command` 为无沙箱命令。
5. **sidecar 可选**：sidecar 不可用时向量记忆静默降级，对话与工具不受影响；不允许把 sidecar 变成启动硬依赖。
6. **单一事实来源**：数字只写 `STATUS.md`；设计只写 `docs/design/` § 文档；历史只写 `docs/legacy/`；违反即视为缺陷。
7. **legacy 只增不改（含 `docs/legacy/ops/` 冻结计划与 `docs/legacy/completed.md` 完成登记）**：`docs/legacy/` 正文不可修改，只允许追加编者注/状态行。

## 2. 术语表

> **三层区分（算力）**：**算力平台** = 子系统（Provider 管理与用量记账，代码在 `services/engine/src/provider/`、`api/routes/compute.ts`）；**算力中枢** = 前端页面（`/compute`，`apps/web/pages/compute/`）；**Provider**（中文可写「算力供应商」）= 配置里的一个上游实体。讲能力/机制用前者，讲界面入口用中者，讲具体配置条目用后者——三者不互相替代，也不再新增「LLM 服务商」这类叫法。
> **Engine 写法**：首次出现写「Engine（引擎）」，其后正文用 `engine`（与目录 `services/engine`、进程名一致）或「引擎」均可，同一篇内保持一致。

| 术语 | 含义 |
|---|---|
| Agent / 人形 | 有 id、人格（SOUL.md）、经验档案（MIND.md）、模型与工具配置的持久实体 |
| Engine（引擎） | `services/engine` 进程：REST/WS 接口与全部后端机制的执行体；不是指某个插件或某个页面 |
| Job / turn | AgentWorker 队列中的一个任务 / 一次完整对话回合（可含多个 ReAct step） |
| ContextPipeline | 每轮组装 LLM 输入的分层管线（L1/L3/L4/L5/L6-core/L6-ext） |
| 器官（外部插件） | 用户自装纯 JS 插件（`DATA_DIR/plugins/`），可注册 `ext__` 工具、监听事件缝 |
| 傀儡（puppet） | `dispatch_subagent` 的一次性分身：无 SOUL/MIND、记忆即弃，用主人模型与工具 |
| 换班移交（handoff） | 水位撞顶时写交接书、自动续跑的机制 |
| 算力平台 | 子系统的名字：Provider 增删改查、协议族选路、韧性重试、用量记账 |
| 算力中枢 | 前端页面的名字（路由 `/compute`）：Provider 与型号的管理界面 |
| Provider / 算力供应商 | 一个上游 LLM 服务实体：id、baseUrl、加密的 apiKey、型号表 |
| OP（操作） | 定稿并冻结的操作计划（`docs/legacy/ops/OP-xxxx-*.md`）；队列在 `NEXT_STEPS.md`，完成登记在 `docs/legacy/completed.md` |
| legacy | 冻结历史区（`docs/legacy/`），只增不改（含冻结计划与完成登记） |

## 3. 不做清单（能力边界 / 承诺边界）

- 不做多用户支持：本地单用户定位，需要时整体重估。
- 不做公共 Skill 池（pools / Fork / 回收站）。
- 不做蓝图条件分支 / 并行 / 循环 / 审批检查点（现为线性链）。
- 不做 Tauri 桌面端与"软件可整体分发"定位（2026-08-19 已移除/取消，见 `docs/legacy/`）。
- 不做通用限流（仅 swarm 批量派发有 429 自适应续跑）。
- 不在文档里复制数字/清单：一律引用 `STATUS.md` 或 `docs/design/`。

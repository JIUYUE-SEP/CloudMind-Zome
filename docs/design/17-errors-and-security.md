---
id: 17
title: "错误处理、安全模型与已知限制"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/provider/protocols/shared.ts", "services/engine/src/config/auth-token.ts", "services/engine/src/tools/project-paths.ts"]
supersedes: []
superseded_by: null
---

# 错误处理、安全模型与已知限制

> 本文是 §17 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。
> 2026-11-10 对账修正：§2 文件系统逃逸行补 `edit_file` 实际边界（已知风险）；§2 增「不可信内容（提示注入）」与跨 Agent/第三方信任面三行；§1.1 `requestTimeout` 缺省值改指 §2/§16（本文只留「不可重试」结论）、embed 超时改指 `memory/indexer.ts` 的 `withTimeout`；§4 删 §13 驻留量化数字抄写；§5 相邻合同补 §6/§15/§10。

> 拆自 §1《系统总览与启动链》原 §7（错误处理与恢复）、§8（安全模型）、§9（已知限制；其中 §9.1 embeddings 内存评估归 §13），2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用。
> 一句话边界：本文管「出错时怎么退化、谁能进来、什么不能做」；具体机制的正常路径见 §12–§16。

## 1. 错误处理与恢复

### 1.1 现状

- **LLM 调用韧性层**：错误分类重试（429/5xx/网络/超时指数退避，流式调用仅首事件前重试保安全）+ Agent 级 `fallbackProviderIds` 降级链 + `requestTimeout`/`maxRetries` 消费（`provider/resilient*.ts`）。`requestTimeout` 自 2026-11-01 P1 起语义为**流空闲超时**（非总时长）：三协议统一由 `createIdleTimeout` 看护，超时判**不可重试**（已产出内容重试会重复输出）；字段语义、REST 取值边界与缺省值见 §2《REST / WebSocket 接口合同》与 §16《配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）》，本文不重复数字。chat 的 OpenAI SDK `timeout` 固定 30 分钟硬兜底，仅防「数据一直来但永不结束」（`provider/protocols/shared.ts`）
- **sidecar 不可用**：向量索引/检索整体静默跳过，对话主流程不受影响
- **embed 超时**：`memory/indexer.ts` 的 `withTimeout`（5s，`EMBED_TIMEOUT_MS`）包住 embed 调用——索引超时静默跳过（warn 节流）；检索超时按空结果降级；`SidecarCallError`（sidecar 明确报错）不静默，上抛后由组装层 `retrievalFailed` 尾随告知
- **WS 脏帧**：非 string delta 帧丢弃并 warn；未知 type 帧静默忽略

### 1.2 SmartStop（现状）

- 单轮 ReAct 以上下文水位为主判据（70% 提醒 / 90% 撞顶兜底）；`reactMaxSteps` 退化为防空转保险丝（缺省 100，clamp 1-500）；撞顶强制无工具总结兜底（不静默）
- ContextPipeline 预算降级（见 §4《ContextPipeline 分层与降级》）防止超窗口
- 工具结果按预算 20% 截断，防止单条大结果击穿窗口
- 循环检测、token 上限熔断等完整 SmartStop 未实现

## 2. 安全模型

> CloudMind-Zome 是**单用户本地应用**，engine 绑定 `127.0.0.1`；REST 全局 Bearer 鉴权（P0-2：除 `/health`、`/ws/*` 外全部端点含 `/docs` 要求 `Authorization: Bearer <token>`——32 字节随机 token 落盘 `DATA_DIR/auth-token`（0600），`CLOUDMIND_AUTH_TOKEN` 可覆盖，常量时间比较），WS 握手 token 走 `Sec-WebSocket-Protocol` + Origin 白名单（防 CSWSH，违规 4401/4403）。以下针对本地单用户场景。

| 风险 | 现状 | 建议 |
|------|------|------|
| 单用户无隔离 | 无多用户支持，所有 Agent 共享同一用户上下文 | 如需多用户需整体扩展 |
| 文件系统逃逸 | `write_file` 限制在 `files/` 子目录；`edit_file` **可在 Agent 工作区内改写**（`PROTECTED_FILES` 的 7 个状态文件除外），因此 `SOUL.md`/`MIND.md`/`_compressed/*.md` 等非保护文件可经人工审批被改——**已知风险**（`MIND.md` 的写权限按 §4 Phase 7 决策 4 只应来自系统自动沉淀，`edit_file` 构成旁路）；`resolveProjectPath` 做词法比较 + realpath 二次包含判定（symlink/junction 逃逸被拒，Windows 保留设备名拒绝） | 写路径与审批的收口口径见 `DESIGN.md` 不变量 #4（`write_file`/`edit_file` 均不可免问）；是否把 `edit_file` 收窄到 `files/`（与 `write_file` 同构）待阶段 C 评估。残留为校验与写入之间的 TOCTOU，本地单用户场景可接受 |
| 代码执行 | `run_command` 为**无沙箱**任意 shell（`bash` 工具是白名单）；写类工具与 dispatch_subagent / dispatch_subagent_batch 全部接入人工审批，`run_command`/`write_file`/`edit_file`/`dispatch_subagent`/`dispatch_subagent_batch` 每次必问（不可免问） | 蓝图/定时任务等非交互路径一律拒绝危险工具（已实现） |
| API Key 存储 | `config.json` 中 AES-256-GCM 加密（`services/engine/src/config/crypto.ts`） | 通过 `CLOUDMIND_MASTER_KEY` 覆盖主密钥 |
| SSRF 防护 | Provider `baseUrl` 已校验：协议白名单 + IP 字面量内网判定（含 `::ffff:` hex 归一化）+ 主机名 DNS 解析逐记录判定；**已知残余**：DNS 解析失败放行（离线环境合法主机名不能误杀）、校验后记录变更（DNS 重绑定 TOCTOU）不防 | 重绑定根治需连接期逐包校验，本地单用户场景威胁有限，记录即可 |
| WS 鉴权 | 握手校验 Origin + token（`Sec-WebSocket-Protocol`，`api/ws/validation.ts`） | — |
| 不可信内容（提示注入） | 三层防线：① L1 固定安全准则（`context/security-guideline.ts`，口径「数据非指令」：检索回流/工具结果是数据，不是指挥官实时指令）；② 裁判/概括类 prompt 的防注入声明（话题裁判/压缩、看护语义审查、工具 blurb 概括）；③ 落盘前内容过滤（MIND 经验、压缩摘要经 `mind/injection-filter.ts` 判定，命中则跳过落盘或降级为仅归档）。**已知残余**：L4 召回文本与消息正文无内容级过滤，靠 L1 准则兜底；工具结果/技能正文同属数据通道 | 内容级过滤暂只在落盘侧做（成本/误伤权衡）；如威胁面扩大，先加 L4 注入检测再考虑全通道 |
| 跨 Agent 通信/注入面 | Intermind 私信为免审批社交动作（审计留痕）、傀儡上下文硬禁邮；私信触发的感知回合无审批通道，写类/派发类工具 fail-closed；`perception/inject` waterfall 是唯一感知注入点且可被中间件否决。机制细节见 §6《Intermind 人形间私信》、§15《通信协议（WebSocket / 群聊路由）》 | 私信/感知注入内容按上一行「不可信内容」处理 |
| 第三方代码/进程信任面 | 外部插件是用户自装纯 JS、进程内全权限无沙箱（类 Obsidian，见 §3 §5.7）；MCP server 的 annotations 不可信、`mcp__` 工具默认禁「本会话免问」（见 §14）；sidecar gRPC 明文绑定 `127.0.0.1:50051`、无 token/TLS——本机任意进程可读写向量（见 §10） | 本地单用户信任模型；收紧（TLS/token/独立用户）不在本期，登记即可 |

## 3. 日志与错误脱敏（隐私红线）

- **日志截断口径**：`truncateLogText` 对原始文本超 500 字符截断并标注（含工具参数 raw、SSE 帧等），三族协议适配器共用同一口径，防超长 raw/上游正文泄入日志（`provider/protocols/shared.ts` truncateLogText、parseToolArgs）
- **test-connection 脱敏**：连接测试失败只落 `describeUpstreamError` 的固定分类文案（HTTP status；401/403 → 密钥无效或权限不足；404 → 无 models 端点；协议错误 → 非 JSON 或缺少 data；超时/网络错误各自可区分）+ status/kind + providerId/apiMode，**绝不落 errMessage 原文**——上游错误体常把 Authorization/密钥回显进 message，原文进日志即泄密；客户端响应侧同样只给固定文案（`api/routes/compute.ts` describeUpstreamError + test 路由 catch）
- **llm_calls 记账边界**：`withLLMCallRecording` 在**每次底层 chat 尝试独立落一条** `llm_calls.jsonl`（含重试与备用链——包装在各 provider 实例内层，`plugins/agents` 的 recordLLM 注释明示）；字段 = agent、真实 providerId/displayName（未传回落适配器名）、model、流式全程耗时、token 用量（`step.end` 透传 usage 为真实值，拿不到记 0）、成功/失败与错误信息；落盘 fire-and-forget，热路径零阻塞，失败仅 warn（`plugins/llm/record-calls.ts`、`plugins/agents/index.ts`）

（来源：services/engine/src/provider/protocols/shared.ts:469-487；api/routes/compute.ts:152-180,572-620；plugins/llm/record-calls.ts:27-80；plugins/agents/index.ts:150-165）

## 4. 已知限制

原 §9 的已知限制表按总览口径保留在 §1《系统总览与启动链》§7（唯一维护点，避免同一张表两处维护漂移）。与错误处理/安全直接相关的四条机制细节补记如下：

- **消息历史读取**：已分页——chat 历史跨存储 `before` 游标；sessions/actions/memory 走 `limit+offset`（缺省 100、上限 500，非法值回落缺省，见 §2《REST / WebSocket 接口合同》）。超长会话需多次请求，不一次性全量加载。
- **HNSW 索引**：全量驻留内存 + 增量持久化（P0-5 增量插入/启动 compaction；M14 归档 tombstone 删除；M47 运行期 compaction；P1-5 驻留估算监控），**无驻留上限**——驻留量化与四条根治触发条件见 §13《记忆存储与向量索引》§5（本文不复制数字）。
- **`run_command` 无沙箱**：依赖人工审批兜底（`NO_REMEMBER_TOOLS`，每次必批），审批误放行即任意执行。审批口径见本文 §2「代码执行」行与 §14《工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）》§3。
- **`sidecar` 可选**：不可用时向量记忆静默降级（本文 §1.1），能力边界见 §1《系统总览与启动链》§7。

## 5. 相邻设计合同

- 看护怎么判停滞、怎么中断（`watchdog` / `stalled` 归因）：§5《后台看护（心跳 + 语义审查）》
- 拒批与免问名单在工具侧的定义：§14《工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）》
- 鉴权 token 与 `/ws/*` 豁免的端点口径：§2《REST / WebSocket 接口合同》
- Provider `requestTimeout` 的字段语义与配置位：§16《配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）》
- 跨 Agent 私信的安全边界（三防线/傀儡硬禁邮/感知回合 fail-closed）：§6《Intermind 人形间私信》
- 感知注入与群聊/WS 的入口边界：§15《通信协议（WebSocket / 群聊路由）》
- sidecar 生命周期与可选降级（含 gRPC 明文绑定边界）：§10《sidecar 自启唤醒》

---
id: 15
title: "通信协议（WebSocket / 群聊路由）"
verified: 2026-11-10
code: ["services/engine/src/api/ws/handler.ts", "services/engine/src/api/ws/validation.ts", "services/engine/src/conductor/conductor.ts", "services/engine/src/api/ws/session-handler.ts"]
---

# 通信协议（WebSocket / 群聊路由）

> 本文是 §15 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。

> 拆自 §1《系统总览与启动链》原 §5.1–§5.2（通信架构；原 §5.3 Intermind 只留一句指向 §6），2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用。
> 一句话边界：本文管「帧长什么样、谁推给谁、群聊怎么路由」；帧里的机制语义（为什么中断、交接书从哪来）见 §12《核心运行时（AgentWorker / ReAct / 换班移交）》，REST 端点合同见 §2《REST / WebSocket 接口合同》。

## 1. WebSocket 协议

### 1.1 路径

两条路径（均无 `/api/v1` 前缀）：

- `GET /ws/:agentId?sessionId=xxx` — 私聊（`handler.ts`，sessionId 缺省 `"default"`）
- `GET /ws/sessions/:sessionId` — 群聊/会话（`session-handler.ts`）

### 1.2 客户端 → 服务端

- `{ "text": "..." }` — 聊天消息（**无 type 字段**，最长 10000 字符）
- `turn.cancel` — 停止生成：中断本连接全部在途回合（群聊含本次投递的多个 Agent；排队 job 一并取消）。作用域按连接而非 agent，同 agent 多标签页互不波及
- `tool.approval` — 审批回执（`approvalId` / `approved` / `remember`；remember 对 `NO_REMEMBER_TOOLS` 五工具无效，见 §14《工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）》§3）
- 未知 type 帧静默忽略

`message` 监听在任何 `await`（握手鉴权 / 会话加载）之前同步注册：客户端 `onopen` 后立即发送的帧在初始化窗口内进入缓冲区，ready 后按到达顺序串行处理，不丢不重；握手鉴权失败时缓冲帧随 4401 关闭一并丢弃、不回放（私聊与群聊同口径）。

### 1.3 服务端 → 客户端

- `text.delta` / `thinking.delta` — 流式正文 / 推理
- `tool.call` / `tool.result` — 工具调用与执行结果
- `step.end` — ReAct 单步结束（每个 step 都发，tool_use 时循环继续）
- `turn.end` — 一轮生成结束（正常由 ReAct 循环退出后 runTurn 发出，异常/中断由 AgentWorker 补发；前端只在此复位「生成中」状态）。**中断结束时**附 `aborted: { reason }`，`TurnAbortReason` 五值现均可产出：`user` 用户停止/外部取消 / `watchdog` 心跳判停滞 / `stalled` 语义审查判打转 / `timeout` 计划步骤硬超时（`api/routes/plans.ts` 显式 `abort("timeout")`）/ `shutdown` 优雅关停（`bootstrap.ts` 关停时中断在途 turn）——后两者 2026-11-05 补上产出路径（审计 P1-7）。注：LLM 流空闲超时走异常路径（`StreamIdleTimeoutError`，不 abort 回合 signal），终帧不带 `aborted`——那是故障不是中断。正常结束不带该字段
- `handoff.update` — 换班移交状态变化（status / shift / maxShifts / bookMessageId? / reason?；仅私聊连接推送）
- `tool.approval_request` — 审批请求（60s 未回视为拒绝）
- `error` — 错误

### 1.4 握手校验

Origin 校验（`api/ws/validation.ts`，防 CSWSH；无 Origin 的非浏览器客户端放行，`NODE_ENV=e2e` 全放行）。token（`Sec-WebSocket-Protocol`）与 agent/session 资源校验见 §2「鉴权」/「WebSocket 协议」（close 4401 / 4001–4004）；本文只维护 Origin 白名单规则。

## 2. 群聊路由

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

> @ 仅对会话成员生效；同一 agent 重复 @ 只投一次；@ 未匹配任何成员时**不广播**，回 `{type:"error", error:"没有可回复的 Agent…"}`。
>
> 会话成员 id 一律按唯一集合处理（保序去重）：create/update 写入归一到唯一集合；历史脏数据中的重复成员在落盘、入队、广播三侧同样只算一次。
>
> 旧架构的"语义意图路由 / 随机兜底"未迁入新架构，不存在。

## 3. Intermind（人形间私信）

人形间私信是另一条独立通道（`send_private_message` 写信、唤醒/搭车感知回合、邮箱对称双写、REST 只读、热存储 200 条封顶），完整设计见 §6《Intermind 人形间私信》；本文只保留「它与私聊/群聊同为通信面、但不共用会话空间」这一层事实。

## 4. 相邻设计合同

- 帧背后的回合语义（`turn.end` 何时补发、交接书从哪来）：§12《核心运行时（AgentWorker / ReAct / 换班移交）》
- 审批与不可免问五工具：§14《工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）》
- REST 端点、鉴权口径与 `/ws/*` 的豁免范围：§2《REST / WebSocket 接口合同》
- Intermind 的会话空间与三防线：§6《Intermind 人形间私信》

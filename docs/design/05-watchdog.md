---
id: 5
title: "后台看护（心跳 + 语义审查）"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/plugins/watchdog/index.ts"]
supersedes: []
superseded_by: null
---

# 后台看护（Watchdog）：turn 级卡死检测与中断 实施前报告

> 本文是 §5 设计合同；原则与不变量见 `DESIGN.md`，当前数字见 `STATUS.md`，历史版本见 `docs/legacy/`。

> 日期：2026-11-01 | 状态：**P1–P4 全部实施完成**（见 §4.1–§4.5）
> **只想改参数**：看 [`../看门狗调参.md`](../status/看门狗调参.md)（参数总表、按症状查、生效确认）；本文讲的是为什么这么设计。
> 触发：`worker-registry.ts:18-21` 已登记「已知风险（设计取舍，登记不做）」，本文是对该条的风险复核与实施论证；方法参照 DeepSeek Harness《Super-agent 设计探索》§6（外部 Control Loop）。
> 定位：**不是**新增产品功能，是补一条可靠性回路——现有系统一旦遇到 provider 流悬挂，没有任何内部机制能自愈，只能运维重启。
> **阅读口径（2026-11-05 对账）**：§一–§三是实施前的现状核实与方案论证（保留原貌，缺口均已由 §4.1–§4.5 处置）；§四–§五是实现记录与验收；现行参数以 §4.4 / §4.5 与 [`../看门狗调参.md`](../status/看门狗调参.md) 为准。

---

## 一、当前情况（事实基线）

### 1.1 登记在案的风险（原文）

`services/engine/src/core/worker-registry.ts:18-21`：

> retire 对在途 turn 无超时、无 abort——waitForIdle 只等自然排空，若 provider 流永久挂起（HTTP 层无超时/流不结束），新 worker 永不创建，该 agent 全通道静默等待直到重启。不强杀的理由：热存储/话题不变量靠「只含完整 step」维持，半截 turn 的取消需要全链路 abort 语义（落盘、话题 tracker、终帧都要定义），代价大于收益；现状由运维重启兜底。若未来引入 turn 级 watchdog，需先定义 abort 的落盘与终帧语义再动这里。

本次核对确认该风险**仍然成立**，且实际暴露面比登记时更宽——见 1.3。

### 1.2 已有的三层保护（都在，但都不是看护）

| 保护 | 位置 | 管什么 | 管不到什么 |
|------|------|--------|-----------|
| ReAct 步数保险丝 | `reactMaxSteps`，缺省 100，clamp 1-500（缺省回落 `turn.ts:208`；clamp 在 `agent-worker.ts:46-70`） | 防无限空转 | 单步内挂死（步数不增长，保险丝永不触发） |
| 工具执行超时 | bash 30s（`bash.ts:8`）、run_command 1–600s（`run_command.ts:7`） | 防命令跑飞 | LLM 调用本身 |
| Provider 重试 | `provider/resilient.ts`：429/5xx/网络/超时分类重试 | 防偶发失败 | 永不返回的流（错误都没抛，重试无从谈起） |

三者共同的前提是「**会有结果返回**」。挂死场景下这个前提不成立，三层全部静默失效。

### 1.3 三个具体缺口（本次新核实）

> 本节是 P1–P4 实施前的事实基线（2026-11-01 侦察）。三处缺口后的处置：B → P1（§4.1）、C → P2（§4.2 / §4.3）；A 的 `waitForIdle` 10ms 轮询本身没有改，靠看护中断在途 turn 来解除，因此 `watchdog.enabled=false` 时 `retire()` 仍会永久等待（见 §五 验收第 2 条的边界）。

**缺口 A：`waitForIdle` 无超时，是形态上的死循环**

`agent-worker.ts:516-520`：

```
async waitForIdle(): Promise<void> {
  while (this.runningJob !== null || this.queue.length > 0) {
    await new Promise((r) => setTimeout(r, 10));
  }
}
```

10ms 轮询直到空闲。`worker-registry.ts:74` 的 `await retiring` 也在等这个 promise。turn 不结束 → 此循环永不退出 → `getOrCreate` 永久挂起 → 该 agent **全通道静默**（REST 写入、WS、scheduler、感知注入全部排在这一句后面）。

**缺口 B：超时语义是总时长，且 responses/anthropic 未配置时根本没有超时**

> 更正记录（2026-11-01 复核）：本报告初稿称「requestTimeout 未透传适配器」，**该结论有误**——初稿侦察时 grep 输出被截断，漏看了适配器侧。实际上 `requestTimeout` 是完整接线的：`plugins/llm/index.ts:78,119` → `protocols/index.ts:41,47,51,56,216` → 三个适配器 → `shared.ts:172`（全仓 39 处引用）。以下为复核后的准确结论。

真正的问题有两处：

1. **语义是总时长，对流式不友好。** 三条链路都按「整个请求的总耗时」计：
   - chat：`openai-compatible-chat.ts:36` 透传 OpenAI SDK 的 `timeout`；
   - responses / anthropic：`shared.ts:173` 的 `AbortSignal.timeout(...)`。
   
   流式场景下，长回答（长篇代码、长文）或 reasoning 模型的长思考阶段会整体超时被砍，而不是「卡住才砍」。

2. **未配置时，两条链路无任何超时。** `requestTimeout` 缺省为 `undefined`：
   - chat：回落 OpenAI SDK 缺省（10 分钟总超时）——**有兜底**；
   - responses / anthropic：`options.requestTimeout !== undefined` 才挂 signal，**不配置就完全裸奔**。
   
   而 DeepSeek flash 走 responses（DSML 根治方案），命中面不小。这是「挂死即永久阻塞」最直接的入口。

> **2026-11-01 已修复（P1）**：两处均已在 L0 层解决，见 §4.1。

**缺口 C：abort 只在步与步之间生效**

`turn.ts:306-308` 的 abort 检查在 `for` 循环顶部：

```
for (; step < maxSteps && !watermarkStop; step++) {
  if (input.signal?.aborted) throw new Error("aborted");
```

且 `input.signal` **没有传进 fetch**（fetch 只挂了 `AbortSignal.timeout`）。因此中断只能等到「当前步自然结束」，正在进行的 LLM 调用或工具执行不会被打断。

### 1.4 已有可复用的取消基础设施

不是从零开始——取消语义的骨架已存在：

- `HandoffResumeLoop` + `HandoffLoopRegistry` 的**仲裁面**：已实现「取消该 agent+session 维度全部连接的续跑 loop」（`DELETE /handoff/:id` 走这条路）；
- `chainId` 代际标记：跨连接防旧链复活；
- `AbortSignal` 已贯穿 `runTurn` 入参（只是没接到 fetch）。

---

## 二、关键前置：abort 语义必须先定义

代码注释说得很准：**代价不在检测，在于中断一个半截 turn**。以下四条必须在动手前定死，否则做出来就是数据污染源。

### 2.1 落盘：半截 step 直接丢弃，不变量不动

现有不变量：热存储只含**完整 step**（`turn.ts:386` `onStepAppended` 在每步末尾落盘）。

**决策：abort 时正在进行的 step 不落盘，已落盘的完整 step 原样保留。**

- 不引入「半截消息」这种新形态，`_compressed` / 归档 / reconcile 三条链路零改动；
- 代价：用户在界面上看到过流式输出的部分文字，历史里没有。这是**可接受的不对称**——流式气泡是瞬时视图，历史是既成事实。
- 前端契约：`turn.end` 帧需带中断标记，前端据此把气泡标为「已中断」而非「已完成」（见 2.3）。

### 2.2 话题 tracker：只跳过语义裁判，**不**切断入话题

> 实施修正（2026-11-01）：本条初稿写「abort 回合不参与话题生命周期（话题边界判定 / 话题关闭 / 压缩入队 / usedSkills 收集）」，**范围划错了**。复核发现 `agent-worker.ts` 的 catch 块已有一处 Minor-3 修复：异常 turn 已按 step 落盘的消息**必须**并入话题体系，否则会脱离话题——永不归档/压缩/索引，永久滞留热存储且每轮进上下文。中断路径同样落过完整 step，切断入话题等于把这个已修的坑重新挖开。

**最终实施**：中断回合保留 `onTurnAppended` / 话题关闭 / 压缩入队 / `usedSkills` 收集（与故障路径一致），**只跳过 `maybeRunTopicJudge`**。

理由：语义裁判（每攒 6 轮异步判一次话题边界）以「一次完整交互」为前提，把半截回合送进去只会得到误判，且白烧一次 LLM 调用。其余动作的对象都是**已落盘的完整消息**，与回合是否被中断无关。

### 2.3 终帧：`turn.end` 扩展中断原因

现帧 `turn.end` 语义是「ReAct 循环退出」。需区分正常退出与中断退出：

| 字段 | 取值 | 前端行为 |
|------|------|---------|
| `turn.end` | 现有（无中断字段） | 复位「生成中」，气泡转正常态 |
| `turn.end.aborted` | `{ reason: "watchdog" \| "timeout" \| "shutdown" \| "user" }` | 复位「生成中」，气泡标「已中断」并保留已显示文本 |

`reason` 分档是必要的——watchdog 中断与用户主动取消在排查时是完全不同的事故。

> **实现现状（2026-11-05 复核 + P1-7 修复）**：`TurnAbortReason` 五个值现**均可产出**——`user`（WS 停止生成）、`watchdog`（心跳判停滞）、`stalled`（语义审查判打转）、`timeout`（`api/routes/plans.ts` 计划步骤硬超时，显式 `abort("timeout")`）、`shutdown`（`bootstrap.ts` 关停时中断在途 turn）。**流空闲超时仍走异常路径**：以 `StreamIdleTimeoutError` 抛出、不 abort 回合 signal，终帧不带 `aborted`——那是故障而非中断，归因语义本就不同（`provider/types.ts:49`、`agent-worker.ts:269-284`、`provider/protocols/shared.ts:294`）。审计记录见 `docs/legacy/reviews/2026-11-05-logic-conflict-audit.md` P1-7。

### 2.4 与换班（handoff）的关系：**不写交接书**

水位撞顶的换班会产出 `[交接书]` 并自动续跑。**watchdog 中断不接管换班**：

- 撞顶是「上下文放不下」，任务本身健康，交接书有意义；
- 挂死是「链路故障」，此刻模型未必有产出能力，写交接书可能得到一份垃圾，反而污染下一棒；
- 且 handoff 控制面有自己的状态机（`pending→scheduled→running→…`），让 watchdog 掺进去会把两个故障域耦合起来。

**决策：watchdog 中断后 worker 回 idle，队列中的后续 job 照常处理。任务本身不自动续跑，由用户或 scheduler 决定。**（二期可评估「中断后自动重试一次」，本期不做。）

---

## 三、方案

### 3.1 目标与非目标

**目标**

1. provider 流挂死时，该 agent 能在有限时间内自行恢复，不需要重启进程；
2. 恢复过程不破坏「热存储只含完整 step」与话题快照两条不变量；
3. 故障可观测（日志 + 一个可查的接口）。

**非目标**

1. ~~**不做**文章 §6 那种「用模型判断 Worker 是否有实质进展、方向是否偏离」的语义审查~~ —— P4 已实施（§4.5），但**缺省关闭**：它是唯一会产生额外模型调用的层，属于用户显式买单的增强；
2. **不做**跨进程/跨设备的守护（本项目本地单机，无云端 counterpart）；
3. **不做**自动续跑（见 2.4）。

### 3.2 分层设计

```
L0 请求级：流空闲超时（最底层，先做）
   ↑ 每收到一个 chunk 重置计时器；N 秒无 chunk → abort 该次请求
L1 回合级：step 心跳（turn 每完成一步刷新 lastStepAt）
   ↑ 超阈值 → 判定 stalled → 触发 abort
L2 中断：按 §2 语义安全收尾
L3 语义审查（P4 已实施，缺省关闭；现称 L2）
```

> **实施后层号（2026-11-01）**：本文初稿把「中断」单列为 L2、语义审查列为 L3；落地后中断语义并入 P2（不是独立判据层），语义审查是现行的 **L2**——与 [`../看门狗调参.md`](../status/看门狗调参.md) 的 L0 流空闲 / L1 心跳 / L2 语义审查一致。下文沿用初稿层号叙述，读参数时以 L0/L1/L2 为准。

**L0 是本次最关键、也最容易做错的一层。**

不能用「总时长」：长回答（生成长文、大篇代码）与 reasoning 模型的长思考阶段天然会超过任何固定的总时长阈值，直接砍会误杀正常任务。正确的语义是**空闲超时**——发出请求后开始计时（覆盖连接与首字节），每收到一个 chunk 重置计时器，连续 N 秒无任何数据才判定挂死。

- 改造范围：`shared.ts` 的 `postJsonStream` 覆盖 responses + anthropic 两条链路（`AbortSignal.timeout` → `AbortController` + 可重置计时器）；chat 链路因走 OpenAI SDK，需单独处理（SDK 的 `timeout` 仍是总时长，空闲计时需在其外层做，并给 SDK 一个足够大的硬兜底）；
- 缺省值建议：**空闲 180s**（可配）——取 3 分钟是因为 reasoning 模型首 token 前的静默期可能很长，90s 有误杀风险；首字节超时单独设，建议 90s（**实施时未单独实现**：空闲计时从发请求即开始，天然覆盖连接与首字节，见 §3.3 表注）；
- 与 `resilient.ts` 的重试衔接：空闲超时归类为「不可重试」——已产出内容的流重试会造成重复输出，应直接上升为 turn 级中断。实现上需用一个独立的错误名（不复用 `TimeoutError`），避免被 `isNetworkError` 判成可重试；
- 配置入口：`ProviderConfig.requestTimeout` 现被三处当总时长用（含连接测试），切到空闲语义会改变既有行为，需决策（见 §6 开放问题 1）。

**L1 挂点**

- `turn.ts` 每步结束刷新心跳（与 `onStepAppended` 同一位置，零额外成本）；
- 扫描器：新增 `plugins/watchdog/`（第 23 个 Cordis 插件，符合现有 22 插件的组织方式，可整体摘除）；
- 扫描周期建议 30s，只遍历 `WorkerRegistry.all()`，不额外维护注册表。

**L2 挂点**

- 中断入口复用现有 `AbortSignal`（`runTurn` 已收 `input.signal`），但**必须把它接到 fetch**（缺口 C），否则中断仍然要等当前步自然结束；
- 收尾动作按 §2.1–2.4 执行。

### 3.3 阈值与配置

| 项 | 缺省 | 配置位置 | 说明 |
|---|---|---|---|
| L0 流空闲超时 | 180_000 | `ProviderConfig.requestTimeout`（provider 级）或环境变量 `CLOUDMIND_STREAM_IDLE_TIMEOUT_MS`（`0` 关闭） | 发出请求即开始计时、每收到一个 chunk 重置；首字节静默同样由它覆盖（`provider/protocols/shared.ts:155,215-229`） |
| `watchdog.stallThresholdMs` | 600_000 | `settings.watchdog` | 单 turn 无 step/工具进展多久判 stalled（L1） |
| `watchdog.scanIntervalMs` | 30_000 | `settings.watchdog` | 扫描周期（下限 5s） |
| `watchdog.enabled` | true | `settings.watchdog` | 总开关（缺省开——故障恢复不该要用户先发现） |
| `watchdog.semanticReview.enabled` | false | `settings.watchdog` | L2 语义审查总开关（P4；缺省关，见 §4.5） |
| `watchdog.semanticReview.afterMs` | `stallThresholdMs / 2` | `settings.watchdog` | 停滞多久后触发审查 |
| `watchdog.semanticReview.cooldownMs` | 120_000 | `settings.watchdog` | 同一 agent 两次审查的最小间隔 |

> 设计稿原表的 `watchdog.streamIdleTimeoutMs`（90s）与 `watchdog.firstByteTimeoutMs`（60s）**未实现**：P1 落地后 L0 复用 `ProviderConfig.requestTimeout`（语义改为空闲超时），缺省 180s，并且没有独立的首字节计时器——发请求即开始计时天然覆盖连接与首字节。L1/L2 参数全走 settings（与 `sidecarAutoStart` 同级），L0 走 provider 配置/环境变量。

### 3.4 观测

- 日志：`[watchdog] agent=<id> turn=<step> stalled <ms> → abort(reason)`，warn 级；
- 接口：`GET /system/watchdog` 返回当前存活 turn 的心跳快照（`agentId` / `stepCount` / `lastActivityAt` / `idleMs` / `thresholdMs` 等），便于排查「到底是挂了还是只是慢」；
- 审计：中断事件落 warn 日志（结构字段，不含对话内容），与既有审批审计同风格。

---

## 四、分期

| 期 | 内容 | 独立价值 | 前置 |
|---|---|---|---|
| **P1** ✅ | L0 流空闲超时：`postJsonStream` 改空闲语义 + 三协议缺省兜底 + chat 链路处理 | 单独就能堵住缺口 B（未配置即无超时 + 总时长误杀） | 无 |
| **P2** ✅ | §2 abort 语义四条落地（落盘/话题/终帧/handoff 关系）+ 外部 signal 贯通到 provider | 为任何中断能力打地基 | P1 |
| **P3** ✅ | L1 心跳扫描 + `plugins/watchdog` + `GET /system/watchdog` | 覆盖「有超时但每步都慢」的慢性卡死 | P2 |
| **P4** ✅ | L3 语义审查（模型判断是否偏离目标） | 覆盖「动着但没在推进」（缺省关闭，见 §4.5） | P3 |

**P1 可以单独先合。** 它不碰 abort 语义，只是把超时语义修正过来，风险最低、收益最直接。

### 4.1 P1 实施记录（2026-11-01 完成）

**改动**

| 文件 | 内容 |
|---|---|
| `provider/protocols/shared.ts` | 新增 `DEFAULT_STREAM_IDLE_TIMEOUT_MS`（180s）、`StreamIdleTimeoutError`、`resolveIdleTimeoutMs()`、`createIdleTimeout()`；`postJsonStream` 由 `AbortSignal.timeout` 改为 `AbortController` + 可重置计时器；`readSseData` 接收看护句柄，每次 `reader.read()` 后重置、抛错时映射为 `StreamIdleTimeoutError` |
| `provider/protocols/openai-compatible-chat.ts` | SDK `timeout` 固定为 `SDK_HARD_TIMEOUT_MS`（30 分钟硬兜底）；`chat()` 内建看护，`create(params, { signal })` + 每 chunk 重置；超时强制不可重试 |
| `tests/provider/protocols.test.ts` | 新增「流空闲超时」describe（3 例）：长回答不被总时长砍断 / 超时错误名与不可重试 / `resolveIdleTimeoutMs` 取值矩阵；既有「requestTimeout 超时中断」断言由可重试改为不可重试 |
| `tests/provider/resilient.test.ts` | SDK timeout 断言改为 `SDK_HARD_TIMEOUT_MS`（原断言 requestTimeout 值，语义已变） |

**关键取舍**

1. **错误名独立**：`StreamIdleTimeoutError` 不复用 `TimeoutError`，避免被 `isNetworkError` 判成可重试。
2. **缺省启用**：未配置时用 180s 而非「无限」。理由见 §1.3——「未配置即无超时」是缺陷不是特性。
3. **阈值取 180s 而非 90s**：reasoning 模型首 token 前静默期可能很长，90s 有误杀风险。
4. **chat 保留 SDK 总时长**：仅作 30 分钟硬兜底，防「数据一直来但永不结束」的畸形流；常规挂死由空闲超时先接管。

**验证**：`typecheck` 通过；`provider` 套件 84 例全绿（含新增 3 例）；`lint` 通过；engine 全量 1752 例中 1748 通过，4 例失败均在 `tests/sidecar/autostart.test.ts`——经 stash 对照确认为**既有失败**（原始代码同样 4 例失败），与本单无关。

**遗留**：`embedder.ts` 与 `image-gen.ts` 的 OpenAI 客户端未接超时看护，不在 P1 范围。**2026-11-05 复核**：`image-gen.ts` 的「非流式短请求、风险低」判断不成立——生成请求未传 `timeout` / `signal`，SDK 缺省 10 分钟叠加内置重试最坏约 30 分钟无兜底（见 §4.4-六、审计 P1-6）；`embedder.ts` 同样只传 `apiKey` / `baseURL`（`provider/embedder.ts:22`），本次未进一步评估其最坏时长。

### 4.2 P2 实施记录（2026-11-01 完成）

**侦察结论（先于实施，改变了方案形状）**

- `LLMProvider.chat(params)` 没有 signal 参数，`turn.ts` 的中断检查只在**步与步之间**（`step.ts:100` 是每个 event 后检查），而在途 fetch 完全不受控——中断延迟等于一次完整生成。
- 全仓 12 处 `new AbortController` 分布在 plans / blueprint / handoff / subagent / 工具内部，**WS 私聊路径一处都没有**。即：用户在界面上没有「停止生成」能力，`aborted.reason` 的 `"user"` 目前只能来自 plans/blueprint 的超时取消。
- `resilient.ts` 对「不可重试错误」的处理是**降级到备用 provider**。若照搬 P1 的「超时判不可重试」，用户取消会触发换模型重跑——语义荒谬，必须单独拦。

**改动**

| 文件 | 内容 |
|---|---|
| `provider/types.ts` | `LLMChatParams` 增 `signal?`（控制面通道）；`TurnEndEvent` 增可选 `aborted.reason`；新增 `TurnAbortReason` |
| `provider/protocols/shared.ts` | 新增 `TurnAbortedError`（name 独立、message 保留 "aborted" 关键词）、`isTurnAbortedError()`、`mergeSignals()`；`postJsonStream` 合并外部 signal 与空闲超时，错误映射按「外部取消 > 空闲超时 > 原样」排序 |
| `provider/protocols/openai-compatible-chat.ts` | 三个协议统一：合并 signal 传 SDK，catch 里优先判外部取消 |
| `provider/protocols/{openai-responses,anthropic-messages}.ts` | 透传 `params.signal` 到 `postJsonStream` |
| `provider/resilient.ts` | 首事件失败时若为取消错误**直接上抛**：不重试、不降级 |
| `core/react/step.ts` | `params` 带 signal；两处 `throw new Error("aborted")` → `TurnAbortedError` |
| `core/react/turn.ts` | 步边界 abort 抛 `TurnAbortedError`；`stepInput` 透传 `signal`（首版漏传，见 §4.3 断链修复） |
| `core/agent-worker.ts` | 新增 `resolveAbortReason()`（signal.reason 认不出时回落 `"user"`）；catch 块按中断/故障分流；终帧带 `aborted` |
| `apps/web/utils/managed-ws.ts` | `onTurnEnd` 增第二参数；仅在带 `aborted` 时才传，保持既有调用形状 |
| `apps/web/stores/chat.ts` + `composables/useChatRecords.ts` + `components/MessageBubble.vue` | 中断标记 `aborted` 透到气泡，显示「已中断」尾注（已显示文本不丢） |

**关键决策**

1. **signal 放进 `LLMChatParams` 而非加第二参数**：resilient / record-calls / ModelApiModeRouter 三层包装都原样透传 params，零改动；加第二参数要改 8 个实现。
2. **错误分三类而非两类**：`TurnAbortedError`（取消）≠ `StreamIdleTimeoutError`（空闲超时）≠ 网络错误。三者都不可重试，但只有取消**不可降级**。
3. **§2.2 范围修正**（见上）：保留入话题，只跳过语义裁判。
4. **前端只在有 `aborted` 时传第二参数**：正常结束帧形状与调用形状全部不变，老测试零改动。

**验证**

- engine：`provider` 86 例、`core` 280 例全绿（新增 4 例：外部取消立即中断、已 abort 不发请求、中断终帧 reason、无 reason 归 user）
- web：typecheck 通过，303 例全绿
- 全量：见 §4.3 汇总

**遗留**（两条均已在 §4.3 收尾）

- 用户侧取消入口缺失 → §4.3 已补
- 群聊气泡中断标记未消费 → §4.3 已补

### 4.3 P2 收尾（2026-11-01 完成）：停止生成入口 + 信号断链修复

#### 一、首版实施存在断链，P2 的「贯通到 fetch」当时并不成立

补「停止生成」时写的集成测试（`ws.test.ts` 的 `turn.cancel` 用例）超时，顺藤查出根因：

```
job.signal  ✅ agent-worker.ts:981 传给 runTurn
  → turn.input.signal  ✅
  → stepInput  ❌ 构造时漏了 signal 字段
  → step.input.signal  undefined
  → params.signal  undefined
  → provider 拿不到取消信号
```

`turn.ts` 只在**步与步之间**检查 `input.signal`，step 内部的 provider 请求全程裸奔。即用户在流式输出中途取消，仍会等当前步完整生成完才停。

**为什么 P2 的测试没抓到**：provider 层测试直接构造 `params` 调 `provider.chat()`，core 层测试覆盖的是步边界 abort——**没有一条测试穿过 turn → step → provider 的完整链路**。这也是本次补集成用例的直接理由。

修复：`stepInput` 增 `signal: input.signal`。修复后该用例从「超时」变为通过。

> 教训与 §1.3 的 `requestTimeout` 误判同源：**验证要覆盖真实调用链**，仅测单层会把「字段存在」误当成「链路贯通」。

#### 二、停止生成（用户侧入口）

| 层 | 改动 |
|---|---|
| `api/ws/handler.ts`（私聊） | 连接作用域 `inflight: Set<AbortController>`；`enqueue` 时建句柄、传 `signal`、`onDone` 释放；新增 `turn.cancel` 分支 abort 全部在途 job（`reason="user"`） |
| `api/ws/session-handler.ts`（群聊） | 同上。群聊一条消息并行投给多个 agent，**整批一起掐**——只掐一个，其余人形会继续在群里各说各话 |
| `components/MessageInput.vue` | 流式期间发送按钮换成「停止」（危险色，**不 disabled**——禁用的停止按钮等于没有停止）；新增 `stop` emit |
| `stores/chat.ts` | 新增 `stop()`：发 `turn.cancel`。**不本地复位 `isStreaming`**——交给引擎回的 `turn.end` 收尾，本地抢先复位会让界面显示「已完成」而 delta 还在到 |
| `pages/sessions/[id].vue`、`pages/hub.vue` | 各自 `onStop` / `onGroupStop`，透传到群聊连接 |
| `composables/useGroupChatStream.ts` | `closeSlot` 接受 `aborted`，补上 P2 遗留的群聊「已中断」标记（原先数据透传了但没人消费） |

**作用域决策**：取消按**连接**而非 agent。同一 agent 可能开多个标签页，A 页停止不该波及 B 页。排队 job 一并取消——只掐最新那条会误伤（排队的被跳过，真正在跑的反倒继续烧 token）。

**验证**：engine `api/ws.test.ts` 13 例全绿（新增 2 例：中断终帧 `reason="user"` 且不刷错误、空转 cancel 无副作用）；web `MessageInput` 6 例全绿（停止态可点、回车不误发、合成态不发）。

### 4.4 P3 实施记录（2026-11-01 完成）：心跳扫描 + 可观测面

这一层解决的是 L0 管不到的那类卡死：**每一步都刚好在空闲阈值内返回，二十步下来卡一小时**。L0 一次都不会触发，因为它的判据是「单次请求多久没数据」。L1 的判据换成「整个 turn 有没有实质进展」。

#### 一、心跳：什么才算「有进展」

`AgentWorker.getHeartbeat()` 暴露 `{ startedAt, lastActivityAt, stepCount, activeTool? }`，`lastActivityAt` 在 turn 开始时初始化为 `now`，之后由三个点刷新：

| 刷新点 | 为什么算进展 |
|---|---|
| 完成一个 step（`onStepAppended`） | 一轮真实交互走完，包括工具结果回灌后的续写 |
| 工具开始 | 一步之内可能只跑一个长工具，期间没有 step 边界 |
| 工具结束 | 同上，且标志阻塞解除 |

瞬态回合（蓝图等）也刷新——刻意放在 `job.ephemeral` 早退之前：瞬态回合卡死与私聊卡死是同一种故障，不该因为不落盘就失去看护。

#### 二、工具的合法长跑必须被排除，否则看护会误杀

这是 P3 最容易做错的地方。缺省停滞阈值 600s，而 `run_command` 的合法上限正好是 600s——**任何一次跑满的命令都会被判死**。所以：

- `Tool` 接口新增可选 `timeoutMs`：工具自报「我最多阻塞多久」；
- `ToolExecutionContext.onToolActivity(callId, tool | null)`：执行前后上报，worker 按 callId 记账；
- 判定阈值 = `max(stallThresholdMs, activeTool.timeoutMs + TOOL_GRACE_MS)`，宽限 60s 留给超时后的收尾（杀进程组、拼结果、落盘）。

**按 callId 记账而非单槽位**：一批工具调用是 `Promise.all` 并发跑的，单槽位会被后启动的覆盖——「一个 600s 的 run_command 在跑」这个事实会被同批一个 30s 的 bash 抹掉，然后按 30s 判死。取最大值而非最新值，保守方向才对。

**未声明 `timeoutMs` 的工具不享受放宽**：它没承诺过执行时长，看护没有依据放宽。已声明的有 `bash`（30s）、`run_command`（600s）、`web_search`（10s）、`dispatch_subagent` / `_batch`（前台 300s）、`generate_image`（120s，2026-11-05 P1-6 补：工具 `timeoutMs` 与 provider 层 `timeout` 共用 `IMAGE_GENERATE_TIMEOUT_MS`，`maxRetries` 归零）、MCP 包装（按 server 配置的 `callTimeoutMs`，缺省 60s）。其余 9 个内置工具是本地快操作，无需时限。

#### 三、中断入口：与用户取消共用一条 signal

`processQueue` 为每个 turn 建一只内部 `AbortController`，与 `job.signal` 经 `AbortSignal.any` 合并成 `turnSignal`。`abortCurrentTurn("watchdog")` 动的是内部那只，合并信号的 reason 取自先 abort 的一方，因此归因准确。

**这里修掉一个 P3 自身引入的 bug**：catch 块原本判 `job.signal?.aborted` 决定终帧带不带 `aborted.reason`。看门狗动的是内部 controller，`job.signal` 始终未 abort——结果是**中断确实发生了，但终帧不带原因**：前端把「被判卡死」显示成「正常说完」，日志里也看不出是看护干的。改为统一判 `turnSignal`。这个 bug 由 `agent-worker.test.ts` 的「turn 在跑时有心跳」用例抓出，没有它就会静默上线。

#### 四、插件与可观测面

| 文件 | 内容 |
|---|---|
| `plugins/watchdog/index.ts` | 新增第 23 个内部插件。`inject: ["agents", "config", "llm"]`；`ctx.effect` 挂定时器（`unref` 不阻进程退出、摘插件即停扫）；首轮扫描在挂载时立即发起 |
| `config/repository.ts` | `AppSettings.watchdog?`：`enabled` / `stallThresholdMs` / `scanIntervalMs`，全部可选，老配置无需迁移；P4 增 `semanticReview`（§4.5） |
| `api/routes/system.ts` | `GET /system/watchdog`：返回 `{ enabled, scanIntervalMs, stallThresholdMs, semanticReview, turns[] }`，每条含 `idleMs` 与**当前生效阈值**，一读就知道离判定还有多久 |
| `core/agent-worker.ts` | `getHeartbeat()`（返回副本，防外部改到 `lastActivityAt` 让看护静默失效）、`abortCurrentTurn()`、`agentId` 只读访问器、心跳生命周期 |
| `bootstrap.ts` | 挂载位在 agents 之后、http 之前 |

**为什么不让 http 插件 `inject: ["watchdog"]`**：cordis 对未 inject 的服务访问即抛，inject 后 http 会硬依赖本插件——摘掉 watchdog 会让 http 永远 PENDING、整个 engine 起不来，与「可整体摘除」的设计承诺相悖。改为 config 回调（`onProvide` / `getWatchdog`），摘除后 http 拿到 `undefined`，端点如实报告 `enabled: false` 而不是 404——404 会让调用方把「没装看护」误读成「接口不存在」。

**配置归一**：`stallThresholdMs` 传 0 / 负数 / NaN 一律回缺省（600s），绝不让一个非法值把看护关成「永不触发」；`scanIntervalMs` 钳在 5s 以上。

#### 五、验证

- `tests/core/agent-worker.test.ts`「看护心跳」5 例：空闲无心跳、运行中有心跳且中断后清空（终帧 `reason="watchdog"`）、工具期间登记自报上限、未声明也登记、并发取最长上限
- `tests/plugins/watchdog.test.ts` 8 例：超阈值中断、阈值内不动手、工具放宽生效、工具上限已过照常中断、`enabled=false` 不扫描、无在途 turn 不参与、快照字段与生效阈值、非法配置回缺省
- `tests/api/system-info.test.ts` +2 例：未装配时 `enabled=false`（非 404）、装配时透传快照

#### 六、边界与已知限制

- **abort 打不断正在执行的工具**：`ToolContext` 没有 signal，工具无法感知取消。看护中断后，长跑工具仍会跑到自己返回为止，`turn.end` 要等到那时。真正的兜底是工具自己的 `timeoutMs`——**有长跑可能的 6 个工具都已声明**：`bash`、`run_command`、`web_search`、`dispatch_subagent`、`dispatch_subagent_batch`、`generate_image`（120s；2026-11-05 P1-6 补齐：工具声明 `timeoutMs`，`provider/image-gen.ts` 同时给 `images.generate` 传 `timeout` 与 `maxRetries: 0`，两者共用 `IMAGE_GENERATE_TIMEOUT_MS`，最坏从 SDK 缺省的约 30 分钟压到 2 分钟）；MCP 包装按 server 的 `callTimeoutMs` 代报（缺省 60s）。其余 9 个内置工具是本地快操作，无需时限。看护的作用仍是「不再无限等」而非「立即掐断」；原始缺口记录见 `docs/legacy/reviews/2026-11-05-logic-conflict-audit.md` P1-6。
- 阈值是全局的，不按 agent 分别配置。

### 4.5 P4 实施记录（2026-11-01 完成）：语义审查

前两层都是「看有没有动」，这一层看「动了有没有用」——反复读同一个文件、来回改同一处、早就跑偏去做用户没要求的事，心跳一直在刷，P3 永远判不出来。

#### 一、触发设计：只在「值得问一句」的时候才花钱

语义审查会产生真实模型调用，所以三重节流，缺一不可：

| 闸 | 缺省 | 作用 |
|---|---|---|
| `semanticReview.enabled` | **false** | 总开关。与心跳扫描的「缺省开」**相反**——升级不该让用户的账单悄悄变厚 |
| `semanticReview.afterMs` | 停滞阈值的一半（300s） | 太早问会把正常长任务问烦，太晚问就失去「比硬杀更早发现」的意义 |
| `semanticReview.cooldownMs` | 120s | 同一 agent 两次审查的最小间隔。没有它，扫描周期一到就再审一次 |

另有两条不花钱的短路：**没有动作轨迹不审**（回合刚开始，还看不出在干什么）、**正在审查中不重复发起**。

#### 二、审查需要什么：目标是判据的核心

没有目标就无从判断「偏没偏题」。`TurnHeartbeat.trace` 因此带上：

- `goal`：触发本 turn 的**最后一条**用户消息（多轮里补充要求才是当前意图，首条可能早被替换），截断 600 字符；
- `steps`：最近 6 步的动作摘要（助手调用了什么工具 + 工具结果片段），只留最近的——堆得越长，信号越稀释。

摘要在 `onStepAppended` 里随心跳一起记，与 P3 同一个刷新点，零额外成本。

**prompt 里明写「慢不算问题」「不要因为步数多或耗时就判 STUCK」**：否则模型看到「7 步 / 5 分钟」就倾向判死，而这两项恰恰不是判据。

#### 三、二次确认：审查的几十秒里回合可能已经恢复了

这是最容易漏的一步。`judgeTurnProgress` 是一次真实模型调用，可能要 30 秒。这期间被审的回合完全可能又完成了几步——此时按审查结论中断，等于**杀掉一个刚刚恢复的回合**。

实现上：审查前记下 `baselineActivity = heartbeat.lastActivityAt`，结论回来后重新取心跳，若 `lastActivityAt` 前进了就放行（warn 记一笔「判 STUCK 但已有新进展」）。

#### 四、兜底方向：判不出来就放行

与话题裁判同一条纪律，但这里的代价更不对称——误杀意味着用户丢掉正在做的活，漏判只是多等一轮：

- 调用失败 / 超时（30s）/ 输出无法解析 → 一律 `progressing`；
- 没有可用模型 / agent 配置读不到 → 不审、放行；
- 审查自身抛错 → catch 住 warn，不影响被看护的回合。

判定解析取**首个**出现的 `PROGRESSING` / `STUCK`：模型常先给结论再复述两个选项，先出现的才是它的答案。

#### 五、中断归因：`stalled` 与 `watchdog` 分开

新增 `TurnAbortReason = "stalled"`。两者都归看护，但说的是不同的故障：

- `watchdog` —— 根本不动（心跳超时）；
- `stalled` —— 动着但没用（语义判定打转）。

排查时这个区分值钱：前者查网络/进程，后者查 prompt/工具反馈质量。前端只判 `aborted` 是否存在，无需改动。

#### 六、验证

- `tests/plugins/watchdog-judge.test.ts` 11 例：PROGRESSING / STUCK / 带解释的 STUCK / 两词并存取首个 / 无法解析放行 / 空输出放行 / 抛错放行 / 超时放行 / prompt 含目标与轨迹 / prompt 声明「慢不算问题」/ 无轨迹不编造
- `tests/plugins/watchdog.test.ts` +7 例：缺省关闭不烧调用、STUCK 触发 `reason="stalled"`、PROGRESSING 放行、审查期间有新进展放行、未到阈值不审、无轨迹不审、快照暴露配置
- `tests/core/agent-worker.test.ts` +3 例：目标取用户消息、多轮取最后一条、step 后轨迹追加摘要

#### 七、边界

- **判据只有 6 步摘要**：更远的上下文（用户前几轮补充的约束）看不到。回合本身不长时够用，超长回合可能需要扩窗——但扩窗就是加钱，得先有实测数据。
- **模型可能过度乐观**：倾向于判 PROGRESSING。这是刻意的方向——宁可漏判也不误杀。
- **审查结果不落盘**：只在日志里留一条 warn。要做「这个 agent 老在原地打转」的统计，得另起一份审计。

#### 八、收尾（2026-11-01）：两处漏网

**1. 工具自报时限内不该发起审查。** 硬阈值那条路径用 `max(停滞阈值, 工具上限 + 宽限)` 放宽了，语义审查分支却只判 `idleMs >= afterMs`。缺省参数下这就是个必现的坑：`afterMs` = 停滞阈值一半 = 300s，而 `run_command` 的合法上限恰好 600s——一次正常的五分钟构建会被送去审判，判 STUCK 就直接杀掉，还白烧一次模型调用。P3 已经论证过「工具的长跑必须排除」，P4 在另一条分支上把同一条纪律漏了。

修法是在审查分支补同一条守卫：`activeTool.timeoutMs` 存在且 `idleMs < timeoutMs + TOOL_GRACE_MS` 时跳过。守卫**只覆盖工具承诺的那段阻塞期**——自报 60s 却停滞 200s 仍照常审查，不能宽到放过真卡死。

**2. `PUT /config` 从未接受过 `watchdog`。** P3/P4 的配置一直只有「手改 `config.json`」一条路，而 API.md 当时写的「经 `settings.watchdog` 下发」是错的。现在补上顶层 `watchdog`：逐字段合并（缺席保持原值），`semanticReview` 单独一层嵌套合并（否则「先配冷却、后开开关」会把冷却悄悄打回缺省）。接口只校验**形状**，取值范围仍由插件归一——两处都做会出现「接口拒了但插件本来能救」和「接口存了但行为不同」两种失败面。

验证：`tests/plugins/watchdog.test.ts` +2（自报时限内不审不杀、时限已过照常审）、`tests/api/config.test.ts` +5（写入回读、逐字段合并、嵌套合并、非法形状忽略、越界值原样存下）。

---

## 五、验收标准

按项目「验收三件套 lint / typecheck / test 打底」+ 本单特有：

1. **挂死自愈**：mock provider 返回响应头后永不出 chunk → 断言在空闲阈值（`ProviderConfig.requestTimeout` 或 `CLOUDMIND_STREAM_IDLE_TIMEOUT_MS`，缺省 180s）后请求被 abort、抛 `StreamIdleTimeoutError`（不可重试）、worker 回 idle、队列中的后续 job 被处理。**注意**：流空闲超时不会产出 `aborted.reason`（见 §2.3 实现注），终帧不带 `aborted`；`aborted.reason="watchdog" / "stalled"` 只由看护心跳/语义审查产出；
2. **retire 不再永久挂（前提：看护开启）**：provider 挂死 + 触发 `retire()` → 断言看护在阈值后中断在途 turn、`waitForIdle` 排空、`getOrCreate` 返回新 worker（直接针对 `worker-registry.ts:18-21` 那条风险）。**边界**：`watchdog.enabled=false` 时 `retire()` 本身仍无超时/abort，会永久等待——registry 的登记风险未从根上消除；
3. **不误杀长回答**：正常流式生成持续 5 分钟、每 10s 一个 chunk → 断言**不**被中断（验证是空闲超时而非总时长）；
4. **不变量保持**：中断后热存储中不存在半截 step；`topic-state.json` 的开放话题与前一刻一致；
5. **终帧契约**：前端收到 `aborted` 后气泡标「已中断」且已显示文本不丢；
6. **总开关**：`watchdog.enabled=false` 时行为与现状**逐字节等价**（可回归验证）。

---

## 六、开放问题（需决策）

> **实施后回填（2026-11-05）**：本节是实施前的待决项，选择结果见 §4.1–§4.5。第 1 条按方案 A 落地（流式链路改为空闲语义、缺省 180s）；但连接测试仍把 `ProviderConfig.requestTimeout` 当**总时长**用（`api/routes/compute.ts:121`，未配置时 30s），字段双义没有完全消除——这是当前残留，本次只记录、不改代码。第 3 条已由 P3 的 `Tool.timeoutMs` + 宽限落地（§4.4）。

1. **`ProviderConfig.requestTimeout` 语义切换的兼容策略**：该字段现被三处当「总时长」用（chat 的 SDK `timeout`、responses/anthropic 的 `AbortSignal.timeout`、连接测试）。方案 A：字段语义改为**空闲超时**，连接测试另用固定总超时；方案 B：保留原语义，新增 `streamIdleTimeout` 字段，两者并存。**建议 A**——「请求超时」在流式场景的自然含义本就是「多久没响应」，且能顺带解决「未配置即无超时」的缺省问题，不必新增字段；代价是已配置该值的用户会感知到行为变化（从总时长变空闲），需在设置页加说明。B 更保守，但会留下两个近义字段，长期维护成本更高。
2. **空闲超时是否可重试**：建议不可重试（已产出的流重试会重复输出），但这意味着长文生成中途断流会整体失败。是否需要「从断点续写」能力？建议本期不做，登记待办。
3. **工具执行是否也纳入看护**：当前 bash 30s / run_command ≤600s 已有超时，但工具执行期间 turn 心跳同样不刷新。是否把「工具执行中」视为合法停滞（不 abort）？建议视为合法（工具自己有时限），但需在实现时显式排除，否则长命令会误触 L1。
4. **多连接场景**：同一 agent 可能同时有 WS 私聊 + 感知回合排队。中断时是否要区分「中断谁」？现有队列是 FIFO 单 in-flight，实际只有 runningJob 一个目标，但 `chainId` 代数校验需同步（沿用 handoff 仲裁面口径）。

---

## 七、待办（本期不做）

- ~~L3 语义审查~~（P4 已实施，缺省关闭，见 §4.5）；
- 中断后自动重试一次；
- 断流续写；
- 前端「后台任务状态」面板（与异步工具执行方案共用，见下）；
- 跨进程守护（无云端形态，不适用）。

---

## 八、与异步工具执行方案的关系

两份方案撞在同一片代码上，实施顺序有耦合：

- 看护（本文）需要把 `AbortSignal` **真正接到 fetch**；
- 异步工具执行（另一份）需要把长命令从 `await` 改成 `start()/stop()`，落点复用 `enqueueSystemNotice`。

**建议先做本文（P1+P2），再做异步工具。** 理由：异步工具会把「一个 turn 里存在后台执行中的东西」变成常态，若此时还没有可靠的中断语义，挂死面会扩大而不是缩小。看护先行，是异步工具的前置。

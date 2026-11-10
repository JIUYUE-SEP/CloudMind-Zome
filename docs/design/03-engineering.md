---
id: 3
title: "工程约定与开发流程"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["package.json", "scripts/verify-local.mjs", ".github/workflows/ci.yml", "tools/check-test-count.mjs"]
supersedes: []
superseded_by: null
---

# CloudMind-Zome 开发指南

> 本文是 §3 设计合同；原则与不变量见 `DESIGN.md`，当前数字见 `STATUS.md`，历史版本见 `docs/legacy/`。
> 2026-11-10 对账修正：启动链 23 插件清单补 `watchdog`；`topic-state.json` 损坏隔离改为"已修复"；Node 版本口径收窄为 22（更高版本指 STATUS 复现边界）；测试目录清单补 `tests/compute/`；§5.2 高级字段例外清单补四项并拆 `subagentNotify` 消费位；日志实现位置改指 `plugins/log/`；覆盖率目标标注"无门禁断言"；`code:` 增加 CI 与测试数门禁用例。

> 版本：2.3 | 日期：2026-11-10
> 面向开发者的快速上手和调试指南。

---

## 1. 环境准备

### 1.1 要求与技术栈

**运行要求**：
- Node 22（CI 与 `.nvmrc` 口径；更高版本见 `STATUS.md`「复现边界」——Node 25+ 无 corepack、Node 26 下 web 单测 31 例失败）
- Rust（版本见 `rust-toolchain.toml`，当前 1.88）+ protoc 27+——仅当要构建/运行可选的 sidecar（向量记忆）时需要

**技术栈**：
- 后端：Node.js 22 + Fastify 5
- 前端：Nuxt 3 + Vue 3 + Pinia + TypeScript
- 侧车：Rust `crates/zome-sidecar`（gRPC，可选运行）
- 包管理：pnpm workspace + Turborepo

### 1.2 安装依赖

```bash
pnpm install
```

> **node_modules 布局**：本机 `node_modules` 是 **hoisted** 历史安装态（`node_modules/.modules.yaml` 的 `nodeLinker: hoisted`）。仓库**未固化** `node-linker`（无 `.npmrc`，`pnpm-workspace.yaml` 也无相关字段），所以干净环境按 pnpm 默认（isolated）布局安装，是否与已验证的 hoisted 布局等价**尚未验证**。真要走 hoisted，请自行在本地加 `node-linker=hoisted` 后再装——本仓库不带该配置。
>
> 没有 corepack 时 pnpm 需外置：`npx pnpm@10.33.0 install`（版本以根 `package.json` 的 `packageManager` 为准）。

### 1.3 启动开发环境

```bash
# Web 模式（同时启动 engine + web）
pnpm dev
```

服务启动后：
- 前端：`http://localhost:3000`
- 后端 API：`http://127.0.0.1:8848`（Swagger UI：`http://127.0.0.1:8848/docs`——同属 REST 全局 Bearer 鉴权，浏览器直开会 401；带 token 访问见下）
- WebSocket：`ws://127.0.0.1:8848/ws/:agentId?sessionId=xxx`

带 token 访问 `/docs`（任选一种外壳；Windows 默认 PowerShell）：

```bash
# bash / zsh
TOKEN=$(cat ~/.cloudmind-zome/auth-token)
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8848/docs
```

```powershell
# PowerShell（数据目录被 CLOUDMIND_DATA_DIR 覆盖时，把路径换成 $env:CLOUDMIND_DATA_DIR\auth-token）
$Token = (Get-Content "$env:USERPROFILE\.cloudmind-zome\auth-token" -Raw).Trim()
Invoke-WebRequest -Uri http://127.0.0.1:8848/docs -Headers @{ Authorization = "Bearer $Token" } |
  Select-Object StatusCode
```

> sidecar **不是必需的**：没有它向量记忆会静默降级，其余功能正常。需要语义检索时手动 `cargo run --manifest-path crates/zome-sidecar/Cargo.toml` 启动。

> **Web 开发模式 engine 鉴权零配置**：nuxt dev server 读取 engine 数据目录的 `auth-token` 文件（`CLOUDMIND_DATA_DIR`，缺省 `~/.cloudmind-zome`），经 `/api/engine-token` 在运行时下发给浏览器，无需手动配置。`NUXT_PUBLIC_ENGINE_TOKEN` 或 `localStorage["cloudmind.engineToken"]` 仍是更高优先级的显式覆盖（仅开发需要时使用）；该自动通道只存在于本地开发（localhost），生产/静态构建不暴露 token。

### 1.4 环境变量

**引擎核心**（`services/engine`）

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `CLOUDMIND_DATA_DIR` | 运行时数据目录（配置、Agent 数据、auth-token） | `~/.cloudmind-zome`；sidecar 若运行则由其解析并注入 engine |
| `CLOUDMIND_MASTER_KEY` | 用于加密 API Key 的主密钥；若未设置则自动生成 `.master-key` | 自动生成 |
| `CLOUDMIND_AUTH_TOKEN` | REST / WS 鉴权 token，优先级高于 token 文件（测试与 e2e 注入用） | 读 `DATA_DIR/auth-token`，缺失即随机生成并落盘（0600，重启复用） |
| `PORT` | engine HTTP 监听端口 | `8848` |
| `ZOME_LOG_LEVEL` | engine 业务日志级别（pino；逐条诊断在 debug 级） | `info` |
| `CLOUDMIND_ALLOWED_ORIGINS` | CORS / WS Origin 白名单，多个用英文逗号分隔 | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:1420` |
| `CLOUDMIND_STREAM_IDLE_TIMEOUT_MS` | LLM **流空闲超时**（ms）：每收到一个 SSE 块重置，连续静默超阈值才中断；`0` 显式关闭。三协议统一 | `180000` |
| `ZOME_STARTUP_RECONCILE` | 启动对账（补归档热存储孤儿消息与未压缩 pending 段）；`false` 关闭 | `true` |
| `ZOME_BUILTIN_SKILLS_DIR` | 内置 skill 目录（`packages/skills`）显式指认——生产包内向上查找不命中时用；目录不存在则 warn 并回落向上查找 | cwd 向上 6 级找 `packages/skills` |
| `ZOME_PLAN_STEP_TIMEOUT_MS` | Plan 单步硬超时（ms）：防 provider 流挂起导致运行锁永久 409；非正整数回落缺省 | `300000` |
| `NODE_ENV` | 设为 `e2e` 时使用 Mock provider、CORS/WS Origin 全放行 | — |

**sidecar（可选组件，Rust 侧）**

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `ZOME_SIDECAR_ADDR` | sidecar gRPC 地址 | `127.0.0.1:50051` |
| `ZOME_SIDECAR_BIN` | sidecar 二进制显式指认（五档发现序最优先档） | 仓内 release → debug → PATH → `cargo run` 兜底 |
| `ZOME_PROTO_PATH` | zome.proto 路径覆盖 | 向上找 `crates/zome-sidecar/proto/zome.proto` |
| `PROTOC` | protoc 可执行文件路径（`pnpm verify` 的 cargo 构建用） | 回退仓内 `workspace/tools/protoc/bin`，再回退 PATH |

sidecar 进程自身另有：`ZOME_NODE_PATH`、`ZOME_ENGINE_ENTRY`（`ZOME_MASTER_KEY` 为历史变量：2026-07-24 随 sidecar 加密面移除，现行无消费方）。

**前端与测试**

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `ENGINE_URL` | web 侧 engine 地址（`apps/web/nuxt.config.ts` runtimeConfig，构建期注入） | `http://127.0.0.1:8848` |
| `ENGINE_TOKEN` / `NUXT_PUBLIC_ENGINE_TOKEN` | web 侧显式覆盖 engine token（构建期 `ENGINE_TOKEN`，运行期 `NUXT_PUBLIC_ENGINE_TOKEN`，同一个 `runtimeConfig.public.engineToken`） | 空——走 nitro `/api/engine-token` 运行时下发，无需配置 |

---

## 2. 项目结构速查

### 2.1 后端关键文件

| 文件 | 职责 |
|------|------|
| `services/engine/src/api/server.ts` | Fastify 实例、CORS/WS/Swagger、路由注册 |
| `services/engine/src/api/ws/handler.ts` | 私聊 WebSocket 处理 |
| `services/engine/src/api/ws/session-handler.ts` | 群聊/会话 WebSocket 处理 |
| `services/engine/src/api/ws/validation.ts` | Origin 校验、输入清洗、审批免问名单 |
| `services/engine/src/core/agent-worker.ts` | AgentWorker 核心：队列 + runTurn 编排 |
| `services/engine/src/core/pipeline-factory.ts` | 按 Agent 配置创建 ContextPipeline |
| `services/engine/src/core/react/turn.ts` | ReAct 轮循环（接入 ContextPipeline） |
| `services/engine/src/core/react/step.ts` | ReAct 单步执行 |
| `services/engine/src/context/pipeline.ts` | L1–L6 组装 + 降级主循环 |
| `services/engine/src/context/semantic.ts` | L4 语义检索器（去重/归档排除/时间衰减打分） |
| `services/engine/src/context/token-counter.ts` | tiktoken（cl100k）token 计数 |
| `services/engine/src/memory/topic/*.ts` | 话题检测/跟踪/压缩/落盘/后台队列（Phase 2） |
| `services/engine/src/memory/repositories/*.ts` | per-Agent JSON/JSONL 仓库（含归档） |
| `services/engine/src/memory/indexer.ts` | 向量索引（embed + sidecar gRPC；距离→相似度换算出口） |
| `services/engine/src/plugins/tools/index.ts` | 工具注册表面 `ctx.tools`（内置清单 + MCP 合并、`forAgent` 装配、外部工具注册） |
| `services/engine/src/scheduler/scheduler.ts` | 定时任务轮询循环 |
| `services/engine/src/blueprint/engine.ts` | 蓝图工作流执行 |

### 2.2 前端关键文件

| 文件 | 职责 |
|------|------|
| `apps/web/stores/agents.ts` | Agent 列表、创建、编辑 |
| `apps/web/stores/chat.ts` | 聊天消息、流式、审批状态 |
| `apps/web/stores/user-profile.ts` | 用户档案（纯 localStorage） |
| `apps/web/stores/self-image.ts` | 心智侧写（纯 localStorage） |
| `apps/web/composables/useEngineClient.ts` | Engine API / WebSocket 封装 |
| `apps/web/composables/useChatRecords.ts` | 消息记录 → 展示消息转换 |
| `apps/web/components/ChatView.vue` | 私聊组件 |
| `apps/web/components/GroupChatView.vue` | 群聊组件 |
| `apps/web/pages/agents/index.vue` | Agent 列表页（`/agents`） |
| `apps/web/pages/agents/new.vue` | Agent 新建页（`/agents/new`，表单空白） |
| `apps/web/pages/agents/[id]/edit.vue` | Agent 编辑页（`/agents/:id/edit`） |
| `apps/web/components/agent-edit/AgentEditor.vue` | 新建/编辑共享的表单编辑器（6 个 Tab 子组件） |

### 2.3 目录结构说明

```
CloudMind-Zome/
├── apps/
│   └── web/                  # Nuxt 3 前端
│       ├── components/       # Vue 组件（自动导入）
│       ├── pages/            # 文件路由
│       ├── stores/           # Pinia 状态
│       └── composables/      # 组合式函数
├── services/
│   └── engine/               # Node.js 核心引擎
│       ├── src/api/          # Fastify REST + WebSocket
│       ├── src/bootstrap.ts  # 启动入口 + 薄组合根（P9 收官 + 第二阶段：23 插件挂载 → engine/ready → http.listen → 关停钩）
│       ├── src/plugins/      # Cordis 内部插件（P0–P9 + 第二阶段：log/config/llm/tools/skills/memory/mind/pipeline/compute/agents/conductor/blueprint/handoff/scheduler/plans/intermind/subagents/perception/invariants/sidecar/http/external/watchdog）
│       ├── src/config/       # 配置、路径、加密
│       ├── src/context/      # ContextPipeline
│       ├── src/core/         # AgentWorker、ReActLoop
│       ├── src/conductor/    # 群聊编排
│       ├── src/handoff/      # 换班移交控制面（实例由 plugins/handoff 持有）
│       ├── src/intermind/    # 人形间私信服务（实例由 plugins/intermind 持有）
│       ├── src/memory/       # per-Agent 文档存储 Repository
│       ├── src/tools/        # 工具注册 + builtin/ 内置工具 + mcp/ MCP 包装
│       ├── src/provider/     # LLM / Embedder / ImageGen Provider
│       ├── src/scheduler/    # 定时任务
│       ├── src/blueprint/    # 蓝图工作流
│       ├── src/plan/         # PlanManager（内存 Map + plans.jsonl 持久化，重启 running 回退 pending）
│       ├── src/subagent/     # Subagent 派发（delegate/puppet）+ 任务持久化 + swarm 调度 + 终态通知
│       ├── src/skills/       # SKILL.md 加载 + 技能服务（工具化承载）
│       └── src/sidecar/      # sidecar gRPC 客户端
├── crates/
│   └── zome-sidecar/         # Rust 性能侧车
├── packages/
│   ├── shared/               # 前后端共享类型
│   └── skills/               # 内置 Skill（core/SKILL.md）
└── docs/                     # 项目文档
```

---

## 3. 启动流程详解

```
pnpm dev
  │
  ├── turborepo 并行/串行调度
  │
  ├── services/engine/src/bootstrap.ts（薄组合根，P9 收官 + 第二阶段）
  │   ├── 挂载 23 个 Cordis 插件（log/config/llm/tools/skills/memory/mind/
  │   │   pipeline/compute/agents/conductor/blueprint/handoff/scheduler/plans/
  │   │   intermind/subagents/perception/invariants/sidecar/watchdog/http/external）
  │   ├── assertServices 启动断言（缺服务即炸，不带病进运行时）
  │   ├── serial("engine/ready")：启动对账（memory 插件）→ scheduler.start()
  │   ├── http.listen()：ApiContext 适配装配 + Fastify 路由 + 127.0.0.1:8848
  │   ├── sidecar 自启唤醒（可选，`settings.sidecarAutoStart` 默认关）：fire-and-forget
  │   │   拉起——纳用短路 / 五档二进制发现序（ZOME_SIDECAR_BIN→仓内 release→debug→
  │   │   PATH→cargo run）/ 全灭 warn 降级不炸启动；探活复用 root.sidecar 同实例
  │   └── 注册优雅关停钩（stop → drain → 子 fiber dispose → sidecar 两段式终止）
  │
  └── apps/web
      └── nuxt dev → http://localhost:3000
```

可选 sidecar（向量记忆）——手动运行（合法路径，自启纳用短路不冲突）：

```
cargo run --manifest-path crates/zome-sidecar/Cargo.toml
  └── gRPC :50051（HNSW 向量索引；其 supervisor 守护 engine 的能力保留，
      2026-08-26 起 engine 侧可选自启唤醒——见上方启动链）
```

---

## 4. 调试技巧

### 4.1 查看日志

- engine 业务日志经 `src/logger.ts`（re-export shim）统一取用；pino 实例在 `plugins/log/logger.ts`、内存环形缓冲在 `plugins/log/log-buffer.ts`，stdout + 环形缓冲多流，可通过 `GET /logs` 或前端 LogPanel 查看；级别由 `ZOME_LOG_LEVEL` 控制（默认 info，逐条诊断在 debug 级）
- 关键日志标记：
  - `[worker] 创建 worker` / `[worker] 配置变更：退役旧 worker` — worker 生命周期（WorkerRegistry）
  - `[reconcile] agent=...` — 启动对账（补归档/补压缩）
  - `[topic] ...` — 话题压缩/状态落盘类 warn
  - `scheduler tick failed` — 调度轮询错误（带节流计数）

### 4.2 查看 WebSocket 流量

浏览器 DevTools → Network → WS → 选择 `ws://127.0.0.1:8848/ws/...`

常见帧：
- 发送 `{ "text": "..." }` → 收到 `text.delta` / `thinking.delta` / `tool.call` / `tool.result` / `step.end`
- 审批：`tool.approval_request` → 回复 `tool.approval`

### 4.3 检查 per-Agent 存储

```bash
# 数据目录默认 ~/.cloudmind-zome（sidecar 若运行则为其解析的统一目录）
ls ~/.cloudmind-zome/agents
# 每个 Agent 对应一个目录，内含 agent.json、messages.jsonl、memories.jsonl 等
```

```powershell
# PowerShell 等价
Get-ChildItem "$env:USERPROFILE\.cloudmind-zome\agents"
```

### 4.4 DSML 探针：实测协议族工具调用率

`scripts/dsml-probe.mts`（631d09f 留档、8c3de97 更新）：复用 engine 的 provider 配置（`ConfigRepository` 读首条 provider）+ `OpenAIResponsesProvider` 适配器，带 recall 工具定义对 `deepseek-v4-flash` 连打 10 次流式调用，统计「标准 tool.call / DSML 文本 / 两者皆无」的分布（dsml-probe.mts:5-12,42-62）。历史构造模拟真机长上下文——15 轮对话 + 工具调用交互约 4K tokens（dsml-probe.mts:25-41）。

```bash
pnpm --filter @cloudmind/engine exec tsx ../../scripts/dsml-probe.mts
```

> 探针直连真实上游（有计费），不经 worker / record-calls，不落 llm_calls。切换协议族对比时改文件顶部 import 的适配器即可（当前固定 Responses，dsml-probe.mts:3,12）。实证结论见 commit 8c3de97：DeepSeek `/responses` 端点 10/10 结构化工具调用零 DSML——这正是 per-model apiMode（flash 走 responses）的依据。

---

## 5. 常见开发任务

### 5.1 添加新工具

1. 在 `services/engine/src/tools/builtin/` 下创建新文件
2. 实现 `Tool` 对象（定义名称、描述、Zod schema、execute 函数）
3. 在 `services/engine/src/tools/builtin/index.ts` 注册到内置工具列表

示例：
```typescript
import type { Tool, ToolContext, ToolResult } from "../types.js";
import { z } from "zod";

const parameters = z.object({ param: z.string() });

export const myTool: Tool = {
  name: "my_tool",
  description: "...",
  parameters,
  accesses: [{ resource: "file", action: "read" }], // resource: file | network | process | memory
  async execute(ctx: ToolContext, args: unknown): Promise<ToolResult> {
    const { param } = args as { param: string };
    return { success: true, output: `Result: ${param}` };
  },
};
```

> 写类/危险工具加 `requiresApproval: true`：交互式会话中需人工确认，无审批通道的调用方（定时任务、蓝图、subagent）会被自动拒绝。

### 5.2 修改 Agent 配置字段

Agent 类型在 `packages/shared/src/index.ts`（`AgentConfig`）。新增字段后：

1. 在相关 repository 中处理序列化/反序列化
2. 在 `apps/web/components/agent-edit/*.vue`（编辑器为 `AgentEditor.vue`）中添加对应 UI
3. 更新测试

> 例外：引擎侧消费的高级字段可不加 UI——`compressionModel` / `topicDetectionWindowMinutes` / `topicMessageThreshold` / `semanticSearchEnabled` / `semanticTopK` / `semanticMinScore` / `topicBoundaryModel` / `twoPassCompression` / `trustAllTools` 目前仅在装配层 `services/engine/src/plugins/agents/index.ts` 逐项透传（判空，同 `maxContextTokens` 模式；`bootstrap.ts` 是薄组合根，不做字段映射），经 REST 直接写入 agent.json 生效。`subagentNotify` 例外：它不经装配层透传，由 `services/engine/src/subagent/notify.ts` 读 agent 配置决定是否注入终态通知。改 shared 后记得 `pnpm --filter @cloudmind/shared build`（engine/web 引用的是 dist）。

### 5.3 ContextPipeline 与话题压缩

- 管线本体：`services/engine/src/context/`（`pipeline.ts` 组装循环、`layers.ts` 层定义、`downgrade.ts` 降级步骤、`assembler.ts` 渲染、`semantic.ts` L4 检索器）
- 话题压缩：`services/engine/src/memory/topic/`（`detector.ts` 边界检测、`tracker.ts` 话题跟踪、`compressor.ts` LLM 压缩、`store.ts` `_compressed/` 读写、`queue.ts` 后台队列）
- 启动对账：`services/engine/src/memory/reconcile.ts`（engine 启动时补归档"压缩档已写但归档未完成"的孤儿消息，`ZOME_STARTUP_RECONCILE=false` 关闭）
- 接线点：`services/engine/src/core/agent-worker.ts`（processQueue 内的检测/注入/归档触发）
- 新增/调整降级步骤：改 `downgrade.ts` 的步骤数组（顺序即 L5 → L4 → L6-ext → L3），并补 `tests/context/downgrade.test.ts` 的序列断言
- 相关测试：`tests/context/`（管线/检索）、`tests/topic/`（检测/压缩/落盘）、`tests/core/agent-worker.test.ts`（集成）

> 注意 score 语义：sidecar 返回**距离**（1-cosine），相似度换算统一在 `MemoryIndexer.search` 出口，下游不要直接消费 sidecar 原始 score。

### 5.4 修改 ReAct 循环

- `services/engine/src/core/react/turn.ts` — `runTurn()` 主入口（每轮先 `ContextPipeline.assemble`）
- `services/engine/src/core/react/step.ts` — 单步执行

修改后需验证：
- 私聊正常输出
- 工具调用正常返回
- 循环能正确终止
- 超预算时降级路径正确（`services/engine/tests/context/`）

### 5.5 新增 API 端点

1. 在 `services/engine/src/api/routes/` 下创建或修改路由文件。
2. 使用 Fastify 的 `schema` 选项添加 `summary` 和 `tags`，Swagger 会自动收录。
3. 在 `services/engine/src/api/server.ts` 中调用 `registerXxxRoutes(app, context)`。
4. 在 `services/engine/tests/api/` 添加对应集成测试。

示例：

```typescript
// services/engine/src/api/routes/example.ts
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";

export async function registerExampleRoutes(app: FastifyInstance, context: ApiContext) {
  app.get("/example", {
    schema: { summary: "Example endpoint", tags: ["example"], response: { 200: { type: "object" } } },
  }, async () => {
    return { ok: true };
  });
}
```

### 5.6 新增组件

1. 在 `apps/web/components/` 创建 `.vue` 组件。
2. 在页面中直接按名称使用（Nuxt 自动导入）。
3. 在 `apps/web/tests/components/` 添加测试，使用 `@nuxt/test-utils` 或 `@vue/test-utils`。

### 5.7 开发外部插件（器官）

> 迁移第二阶段（E1–E3）：外部插件发现由器官清单驱动。插件本体是**纯 JS ESM**，无需构建。

**居住地与清单**：

```
DATA_DIR/
├── plugins.json                 # 全局器官清单（缺失=无外部全局插件）
├── plugins/<name>/index.mjs     # 插件本体（目录名 = 插件名）
└── agents/<id>/plugins.yml      # per-agent 器官清单（与 SOUL.md 同级）
```

```jsonc
// plugins.json（enabled 缺省 true、config 缺省 {}；加载以清单为准，目录未登记不挂载）
{ "plugins": { "hello": { "enabled": true, "config": { "greeting": "你好" } } } }
```

```yaml
# agents/<id>/plugins.yml（per-agent 挂载时 config 额外注入 agentId）
plugins:
  hello:
    enabled: true
    config:
      greeting: 你好
```

**插件四件套**（与内部插件同构；完整示例见 `docs/examples/plugins/hello/index.mjs`）：

```js
export const name = "hello";        // 必须与目录名一致
export const inject = ["tools"];    // 依赖的内部服务；不存在则停 PENDING 不激活（启动日志 warn 列出）。
                                    // 注意：访问 ctx.<service> 前必须写进 inject，否则属性访问即抛错
export function apply(ctx, config) {
  ctx.on("engine/ready", () => { /* 启动就绪（serial） */ });
  ctx.on("perception/inject", async (payload, next) => next()); // waterfall 中间件
  ctx.tools?.registerExternal("hello", { name: "greet", accesses: [], /* ... */ }); // ext__hello__greet
}
```

**可监听的事件缝**：`engine/ready`、`perception/inject`（waterfall）、`llm/request`（waterfall）、`turn/step`、`turn/end`、`memory/archived`、`tool/approval`。serial 监听会被逐个 await（耗时计入热路径），返回值非 null 会 bail 截断后续监听——保持轻量、勿返回值。事件载荷形状见各声明处（`plugins/agents/index.ts`、`plugins/perception/index.ts`、`plugins/memory/index.ts`）。

**外部工具注册**：`ctx.tools.registerExternal(pluginName, tool)`——限定名 `ext__<plugin>__<tool>`；`parameters` 接受 JSON Schema（自动转换）或 zod schema；`accesses` 资源访问声明（缺省按 `[]` 归一，调度器并发分组用）；`requiresApproval` 缺省从严（=true），显式 `false` 声明只读免审批；agent 的 `tools` 白名单写限定名全名才启用；`ext__` 前缀一律禁「本会话免问」。同一插件被全局与 per-agent 同时启用时会挂载多次，第二次起同名工具注册撞名 warn 跳过（首次生效），属预期。

**管理面**（2026-08-21 M1/M2）：设置页「外部插件」节可看清单并管理——全局启用/禁用/登记/config 编辑（写 `plugins.json`）、按 Agent 启用/禁用（写 `agents/<id>/plugins.yml`）；对应 REST `GET/PUT /plugins/manifest[/:name]` 与 `GET/PUT /agents/:id/plugins/manifest[/:name]`（见 §2《REST / WebSocket 接口合同》）。**变更重启 engine 生效（无热重载）**；YAML 回写会重写排版并丢弃手写注释（语义保留）。

**纪律与信任模型**：

- 用户自装代码、进程内全权限（类 Obsidian 社区插件），无沙箱——只装自己信任的插件。
- 无热重载：清单或插件代码变更须重启 engine 生效；新建 agent 的外部插件同样重启生效。
- 单插件加载失败（无入口/缺 apply/名称不符/apply 抛错/inject 未就位）只 warn 跳过，不影响启动与其余插件；`ctx.external`（loaded/skipped/perAgent）可查加载结果。

---

## 6. 测试

```bash
# 运行所有测试
pnpm test

# 单独运行
pnpm --filter @cloudmind/engine test
pnpm --filter @cloudmind/web test

# 覆盖率报告
pnpm test:coverage

# 测试数门禁（STATUS.md 声明 ↔ 最近一次测试运行写出的 JSON 报告）
pnpm check:test-count

# Benchmark
pnpm bench
```

测试规模以 [`STATUS.md`](../../STATUS.md)「质量现状」为唯一维护点（含实测日期与已知 flaky 记录），本处不复写数字。文件数可随时自数：

```bash
# 默认套件口径：*.smoke.test.ts 不在内（它们起真实 sidecar 二进制，成本高，走 test:sidecar）
find services/engine/tests -name '*.test.ts' -not -name '*.smoke.test.ts' | wc -l
find apps/web/tests -name '*.test.ts' | wc -l
ls tests/e2e/*.spec.ts | wc -l
```

```powershell
# PowerShell 等价（Windows 是实际运行环境）
(Get-ChildItem services\engine\tests -Recurse -Filter *.test.ts |
  Where-Object Name -notlike '*.smoke.test.ts').Count
(Get-ChildItem apps\web\tests -Recurse -Filter *.test.ts).Count
(Get-ChildItem tests\e2e -Filter *.spec.ts).Count
```

`pnpm --filter @cloudmind/engine test:sidecar` 才跑 smoke 档（cargo build + `vitest.smoke.config.ts`）。

**测试数门禁 `pnpm check:test-count`**（`tools/check-test-count.mjs`）：只认测试运行器自己产出的 JSON 报告，不数字面 `test(`（`it.each` 展开与条件跳过会让字面计数失真）。数据流：

- engine / web 的 `test`（及 engine `test:coverage`）脚本已带 `--reporter=json --outputFile=../../.tmp/test-results-{engine,web}.json`，跑完测试即有报告；
- 门禁读报告核对 `STATUS.md` 声明的「文件数 / 用例数」，并用 `playwright test --list --reporter=json` 现场核对 e2e 例数（不启动服务/浏览器）；
- sidecar 的 cargo 用例数默认 SKIP（本机可能无 Rust），`node tools/check-test-count.mjs --with-cargo` 才现场 `cargo test -- --list` 核对；
- 缺报告（没跑过测试）或数字对不上 → 失败；测试文件比报告新 → 告警「报告可能过期」。报告写在 `.tmp/`（已 gitignore，不入库）。
- 门禁只核对**规模**，通过率由 `pnpm test` 本身把关；已接入 `pnpm verify` 与 CI 的 `windows-test` job（该 job 跑 engine + web 两包测试并产出报告；ubuntu job 只跑 engine 覆盖率，故不接本门禁）。

当前测试覆盖：
- `services/engine/tests/api/` — REST / WebSocket API
- `services/engine/tests/core/` — ReAct 循环、AgentWorker、WorkerRegistry
- `services/engine/tests/context/` — ContextPipeline 组装与降级
- `services/engine/tests/memory/` — document-store、repositories、indexer、reconcile
- `services/engine/tests/topic/` — 话题检测/压缩/落盘/状态
- `services/engine/tests/mind/` — SOUL/MIND 加载、检索、经验沉淀
- `services/engine/tests/tools/` — 内置工具 + MCP + 外部工具命名
- `services/engine/tests/config/` — 配置与加密
- `services/engine/tests/compute/` — 上下文窗口 W 查找链 / 用量记账
- `services/engine/tests/scheduler/` — 定时任务与错误节流
- `services/engine/tests/blueprint/` — 蓝图工作流
- `services/engine/tests/conductor/` — 群聊编排
- `services/engine/tests/subagent/` — Subagent 调度
- `services/engine/tests/plan/` — Plan 管理
- `services/engine/tests/provider/` — LLM Provider 与调用落档
- `services/engine/tests/sidecar/` — sidecar 客户端
- `services/engine/tests/skills/` — Skill 加载
- `services/engine/tests/plugins/` — Cordis 插件（挂载/面上架/PENDING/事件缝/断言/外部插件加载）
- `services/engine/tests/handoff/` — 换班移交控制面与仲裁面
- `services/engine/tests/intermind/` — 人形间私信
- `services/engine/tests/packaging/` — 打包冒烟（内置 skills 等）
- `services/engine/tests/helpers/` — 测试辅助（环境变量管理等）
- `services/engine/bench/` — benchmark（`vitest bench`，注意在 `bench/` 而非 `tests/bench/`）
- `apps/web/tests/` — Vue 组件、stores、composables

> engine 测试配置：`pool: "forks"` + `fileParallelism: false`（文件串行，避免 Windows 下数据目录互相踩踏，见 `docs/legacy/issues/2026-07-17-scheduler-flaky.md`）。

### 6.1 E2E 测试

使用 Playwright，**无需手动启动服务**——`playwright.config.ts` 的 webServer 会自动运行 `scripts/start-e2e.mjs`（建临时数据目录、`NODE_ENV=e2e`、起 engine + web）：

```bash
pnpm test:e2e        # 运行
pnpm test:e2e:ui     # 调试模式
```

E2E 测试位于 `tests/e2e/`，8 条链路（聊天 / 审批流 / 生图卡 / 群聊 @路由 / 编辑器持久 / 设置子页 / 单多模式 / 日志面板）。首次运行需先装浏览器二进制：

```bash
npx playwright install chromium      # 只装 chromium 即可
```

也可用 `PLAYWRIGHT_CHANNEL=msedge` 或 `chrome` 指定系统浏览器、跳过下载。

> 踩坑（2026-11-04）：先跑过 `pnpm build` 再跑 E2E / `pnpm dev`，web 可能起不来——`Failed to resolve import "#app-manifest"`（`.nuxt` 已被 build 重写，但 Vite 预打包缓存还是旧的），或 nitro `prepareDir` 清理 `apps/web/dist` 失败。处置：删掉 `apps/web/node_modules/.vite`、`apps/web/.nuxt`、`apps/web/dist` 三个生成物后重试（都不入 git，删了自动重建）。

> 启动脚本的包管理器按 **`npm_execpath` → `corepack pnpm`** 两档解析（`scripts/start-e2e.mjs` 的 `resolvePnpm()`）：仓库用 `packageManager` 固定 pnpm 版本；corepack 兜底分支仅在 Node ≤24 且已 `corepack enable` 时可用（Node ≥25 已移除 corepack），硬编码 `spawn("pnpm")` 会让 web 静默起不来（2026-11-01 review H-2）。启动期子进程秒退会立即报错并退出，不会白等 60s 超时。

### 6.2 测试惯例增补（2026-08-11）

- **行为级断言优于存在性断言**（598a1a1 复审确立）：断言状态机/输出行为，不断言「某函数被调用过」。范式见 `services/engine/tests/handoff/arbitration.test.ts:1-8`——V1–V5 仲裁场景驱动真实 manager/loop/registry，断言最终状态与事件序列。
- **同模式横向扫描义务**：修一类缺陷时 grep 同模式的其他文件一并排查。教训：2db9f4c A3 给 `handoff-state.json` 加了损坏隔离（`services/engine/src/handoff/state.ts` 的加载路径），同模式的 `topic-state.json` 曾漏网。**已修复（D1）**：`services/engine/src/memory/topic/state.ts` 的 `loadTopicState` 对真损坏做 `.corrupt-*` 备份隔离后以空态启动并 warn（不覆盖损坏数据），高版本文件按 `versioning.ts` 契约原样上抛。
- **turbo 偶发 flaky 复跑即绿不算失败**：全量测试偶发 tinypool `ERR_IPC_CHANNEL_CLOSED` 中止，复跑即绿，属基础设施性不稳定（`docs/legacy/reviews/2026-07-27-p2-阶段review.md:153,193`）；复跑仍红才按真失败排查。

---

## 7. 提交前检查清单

- [ ] `pnpm docs:check` 全绿（设计 P0 + 链接/登记/legacy 台账）
- [ ] `pnpm verify` 全绿，或逐项跑过它覆盖的 8 步：lint → typecheck → docs check → vitest → 测试数门禁 → cargo fmt/clippy/test。**verify ≠ CI 全关**：它不含 `pnpm audit` / `cargo audit` / `test:coverage` / `build`，也不含 CI 的 windows-test job（全关见 `.github/workflows/ci.yml`）。cargo 三关是固定步骤、无跳过开关，因此**提交前验证以装有 Rust + protoc 为前提**
- [ ] `pnpm lint` 通过
- [ ] `pnpm typecheck` 通过
- [ ] `pnpm test` 通过
- [ ] `pnpm check:test-count` 通过（改了测试且在 `STATUS.md` 更新数字后；门禁读 `pnpm test` 写出的报告）
- [ ] `pnpm build` 通过
- [ ] 新增/修改代码达到项目质量目标（核心模块 ≥ 70%——**目标值，无门禁断言**：`services/engine/vitest.config.ts` 的 coverage 块未配置 `thresholds`，不可机械复核）
- [ ] `/health` 返回 200
- [ ] `/docs` 能正常显示 Swagger UI
- [ ] Agent 列表 API 返回数据
- [ ] 至少完成一轮私聊测试（发送消息 → Agent 回复）
- [ ] 被修改文件的职责更清晰（或行数减少）
- [ ] 文档已同步更新，与 `docs/README.md`「维护规则」一致：功能/机制变更 → 同提交更新 `docs/status/` 对应篇或 `docs/design/` 对应 § 篇并刷新「最后对账/verified」；设计变更 → `docs/design/` 同提交（确无影响写 `Design: none`）；数字变更 → 只改 `STATUS.md`；计划变更 → `NEXT_STEPS.md`；完成/放弃项 → `docs/legacy/` 台账（路线图已拆入 STATUS / NEXT_STEPS / legacy，不再单独维护；根 `CHANGELOG.md` 与 web `/changelog` 按既有分工各记各的）

---

## 8. 隐私红线与仲裁面准则（2026-08-11 增补）

### 8.1 隐私红线规范

日志落盘与对外错误响应的统一口径（2db9f4c A2 确立，324206c F2/F3 补齐到三协议族同口径）：

1. **raw 一律截 500 并标注**：SSE 帧、流式工具参数等原始文本一律经 `truncateLogText`（`services/engine/src/provider/protocols/shared.ts`，超 500 字符截断并标注「已截断 N 字符」）；三个协议族同一出口——`openai-responses.ts`、`anthropic-messages.ts`、`openai-compatible-chat.ts`。
2. **错误消息不落上游回显原文**：test-connection 失败只落 `describeUpstreamError` 的固定分类文案 + status/kind + 标识字段（文案表与判定都在 `api/routes/compute.ts` 的 `describeUpstreamError`，日志字段由该路由的 `logger.error({ errorSummary, statusCode, kind, providerId, apiMode })` 落地），客户端 502 响应同口径（同文件 `reply.status(502).send(...)`）——上游错误体常把 Authorization/密钥回显进 message，原文进日志即泄密。Provider 对象对外输出经 `sanitizeProvider` 把 apiKey 改写为 `"***"`（同文件）。
3. **脏帧只打 type**：WS 下发前 `sanitizeDeltaEvent` 丢弃非 string delta 的帧，warn 只带 `eventType`，不落整事件（脏 delta 可能携带超长/敏感负载，`services/engine/src/api/ws/validation.ts`）。
4. **llm_calls 只记账目字段**：`LLMCallRecord` 仅含 id / agentId / provider / providerId / model / 三档 token / durationMs / status / error / createdAt（`services/engine/src/plugins/llm/record-calls.ts` 的 `withLLMCallRecording`），不含 prompt 与正文；落盘 fire-and-forget，失败仅 warn 不影响主链路。

### 8.2 handoff 仲裁面设计准则

handoff 续跑链是「loop 每连接一份 / record 全局单条目」的不对称结构（`services/engine/src/handoff/registry.ts:3-12`），跨连接共享资源的操作纪律（598a1a1 确立，8341bf7 补 R1/R2）：

1. **跨连接资源操作一律走 registry 仲裁面**：`HandoffLoopRegistry` 按 agent+session 聚合所有连接的 loop，`cancel` 一次完成全局 record 取消 + 全部连接 loop 打断（`services/engine/src/handoff/registry.ts` 的 `cancel`）；断连专用 `cancelConnection`——维度内还有其它活跃链持有者时只取消本连接资源，不触碰全局 record（同文件 `cancelConnection`）。禁止直连单个 loop 的 cancel：8341bf7 R2 前 `resume_history_failed` 直连 `loop.cancel` 会漏掉其它连接，现状统一走 `context.handoffLoops.cancel`（WS 侧经 `handoffBridge.cancelUserMessage()`，`services/engine/src/api/ws/handler.ts`；REST DELETE 同入口，`services/engine/src/api/routes/handoff.ts` 的 `app.delete("/handoff/:id")`）。
2. **代际识别以 record 持久化 chainId 为权威锚点**：handleBook 只放行与活跃 record chainId 相同的 book，旧链/异链迟到 book 直接拦截（`services/engine/src/handoff/resume-loop.ts:87-107`）；startResume 调度前复核 record/loop 代际与控制面权威一致（`resume-loop.ts:156-181`）；onJobDone 双重复核，旧链迟到完成 warn 记档不转移（`resume-loop.ts:217-255`）。chainId 随 record 落盘（598a1a1），重启后闩锁权威不丢；各 loop 本地 `currentChainId` 只是兼容迁移期的兜底比对（`resume-loop.ts:100-107`）。
3. **浮空 Promise 禁令**：fire-and-forget 的 void 调用必须带 `.catch`——WS 消息串行链 `chain.then(...).catch(...)`（`api/ws/handler.ts` 的 `dispatch()`）、`void this.loop.onJobDone(...).catch(doneErr => ...)`（`plugins/handoff/connection-bridge.ts`；loop 私有化后这层兜底随桥走）、`sink.append(record).catch(...)`（`plugins/llm/record-calls.ts` 的 `withLLMCallRecording`）；resume-loop 内部所有异步状态转移 try/catch 记档不 throw（`services/engine/src/handoff/resume-loop.ts` 的 `onJobDone`）。浮空 reject 在 Node 里是进程级事故。

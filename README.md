# CloudMind-Zome

> 数字生命/人形栖息地：每个 Agent 是独立运行的数字生命（人形），归属部署者本人、与其共同生活。单用户本地模式，所有数据留在本地；用户通过私聊与 Agent 交互，并可借助 Plan / Skill / Subagent 扩展其能力。

```
私聊:    用户 ↔ Agent A
Plan:    目标 → 步骤 → 执行 → 暂停/恢复/重试
Subagent: 前台/后台借用其他 Agent 执行子任务
```

每个 Agent 属于部署者本人，与其共同生活：私有记忆、工具与任务执行能力均留在本地；单用户本地运行。

---

## 使用场景

**研究助手**
> 创建一个 Agent，给它文件和 Shell 工具，设置一个定时任务。它会定期把整理好的资料写成 Markdown 存入工作区，等你上线时汇报。

**代码协作**
> 给 Agent 文件与 Shell/命令工具，Agent 可读取项目文件、执行命令、精确编辑代码（写入操作需人工审批）。

**多角色写作**
> 创建三个 Agent：大纲规划、正文撰写、编辑校对。使用 Plan 编排步骤，每个 Agent 只记得自己的角色和上下文。

---

## 功能

- **私聊** — 与单个 Agent 一对一对话，WebSocket 流式输出（正文 / 思考 / 工具调用分帧推送）
- **群聊** — 多 Agent 会话，@mention 路由（`@all` / `@所有人` 广播，无 @ 时全员回复）；同 session 消息经 promise chain 串行处理（灭回复颠倒）
- **Intermind 私信** — 人形间写信型私信：`send_private_message` 写信入 `intermind:<peer>` 独立会话并触发接收方一轮感知回合即时读信；感知回合内回信搭车（只入队、不再次唤醒，连环惊醒机制上不可能）；免审批但需工具白名单显式授权，warn 级审计留痕；傀儡硬禁邮（swarm 无法轰炸）；`read_private_messages` 可读完整来往信件（不受 200 字摘要截断）；设计定案见 [`docs/design/06-intermind.md`](docs/design/06-intermind.md)
- **Agent 管理** — 创建、编辑、删除 Agent（基本资料 / 人设 / 模型 / Skill / 工具 / 外观）
- **工具调用** — ReActLoop 调用 15 个内置工具（真实清单见 `services/engine/src/tools/builtin/index.ts`）：
  - `read_file` — 读取工作区文件（免审批）
  - `write_file` — 写文件（需人工审批）
  - `bash` — 在工作区执行允许的 shell 命令（需人工审批）
  - `list_files` — 列出目录内容（免审批）
  - `edit_file` — 精确编辑文件（需人工审批）
  - `run_command` — 运行命令（需人工审批）
  - `dispatch_subagent` — 前台/后台借用人形执行子任务（需人工审批）
  - `dispatch_subagent_batch` — ≤16 items 批量 swarm 全傀儡派发（需人工审批）
  - `skill` — 按名取回 SKILL.md 规程正文（免审批）
  - `web_search` — Tavily 联网搜索（需人工审批，可「本会话免问」）
  - `generate_image` — 生图（需人工审批，可「本会话免问」；型号从 imageModelId 配置来、工具参数可覆盖；结果落盘 files/images/，下载失败回退远端链接）
  - `send_private_message` — Intermind 私信写信（免审批，需白名单授权）
  - `read_private_messages` — 读取与对端的完整来往私信（免审批，需白名单授权）
  - `recall` — 浏览压缩档话题、取回归档原文（免审批）
  - `load_tool` — 按限定名取回动态工具完整 schema（免审批；动态工具目录化按需取回——MCP/外部插件工具默认只占 L1 一行目录，取回后注入后续步骤，session 粘性 LRU 16）
- **blurb 管理** — 动态工具与 Skill 的目录简介可见可管：`/settings/tools` 子页面四态徽标（待生成/LLM/已编辑/已过期）、行内编辑（用户编辑永不被自动覆盖）、按件/全部重生成；引擎端点 `GET /agents/:id/tool-catalog`、`POST /agents/:id/tool-blurbs/regenerate`、`PUT /tool-blurbs/:name`
- **MCP 接入** — 经 `DATA_DIR/mcp-servers.json` 配置接入 stdio MCP server，工具以 `mcp__<server>__<tool>` 命名（64 字符封顶哈希后缀）注入 Agent 工具管线；审批 fail-closed（仅 `readOnlyHint===true` 免审批），`toolOverrides` 可按限定名本地覆盖（免审批/强制审批/`allowRemember` 放行「本会话免问」，默认禁）；调用失败自愈封顶一次（ping 探活分流 + single-flight 重连后重试），server 崩溃工具不消失（断线保注册）；单 server 失败降级（记 warn，不阻塞整体）
- **上下文管线** — ContextPipeline L1–L6 分层组装，tiktoken 真实计数，超预算按 L5 → L4 → L6-ext → L3 自动降级；话题压缩归档（L5 摘要注入）与 L4 语义检索已接入管线（Phase 1–7 全部完成）
- **上下文水位与换班** — 上下文用量主裁 = 估算 + 实测双轨（协议感知估算，步后 usage 实测取大）：≥70% 注入提醒、≥90% 撞顶自动产出 `[交接书]` 并换班续跑（回合绝不静默）；交接书四件套 = 三分法内容 / 足迹机械附 / 瘦身写作间 / 开工指引，`handoffMaxShifts` 保险丝（缺省 5，clamp 1-10）封顶棒数；跨连接 cancel 统一走 registry 仲裁面 + chainId 代际防旧链复活；机制细节见 [`docs/design/12-runtime.md`](docs/design/12-runtime.md)（§12 §3）
- **长期记忆** — per-Agent JSON/JSONL 文档存储（原子写）；旧话题经 LLM 压缩为摘要归档（`_compressed/`），原始消息移入归档可恢复
- **心智系统** — SOUL.md 人格核心注入 L1；MIND.md 动态经验档案（话题压缩时 LLM 沉淀、置信度过滤、注入防御）
- **向量记忆** — 经 Rust sidecar（HNSW）的跨会话语义检索，作为 L4 层注入上下文（相似度判准入、时间衰减只影响排序；已压缩话题原文默认排除，`importance=high` 的话题保留原文可跨档召回），需配置 embedder；sidecar 可手动运行，或在系统设置开启「自动启动向量侧车」由 engine 拉起（默认关；不运行时向量记忆静默降级，对话不受影响）
- **外部插件（器官）** — 用户自装纯 JS 插件扩展系统：全局清单 `DATA_DIR/plugins.json`、per-agent 清单 `agents/<id>/plugins.yml`（与 SOUL.md 同级）；可监听引擎事件缝（感知注入/LLM 请求/回合/归档/审批）、注册 `ext__` 前缀外部工具（审批缺省从严）；无热重载，重启生效；开发指引见 [`docs/design/03-engineering.md`](docs/design/03-engineering.md) §5.7
- **Skill 系统** — 基于 SKILL.md 的技能加载（内置目录 / 全局目录 / Agent 私有目录），已工具化：L1 只注技能目录（名字+一句话）作发现入口，规程正文经 `skill` 工具按名取回（不预塞全文进上下文）；技能不存在返回可用列表（fail-closed）；活跃保护——话题压缩摘要记 usedSkills，组装时自动重取规程正文（尾部 system 注入，取失败跳过）；`POST /agents/:id/skills/reload` 热重载；调用记录落 `skill-history.jsonl`（`GET /agents/:id/skill-history` 查询）
- **Plan / Subagent** — 计划管理（REST，plans.jsonl 持久化，重启自动恢复）与 `dispatch_subagent` 工具（前台/后台借用其他 Agent；后台任务持久化 subagent-tasks.jsonl，重启 running 标 lost，输出超 ~4KB 截尾 preview + 全量 log 双轨；`kind` 分型——delegate 借用人形 / puppet 傀儡：调用方的一次性分身，无 SOUL 无记忆、记忆即弃，用主人的模型与工具裸跑，写类操作回主人会话审批）；终态任务可 resume（`POST /agents/:id/subagents/:taskId/resume`，同简报重跑、复用记录 attempts+1）；任务终态通知注入 owner 感知回合（开关 `subagentNotify` 缺省开）；`dispatch_subagent_batch` 批量 swarm（模板 × ≤16 items 全傀儡派发，burst 坡道 + 429 限流自适应续跑，结果 XML 原位聚合，无审批桥接——面向只读/分析/汇总类批量任务）
- **定时任务** — Cron 调度，到点自动给 Agent 派发任务
- **算力平台** — LLM Provider 管理（API Key AES-256-GCM 加密存储、baseUrl SSRF 校验、连接测试）；错误分类重试（429/5xx/网络/超时指数退避）+ Agent 级备用 Provider 降级链（`fallbackProviderIds`）；型号级 `apiMode` 三族协议切换（`chat_completions` / `anthropic` / `responses`，缺省回落 provider 级），配置热更下一次调用即生效、无需重启
- **蓝图工作流** — start / llm / tool / end 节点编排（线性链）

> 规划中：蓝图分支/并行/审批、公共 Skill 池、多用户
> 完整功能状态见 [`docs/status/README.md`](docs/status/README.md)

---

## 快速开始

### 环境

- Node.js 22+
- Rust（版本见 `rust-toolchain.toml`，当前 1.88）+ protoc 27+——仅当要构建/运行可选的 sidecar（向量记忆）时需要

### 1. 克隆

```bash
git clone https://github.com/JIUYUE-SEP/CloudMind-Zome.git
cd CloudMind-Zome
```

### 2. 安装依赖

```bash
pnpm install
```

### 3. 启动开发

```bash
# 启动全部 dev 目标：engine + web + shared（tsc --watch）
pnpm dev

# 或只起 engine + web
pnpm --filter @cloudmind/engine --filter @cloudmind/web dev
```

- 前端：`http://localhost:3000`
- 后端 API：`http://127.0.0.1:8848`（Swagger UI：`http://127.0.0.1:8848/docs`——同属 REST 全局 Bearer 鉴权，浏览器直开会 401；带 token 访问：`curl -H "Authorization: Bearer $(cat ~/.cloudmind-zome/auth-token)" http://127.0.0.1:8848/docs`）

### 4. 可选：sidecar（向量记忆）

手动运行（合法路径，engine 会纳用不重复拉起）：

```bash
cargo run --manifest-path crates/zome-sidecar/Cargo.toml
```

或自启唤醒（默认关）：系统设置 → 外部服务 → 勾选「自动启动向量侧车（sidecar）」——engine 启动时自动拉起本地 sidecar；二进制发现序为 `ZOME_SIDECAR_BIN` 环境变量 → 仓内 `target/release` 产物 → `target/debug` → PATH → `cargo run` 兜底；已在跑的健康实例直接纳用不重复拉起；找不到二进制只 warn 降级，不影响 engine 启动。

sidecar 提供 gRPC 向量索引（HNSW），不运行时 engine 的语义检索静默降级。

---

## 核心概念

### Agent = 独立数字生命

每个 Agent 拥有：
- **私有记忆** — per-Agent JSON/JSONL 文档存储
- **独立配置** — 自己的模型、人设、Skill、工具
- **工具权限** — 可调用文件、Shell、子代理等内置工具，写操作与子代理派发需人工审批
- **Plan 执行** — 通过 Plan 系统编排多步骤任务
- **Skill 扩展** — 基于 SKILL.md manifest 动态加载能力

### ReAct 循环

每轮对话中，引擎先经 ContextPipeline 组装上下文，再由 ReActLoop 决定：
- 直接回复用户
- 调用一个或多个工具
- 创建/更新 Plan 或 Subagent

### 单用户本地模式

- 无登录注册，开箱即用
- 所有数据存储在本地，默认 `~/.cloudmind-zome`（Windows 上为 `%USERPROFILE%\.cloudmind-zome`）；sidecar 若运行会解析统一数据目录并在启动 engine 时注入
- 经环境变量 `CLOUDMIND_DATA_DIR` 可覆盖默认路径
- 以 Web 应用形态运行（engine + Nuxt 前端）

---

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端引擎 | Node.js + TypeScript + Fastify 5 |
| 前端 | Nuxt 3 + Vue 3 + Pinia + TypeScript |
| 性能侧车 | Rust（zome-sidecar）+ gRPC（HNSW 向量搜索；可选运行，不启动则静默降级） |
| 存储 | per-Agent JSON/JSONL 文档存储（无数据库） |
| 包管理 | pnpm workspace + Turborepo |

---

## 常用命令

```bash
pnpm dev              # 启动 engine + web 开发服务
pnpm build            # 构建所有包
pnpm test             # 运行所有测试
pnpm typecheck        # 类型检查
pnpm lint             # 代码检查
pnpm verify           # 本地总闸：lint + typecheck + vitest + cargo fmt/clippy/test（不含依赖审计/构建/windows-test；CI 全关见 .github/workflows/ci.yml）
pnpm test:coverage    # 覆盖率报告
pnpm bench            # Benchmark（document-store / repositories / react）
pnpm test:e2e         # Playwright 端到端测试（自动启动 engine + web）
pnpm test:e2e:ui      # 同上，UI 调试模式
pnpm docs:check       # 文档门禁：日常门禁 + 操作门禁 + 文档区检查
node tools/check-design.mjs --history --strict   # 提交门禁（同提交纪律）

# 单独操作
pnpm --filter @cloudmind/engine test
pnpm --filter @cloudmind/web test
```

Windows 亦可直接双击根目录 `start-dev.bat`（或跑 `start-dev.ps1`）：分两个终端窗口分别起 engine 与 web（不含 shared 的 `tsc --watch`，不严格等价 `pnpm dev`）。

---

## 文档

| 文档 | 内容 |
|------|------|
| [`STATUS.md`](STATUS.md) | 当前状态唯一事实来源：版本 / 质量现状 / 门禁 / 里程碑 |
| [`NEXT_STEPS.md`](NEXT_STEPS.md) | 唯一的待办状态板：当前操作 / 排队操作 / 待设计池 |
| [`DESIGN.md`](DESIGN.md) | 现行设计：原则 / 不变量 / 术语 / 17 份 § 设计文档索引 / 不做清单 |
| [`AGENTS.md`](AGENTS.md) | AI agent 指引（命令 / 代码地图 / 纪律 / 边界） |
| [`CHANGELOG.md`](CHANGELOG.md) | 版本级事实（最小版） |
| [docs/legacy/completed.md](docs/legacy/completed.md) | 已完成操作登记（只增不改） |
| [`docs/README.md`](docs/README.md) | 文档体系地图：三时间线 + 分区索引（迷路先看这里） |

> 文档分三条时间线：**现在** = STATUS.md + DESIGN.md + docs/design/；**未来** = NEXT_STEPS.md（队列）+ docs/ops/（草稿）+ docs/legacy/ops/（定稿计划）；**过去** = docs/legacy/ + docs/legacy/completed.md + CHANGELOG.md。现状参考文档（部署 / 调参 / 项目导览）在 docs/status/；分区规则与阅读顺序见 [docs/README.md](docs/README.md)。
> 代码区另有 3 篇随代码维护的 Markdown（不进 docs 台账）：`services/engine/src/plugins/README.md`（内部插件开发）、`packages/skills/core/SKILL.md`（内置技能定义）、`spikes/001-mcp-integration/README.md`（一次性技术验证，历史参考）。归属与阅读口径见 [`docs/README.md`](docs/README.md)「支撑材料」。

---

## 项目结构

```
CloudMind-Zome/
├── apps/
│   └── web/           # Nuxt 3 前端
├── services/
│   └── engine/        # Node.js 引擎（Fastify + ReAct + Tool System）
├── crates/
│   └── zome-sidecar/  # Rust 性能侧车（gRPC，可选）
├── packages/
│   ├── shared/        # 共享 TypeScript 类型
│   └── skills/        # 内置 Skill
├── tests/             # Playwright e2e 测试
├── spikes/            # 技术验证（throwaway 实验）
├── docs/              # 项目文档
└── scripts/           # 构建辅助脚本
```

---

## 数据存储

所有运行时数据本地存储。独立运行 engine（Web 模式）默认 `~/.cloudmind-zome`（Windows 上为 `%USERPROFILE%\.cloudmind-zome`）；sidecar 若运行会解析统一数据目录并在其启动 engine 时注入。均可通过环境变量 `CLOUDMIND_DATA_DIR` 覆盖。

```
DATA_DIR/
├── config.json            # 全局配置（Provider；凭据加密落盘）
├── .master-key            # 自动生成的 AES 主密钥
├── blueprints.jsonl       # 蓝图定义
├── skills/                # 全局 Skill 目录
└── agents/{agentId}/      # 每个 Agent 的私有工作区
    ├── agent.json         # Agent 配置
    ├── SOUL.md            # 人格核心（默认模板可被用户自定义）
    ├── MIND.md            # 经验档案（append-only）
    ├── messages.jsonl     # 会话消息（热存储）
    ├── messages_archived.jsonl  # 已归档消息（话题压缩后移入，可恢复）
    ├── _compressed/       # 话题压缩档（markdown + frontmatter）
    ├── memories.jsonl     # 长期记忆
    ├── actions.jsonl      # 动作记录
    ├── llm_calls.jsonl    # LLM 调用记录
    ├── scheduler.jsonl    # 定时任务
    ├── plans.jsonl        # Plan 持久化（重启 running 回退 pending）
    ├── files/             # 工具可读写目录
    └── skills/            # Agent 私有 Skill
```

---

## 当前状态

核心功能可用，API 可能变动。详见 [`docs/status/README.md`](docs/status/README.md)。

---

## 许可证

GNU General Public License v3.0 (GPL-3.0)

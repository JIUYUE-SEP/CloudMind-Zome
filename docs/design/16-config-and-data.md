---
id: 16
title: "配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/config/repository.ts", "services/engine/src/config/crypto.ts", "services/engine/src/provider/protocols/index.ts", "services/engine/src/config/paths.ts", "services/engine/src/plugins/llm/index.ts"]
supersedes: []
superseded_by: null
---

# 配置系统与数据目录（config.json / Provider 装配 / DATA_DIR）

> 本文是 §16 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。
> 2026-11-10 对账修正：config.json 补 `schemaVersion` 与装载/保存失败语义、DATA_DIR 树补 5 项、responses reasoning 数组化、`protocol()` 回落口径、anthropic cache_control/signature 表述、crypto KDF 与旧密文双布局、来源改符号引用、`code:` 补 `config/paths.ts` 与 `plugins/llm/index.ts`、Provider 退役范围。
> 2026-11-10 代码审计回填：旧默认目录迁移的例外——显式设置 `CLOUDMIND_DATA_DIR` 时迁移直接跳过（不合并旧数据）。

> 拆自 §1《系统总览与启动链》原 §6.1–§6.3（配置系统，2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用）。
> 一句话边界：本文管「配置长什么样、密钥怎么落盘、Provider 怎么装配、数据落在哪」；装配时序见 §1《系统总览与启动链》§4 启动链，SSRF 与密钥安全的取舍见 §17《错误处理、安全模型与已知限制》。

## 1. 引擎配置（`config.json`）

运行时从 `CLOUDMIND_DATA_DIR/config.json` 加载，由 `ConfigRepository`（`services/engine/src/config/repository.ts`）管理：

```json
{
  "schemaVersion": 1,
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

> 以上为**全字段骨架**（值列缺省）。`settings` 全部字段可选，缺席按缺省处理，老 `config.json` 无需迁移（引擎每次 save 盖当前 `schemaVersion` 版本戳；无此字段的旧文件按 v1 读，无需手工迁移）：
> `memory` 四个参数是早期「阈值压缩」记忆管线的遗留字段——当前版本由话题压缩（Phase 2）接管，**引擎侧已无消费方**（读写接口保留以免破坏老配置，设置页已改为只读废弃说明；话题边界与压缩节奏改在 Agent 级配置 `topicMessageThreshold` / `topicDetectionWindowMinutes` / `compressionModel`）；`sidecarAutoStart` 缺省 `false`（与不启用恒等）；`watchdog.enabled` 缺省 **true**（故障恢复不该要用户先发现），`semanticReview.enabled` 缺省 **false**（会产生额外模型调用，不能升级后自动烧钱），`afterMs` 缺省取 `stallThresholdMs` 一半。
> 看门狗参数怎么调、按症状怎么查见 [`看门狗调参.md`](../status/看门狗调参.md)；`sidecarAutoStart` 的运行路径见 §1《系统总览与启动链》§3 层间边界（两条启动路径）。

> 凭据（Provider API Key、`tavilyApiKey`）以 `enc:` 前缀经 `services/engine/src/config/crypto.ts` AES-256-GCM 加密后落盘；API 返回时脱敏为 `"***"`。
> 加密兼容约束（改 `crypto.ts` 时不可破坏）：主密钥的 env 来源 `CLOUDMIND_MASTER_KEY` 经 scrypt（固定盐 `"cloudmind-zome"`）派生，**非直接当密钥**；密文兼容新旧两种布局——新布局 `iv(16)+authTag(16)+data`，旧布局另有 16B salt 前缀（已停止生成但仍可解）。
>
> 装载/保存失败语义（防丢数据；安全取舍见 §17）：
> 1. 文件损坏：JSON 解析失败 → 隔离为 `config.json.corrupt-<ts>` 后再抛错，**绝不静默回默认**（否则后续 save 会把含加密 apiKey 的损坏文件覆盖成空配置）；
> 2. 版本过高：`UnsupportedSchemaVersionError` 显式上抛（文件不动、不隔离、不回默认）；
> 3. 解密失败：字段按未配置处理 + warn；`decryptFailures > 0` 时**阻断保存**，防 apiKey 被清空；
> 4. 写入：tmp + rename 原子写；`save` / `update` 与读-改-写同队列串行，防并发交错丢更新。

## 2. Provider 配置

Provider 配置统一存放在 `config.json` 的 `providers` 数组中，由算力平台界面（`apps/web/pages/compute/index.vue` 列表页与 `apps/web/pages/compute/[id].vue` 管理页）通过 REST API（`services/engine/src/api/routes/compute.ts`）读写。

- **前端入口**：`apps/web/pages/compute/index.vue`（Provider 列表）与 `apps/web/pages/compute/[id].vue`（型号管理）
- **后端路由**：`services/engine/src/api/routes/compute.ts`
- **配置仓库**：`services/engine/src/config/repository.ts`
- **协议工厂**：`services/engine/src/provider/protocols/index.ts`（`createProtocolProvider(apiMode)`）
- **凭据加密**：`services/engine/src/config/crypto.ts`（AES-256-GCM，主密钥来自 `CLOUDMIND_MASTER_KEY` 或自动生成的 `.master-key`；env 主密钥经 scrypt 派生、密文兼容新旧布局，见 §1）
- **SSRF 校验**：Provider `baseUrl` 禁止内网地址与文件协议（含 `::ffff:` hex 归一化与主机名 DNS 解析逐记录内网判定；已知残余：解析失败放行 + DNS 重绑定 TOCTOU，见 §17《错误处理、安全模型与已知限制》§2）
- **启动加载**：`plugins/config` 上架 `ConfigRepository`（`services/engine/src/config/repository.ts`，负责读取/迁移/解密 `config.json`）；Provider 实例由 `plugins/llm` 工厂按 Agent 配置懒建（`findProviderConfig` / `createProvider`）

### 2.1 协议族（2026-08-08）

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
responses 适配器的 reasoning 输入 item 的 `content` 用 `[{ type: "reasoning_text", text }]` 纯文本 part 数组（裸 string 上游 400；summary/encrypted_content 不支持）；
anthropic 适配器不发送 cache_control（DeepSeek 忽略）、thinking 不带 signature、tool_result 的 is_error 按文档忽略，端点归一支持
`{baseURL}/anthropic/v1/messages` 与 `{baseURL}/anthropic` 两种 baseUrl 写法。

### 2.2 型号级 apiMode 覆盖（2026-08-10 B 方案）

- `ModelInfo.apiMode`（三族值，可选）：型号级协议覆盖，**缺省 = 沿用 `ProviderConfig.apiMode`**；仅当型号表存在至少一个 apiMode 覆盖时 `plugins/llm` 的 createProvider 才走 `ModelApiModeRouter`，无覆盖保持既有 per-provider 单实例路径、行为完全不变（`provider/protocols/index.ts` hasModelApiModeOverride、`plugins/llm/index.ts` createProvider）
- **路由与预检口径**：Router 按 `(providerId, effectiveApiMode)` 建/缓存协议适配器（同一生效模式共享单实例）；chat 按当前型号生效 apiMode 选路（型号无覆盖 → provider 级 → chat_completions 兜底）；`protocol()` 预检口径 = **主型号（defaultModel）的生效协议**（型号级覆盖 → provider 级 apiMode → chat_completions）；存在型号级覆盖时以覆盖为准、不回落到 provider 级默认值（`provider/protocols/index.ts` ModelApiModeRouter）
- **R1 型号表热更**：生产路径注入 `resolveProvider`（ConfigRepository.load + find）+ `getConfigFileStamp`（config.json mtime+size）；每次 chat/refresh 从活配置重算生效 apiMode 与协议口径（stamp 短缓存避免逐 step 整文件读+解密），型号表 PUT 加/改/删覆盖后**下一次调用即走新协议**，无需重建 Router/重启；provider 级选项（baseUrl/apiKey/requestTimeout）变化时同键适配器自动重建；活配置解析失败回落缓存/创建时快照并 warn 一次（`provider/protocols/index.ts` liveProvider、`config/repository.ts` getConfigFileStamp）
- **PUT/DELETE provider 热更（P1-7）**：`PUT /compute/providers/:id` 与 `DELETE /compute/providers/:id` 后 `retireWorkersUsingProvider` 退役**引用它的全部 worker**（主算力链 + fallbackProviderIds 降级链），下一次 getOrCreate 按活配置重建——改 key/协议/超时即刻生效；DELETE 后走 `plugins/llm` createProvider 的"provider 不存在"明确报错，而不是 Router 回落创建时快照继续打旧端点（`api/routes/compute.ts` retireWorkersUsingProvider）。退役范围只含**主算力链 / fallback 链**；`embedderProviderId` / `imageProviderId` 引用不触发退役（配置变更下次 worker 重建生效；删除后嵌入静默降 Mock、生图报未配置）

（来源：`provider/protocols/index.ts`（ModelApiModeRouter / liveProvider / hasModelApiModeOverride / createProtocolProvider）、`plugins/llm/index.ts`（createProvider / createFallback）、`config/repository.ts`（getConfigFileStamp）、`api/routes/compute.ts`（retireWorkersUsingProvider / isAllowedBaseUrl））

## 3. 数据目录

```
DATA_DIR/  （独立 dev（pnpm dev 直跑 engine）默认 ~/.cloudmind-zome；
            sidecar 运行时由其解析统一目录并在 spawn engine 时注入）
├── config.json            # 全局配置（Provider；settings：tavilyApiKey / sidecarAutoStart / watchdog / memory 遗留字段）
├── .master-key            # 自动生成的 AES 主密钥（权限 0o600）
├── blueprints.jsonl       # 蓝图定义
├── sessions.jsonl         # 群聊会话记录（SessionRepository）
├── mcp-servers.json       # MCP server 配置（stdio；缺失/解析失败按空配置）
├── tool-blurbs.json       # 动态工具目录 blurb 策展缓存（{限定名: {blurb, descHash, source, updatedAt}}——只存四字段不存描述原文；命中=名字+哈希一致，跨 worker/重启零 LLM；损坏 .corrupt 隔离空态重建。source: "llm"=自动策展 / "user"=用户编辑（全链路永不被自动覆盖，含描述哈希变）；skill 经 `skill:<name>` 命名空间纳入同文件——命中条目（user 源或哈希一致）覆盖 L1 skill 目录行，SKILL.md 原文不动；v3 管理面端点 GET tool-catalog / POST regenerate / PUT 见 §2《REST / WebSocket 接口合同》）
├── handoff-state.json     # 换班移交控制面（同一 agent+session 一条活跃 record；损坏 .corrupt 隔离空态启动）
├── approval-audit.jsonl   # 工具审批审计事件（请求/批准/拒绝/记住/超时/信任自动放行）
├── subagent-tasks.jsonl   # 后台子代理任务表（全局一份；重启 running 标 lost）
├── auth-token             # REST/WS 鉴权 token（0600，自动生成）
├── engine.pid             # engine 进程 pid（listen 成功后写；sidecar 收编/击杀用）
├── plugins.json           # 全局器官清单（E1；缺失=无外部全局插件）
├── plugins/               # 外部插件居住地（<name>/index.mjs 纯 JS ESM）
├── skills/                # 全局 Skill 目录
├── puppet-models/         # 傀儡型号自定义（每型号一 json；同名覆盖内置并 warn）
├── blueprint-workspace/   # 蓝图执行临时工作区（用后即焚；崩溃可能残留）
└── agents/{agent_id}/     # Agent 工作区
    ├── agent.json         # Agent 元数据
    ├── plugins.yml        # per-agent 器官清单（E2；缺失=该 agent 无外部插件）
    ├── SOUL.md            # 人格核心（默认模板可被用户自定义）
    ├── MIND.md            # 经验档案（## 分块，append-only）
    ├── messages.jsonl     # 会话消息（热存储）
    ├── messages_archived.jsonl  # 已归档消息（话题压缩后移入，可恢复）
    ├── _compressed/       # 话题压缩档（markdown + frontmatter）
    ├── topic-state.json   # 话题跟踪器开放话题状态（P1-2；重启对账保留开放话题，由运行时自然收）
    ├── memories.jsonl     # 长期记忆
    ├── mind-failed.jsonl  # MIND.md 写失败时的经验旁路（排障用）
    ├── actions.jsonl      # 动作记录
    ├── llm_calls.jsonl    # LLM 调用记录
    ├── scheduler.jsonl    # 定时任务
    ├── plans.jsonl        # Plan 持久化（重启 running 回退 pending）
    ├── subagent-tasks/    # 子代理任务全量输出（<taskId>.output.log）
    ├── skill-history.jsonl # Skill 工具调用记录
    ├── files/             # 工具可读写目录
    ├── skills/            # Agent 私有 Skill
    └── indices/hnsw/      # 向量索引（sidecar 写入）
```

> 目录统一（P1-3）：sidecar 解析出的数据目录是权威源——supervisor spawn
> engine 时注入 `CLOUDMIND_DATA_DIR`（sidecar 不运行时 engine 用自身缺省）。
> 旧默认目录 `~/.cloudmind-zome` 的数据由 sidecar 启动时一次性迁移（已显式设置 `CLOUDMIND_DATA_DIR` 时该迁移直接跳过——按新目录自建，不做合并；2026-11-10 代码审计 C4-05）。**目录选择口径**：engine 自启 sidecar 时以 engine 的 `CLOUDMIND_DATA_DIR`/默认目录为准（`env` 已注入 ⇒ 迁移不触发），手动启动的 sidecar 才会解析旧默认目录并迁移——「谁先启动谁定目录」，两棵树不合并。
> （`migrate_legacy_data_dir`）。

## 4. 相邻设计合同

- 配置与数据目录在启动链上的位次、`engine.pid` 何时写：§1《系统总览与启动链》§4
- sidecar 自启与数据目录注入：§10《sidecar 自启唤醒》
- 消息双轨（热存储 + 归档）的读写口径：§13《记忆存储与向量索引》
- Provider 改配后 worker 退役重建的机制：§12《核心运行时（AgentWorker / ReAct / 换班移交）》§1

# docs/status/ —— 现状参考文档

> 本区放**现行参考/操作类文档**（可选区，不属模板门禁范围：`check-design` / `check-ops` 不校验）；现状数字与门禁状态以 [`../../STATUS.md`](../../STATUS.md) 为准，任何数字不在本区复写。最后对账：2026-11-11。

## 本区文档

| 文档 | 内容 |
|---|---|
| [`项目导览.md`](项目导览.md) | 概念地图与词汇解释：产品定位、词汇表、架构骨架、子系统全景、读法 |
| [`看门狗调参.md`](看门狗调参.md) | 看护三层阈值：参数总表、按症状查、写入方式、快照与日志读法（设计见 [`../design/05-watchdog.md`](../design/05-watchdog.md)） |
| [`DEPLOY.md`](DEPLOY.md) | Web 部署指南（构建/运行、更新、sidecar 准备、数据兼容） |

> 架构 / API / 开发指南已迁入设计合同：[§1 架构（总览与启动链）](../design/01-architecture.md)、[§2 API](../design/02-api.md)、[§3 工程](../design/03-engineering.md)；机制细则在 §4–§17，其中 **§12–§17 是 2026-11-10 从原《架构文档》§4–§9 按机制拆出的合同**（核心运行时 / 记忆存储 / 工具系统 / 通信协议 / 配置与数据目录 / 错误与安全），索引见 [`DESIGN.md`](../../DESIGN.md) 与 [§1 §6](../design/01-architecture.md)。

## 功能状态总表

> 只记"当前真实状态"，每条可追溯到代码或 § 设计文档；待办见 [`../../NEXT_STEPS.md`](../../NEXT_STEPS.md)（含待设计池与 docs/ops 草稿），已移除的内容见 [`../legacy/README.md`](../legacy/README.md)。

| 功能 | 状态 | 关键代码 / 说明 |
|---|---|---|
| 私聊（WS 流式：正文/思考/工具/终帧） | 已实现 | `services/engine/src/api/ws/handler.ts` |
| 群聊（@mention 精确路由、@all、无 @ 广播、串行防颠倒） | 已实现 | `services/engine/src/conductor/`、`api/ws/session-handler.ts` |
| `turn.cancel` 连接级停止生成 | 已实现 | `api/ws/handler.ts`（作用域按连接，非 agent） |
| Agent 管理（列表 / 新建 / 编辑六子页） | 已实现 | `apps/web/pages/agents/`、`components/agent-edit/` |
| 内置工具 + 审批 + 全链路审计 | 已实现 | `tools/builtin/index.ts`、`plugins/approval-audit/`；清单与数量见 [`§14`](../design/14-tools.md) |
| MCP stdio 接入（自愈封顶一次 / 断线保注册 / toolOverrides） | 已实现 | `tools/mcp/` |
| 外部插件（器官）：双清单 / `ext__` 工具 / 事件缝 | 已实现 | `plugins/external/`（无热重载，重启生效） |
| ContextPipeline 分层组装 + 降级 | 已实现 | `context/`；设计 [`§4`](../design/04-context-pipeline.md) |
| 话题压缩 / 归档 / 边界裁判 / 压缩前复核 | 已实现 | `memory/topic/` |
| L4 语义检索 + 长期记忆召回对齐（high 跨档回放） | 已实现 | `context/semantic.ts`；设计 [`§11`](../design/11-memory-recall.md) |
| 换班移交（交接书四件套 / 仲裁面 / 自动续跑） | 已实现 | `handoff/`、`core/react/handoff-book.ts`；见 [`§12`](../design/12-runtime.md) §3 |
| 后台看护（心跳停滞 + 语义审查） | 已实现 | `plugins/watchdog/`；设计 [`§5`](../design/05-watchdog.md) |
| 心智系统（SOUL / MIND / 经验沉淀 / 注入防御） | 已实现 | `mind/`、`memory/topic/compression-task.ts` |
| Skill 系统（工具化 / hot reload / 活跃保护 / 调用记录） | 已实现 | `skills/`、`tools/builtin/skill.ts` |
| Plan（REST、`plans.jsonl` 持久化、重启回退 pending） | 已实现 | `plan/`、`api/routes/plans.ts` |
| Subagent（delegate / puppet / swarm / resume / 终态通知） | 已实现 | `subagent/`、`tools/builtin/dispatch_subagent*.ts` |
| Intermind 私信（唤醒/搭车/容量治理） | 已实现 | `intermind/`；设计 [`§6`](../design/06-intermind.md) |
| 定时任务（cron-parser + 5s 轮询） | 已实现 | `scheduler/` |
| 蓝图工作流（start/llm/tool/end 线性链） | 已实现 | `blueprint/` |
| 算力平台（Provider CRUD / 协议族三模式 / 韧性 / 用量） | 已实现 | `provider/`、`api/routes/compute.ts`；见 [`§16`](../design/16-config-and-data.md) §2 |
| 单/多模式切换（纯前端呈现层） | 已实现 | `apps/web/stores/ui-mode.ts` |
| 用户档案 / 心智侧写（纯前端 localStorage） | 已实现 | `apps/web/stores/user-profile.ts`、`self-image.ts` |
| sidecar（HNSW / gRPC / supervisor / 自启唤醒，默认关） | 已实现（可选） | `crates/zome-sidecar/`、`services/engine/src/sidecar/`；设计 [`§10`](../design/10-sidecar-autostart.md) |
| 日志（pino 多流 + 环形缓冲 + `/logs` + LogPanel） | 已实现 | `plugins/log/`、`api/routes/logs.ts`；见 [`§1`](../design/01-architecture.md) §1.1 |
| 文档体系（v0.3.1 三时间线 + 日常/操作/提交门禁） | 已实现 | 根级 5 文件 + `docs/design`、`docs/ops`、`docs/legacy` + `tools/` |
| 通用限流 | 未实现 | 仅 swarm 批量派发有 429 自适应续跑 |
| MCP Streamable HTTP / per-agent 细分 / 配置 UI | 未实现（预留） | 见 [`../../NEXT_STEPS.md`](../../NEXT_STEPS.md) 待设计池 |
| 公共 Skill 池 / 蓝图分支并行 / 多用户 | 未实现（规划） | 见 [`../../NEXT_STEPS.md`](../../NEXT_STEPS.md) 待设计池 |
| 前端 IDE / code 模式 | 已移除 | 2026-08-12 全链路移除，见 [`../legacy/README.md`](../legacy/README.md) |
| Tauri 桌面端 / "整体分发"定位 | 已移除 | 2026-08-19 移除/取消，见 [`../legacy/README.md`](../legacy/README.md) |

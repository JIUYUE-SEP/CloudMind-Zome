# docs/legacy/ —— 冻结历史区

**冻结历史区**：历史讨论、旧计划、评审记录、被取代的实现说明、已移除/已废弃内容放在这里。

> 规则：**只增不改**。与现行文档冲突时，以 `DESIGN.md` / `docs/design/` / `STATUS.md` 为准。这里记录"当时怎么想的"，不承担现状事实。
> 现行文档需要历史背景时链接到这里，不搬移正文。
> 本区每篇文首有标准化状态行（结局 / 依据 / 取代者 / 台账），与下方台账由同一份数据生成；`check-docs` 校验两者一致。
> 最后对账：2026-11-10

## 结局台账（49 篇）

| # | 文件 | 类型 | 主题 | 结局 | 依据 | 取代者 |
|---|---|---|---|---|---|---|
| 1 | `plans/2026-06-24-js-rewrite-plan.md` | plan | CloudMind-Zome JS/TypeScript 重构实现计划 | 部分实现 | 主体落地；Tauri 桌面端已移除（2f23679）、Rust tokenizer/crypto/sandbox 已删；语义路由/优先级队列等未落地 | 无 |
| 2 | `plans/2026-07-02-remove-python-backend-plan.md` | plan | 清理 Python 后端与旧版 frontend — 实现计划 | 已实现 | commit `f390431`（2026-07-12） | 无 |
| 3 | `plans/2026-07-12-code-agent-mode-plan.md` | plan | CloudMind-Zome 编程 Agent 模式 — 实现计划 | 部分实现 | `5d08992` 全链移除双模式；仅 3 工具保留 | 无 |
| 4 | `plans/2026-07-29-kimi-code-migration-plan.md` | plan | kimi-code 四大功能迁移 CMZ 实施计划 | 已实现 | `3da6b00`…`efe15e0` | 无 |
| 5 | `plans/2026-08-14-cordis-plugin-migration.md` | plan | CMZ Cordis 插件化迁移方案 | 已实现 | `689f1bf`…`8d587aa` | 无 |
| 6 | `plans/2026-08-25-generate-image-tool-plan.md` | plan | generate_image 生图工具落地计划 | 已实现 | `1ad2acd` | 无 |
| 7 | `plans/2026-08-26-blurb-management-v3-plan.md` | plan | blurb 管理 v3 实施计划 | 已实现 | `894afd5`/`ba9d926` | 无 |
| 8 | `plans/2026-08-26-l6ext-tool-trim-plan.md` | plan | L6-ext 工具裁剪封口计划 | 已实现 | `8e2dd76` | 无 |
| 9 | `plans/2026-08-26-sidecar-autostart-plan.md` | plan | sidecar 自启唤醒实施计划 | 已实现 | `894b9c7` | 无 |
| 10 | `plans/2026-08-26-tool-blurb-llm-plan.md` | plan | 工具 blurb LLM 策展实施计划 | 已实现 | `7a57afd` | 无 |
| 11 | `plans/2026-08-26-tool-catalog-plan.md` | plan | 按需工具目录实施计划 | 已实现 | `137e499` | 无 |
| 12 | `plans/2026-09-04-e2e-expansion-plan.md` | plan | e2e 扩护甲实施计划 | 已实现 | `8277624` | 无 |
| 13 | `plans/2026-09-04-naming-unification-plan.md` | plan | 命名统一 | 已实现 | `c17afc5`/`6ef6958` | 无 |
| 14 | `plans/2026-09-04-single-multi-mode-plan.md` | plan | 单/多模式切换 | 已实现 | `463e0f8` | 无 |
| 15 | `plans/2026-11-04-memory-recall-realignment-plan.md` | plan | 长期记忆召回对齐实施计划 | 已实现 | `156fd3e`/`c201da4`/`592073b` | 无 |
| 16 | `specs/2026-06-24-js-rewrite-design.md` | spec | CloudMind-Zome JS/TypeScript 重构设计 | 部分实现 | 主体架构成立；桌面端/Rust 三模块已移除；gRPC UDS 未实现 | 无 |
| 17 | `specs/2026-07-02-remove-python-backend-design.md` | spec | 清理 Python 后端与旧版 frontend — 设计规格 | 已实现 | commit `f390431` | 无 |
| 18 | `specs/2026-07-12-code-agent-mode-design.md` | spec | CloudMind-Zome 编程 Agent 模式 — 设计规格 | 部分实现 | `5d08992`；仅 3 工具保留 | 无 |
| 19 | `reviews/2026-07-17-code-agent-mode-review.md` | review | Code Review：feat/code-agent-mode → main | 仅证据 | 审计对象已不存在（`5d08992`） | 无 |
| 20 | `reviews/2026-07-17-context-pipeline-phase1-review.md` | review | Code Review：ContextPipeline v2 Phase 1 | 仅证据 | 结论已闭环；L1.5 已移除 | 无 |
| 21 | `reviews/2026-07-20-architecture-review.md` | review | CloudMind-Zome 架构审查报告 | 仅证据 | 被审版本已被整体取代 | 无 |
| 22 | `reviews/2026-07-21-frontend-audit-round2.md` | review | 前端全面检查报告 | 仅证据 | 核心项已修 | 无 |
| 23 | `reviews/2026-07-21-phase2-review.md` | review | Phase 2 | 仅证据 | 三个 Major 已闭环 | 无 |
| 24 | `reviews/2026-07-21-phase3-review.md` | review | Phase 3 | 仅证据 | Blocker 已修 | 无 |
| 25 | `reviews/2026-07-23-full-review-安全.md` | review | CMZ 全面 review —— 安全审查 | 仅证据 | Blocker/多数 Major 已闭环；Tauri 章失效 | 无 |
| 26 | `reviews/2026-07-23-full-review-功能.md` | review | 全面 Review 第 1 块：功能实现完整性 | 仅证据 | M1-M3/M5 已闭合；M4 对象失效 | 无 |
| 27 | `reviews/2026-07-23-full-review-架构.md` | review | CMZ 全面 Review —— 第 2 块：架构完整度 | 仅证据 | 已基本闭环；桌面端对象移除 | 无 |
| 28 | `reviews/2026-07-23-full-review-数据.md` | review | CMZ 全面 Review —— 第 5 块：数据持久化与生命周期 | 仅证据 | 多数 Major 已闭合；遗留见 legacy/README | 无 |
| 29 | `reviews/2026-07-23-full-review-体验.md` | review | CMZ 全面 Review · 第 7 块：桌面端体验与可观测性 | 仅证据 | 桌面端对象已移除；可观测性基本闭环 | 无 |
| 30 | `reviews/2026-07-23-full-review-文档.md` | review | CMZ 全面 review 第 3 块：文档对齐 | 仅证据 | 被审版本已整体重写 | 无 |
| 31 | `reviews/2026-07-23-full-review-质量.md` | review | CMZ 全面 review 第 6 块：质量基线 | 仅证据 | 主要项已修；flaky 遗留 | 无 |
| 32 | `reviews/2026-07-23-p0-阶段review.md` | review | P0 阶段独立 review —— 五项修复验收 | 仅证据 | 主项已闭环；P0-4 对象失效 | 无 |
| 33 | `reviews/2026-07-23-phase6-7-review.md` | review | Code Review：Phase 6 | 仅证据 | Major 已修；mind-failed 只写不读 | 无 |
| 34 | `reviews/2026-07-27-p1-阶段review.md` | review | P1 阶段独立 Review —— 六项修复验收 | 仅证据 | 主项已闭环；桌面端 B1 失效 | 无 |
| 35 | `reviews/2026-07-27-p2-阶段review.md` | review | P2 阶段独立 review —— 六项安全修复验收 | 仅证据 | 3 个 Major 已闭环 | 无 |
| 36 | `reviews/2026-07-28-p3-阶段review.md` | review | P3 阶段独立 Review —— 六项稳定性/正确性修复验收 | 仅证据 | 2 个 Major 已闭环 | 无 |
| 37 | `reviews/2026-07-28-p4-阶段review.md` | review | P4 阶段独立 review | 仅证据 | Major-1 已修；Minor-1 未修 | 无 |
| 38 | `reviews/2026-07-29-code-vs-docs-drift.md` | review | 代码 vs 文档 差异 | 仅证据 | 27 项已修/随文档重写消除 | 无 |
| 39 | `reviews/2026-07-29-kimi-code-migration-assessment.md` | review | kimi-code 四大功能对 CMZ 的可迁移性评估 | 仅证据 | 外部对象不在本机；建议已落地 | 无 |
| 40 | `reviews/2026-08-08-opencode-provider-protocols-耦合评估.md` | review | opencode Provider 协议族耦合评估 | 仅证据 | 结论仍成立且已实施 | 无 |
| 41 | `reviews/2026-08-13-module-completeness-audit.md` | review | CloudMind-Zome 模块功能完善性审计报告 | 仅证据 | C1/High/Medium 大部分已修 | 无 |
| 42 | `reviews/2026-08-19-full-audit.md` | review | CloudMind-Zome 全项目终审报告 | 仅证据 | High/F1-F13 已修；F9/F14-F16 随桌面端失效 | 无 |
| 43 | `reviews/2026-11-01-docs-completeness-audit.md` | review | 文档完整性审查 | 仅证据 | 基本闭环；P2-3 部分修复 | 无 |
| 44 | `reviews/2026-11-01-project-review.md` | review | 项目检查报告 | 仅证据 | 全部闭环 | 无 |
| 45 | `reviews/2026-11-04-full-audit.md` | review | 全量检查与修复 | 仅证据 | 8 项已修；1 条结论被 11-05 推翻 | 无 |
| 46 | `reviews/2026-11-05-logic-conflict-audit.md` | review | 逻辑冲突专项审计 | 仅证据 | P1-6/P1-7 已修；其余未闭环 | 无 |
| 47 | `issues/2026-07-17-scheduler-flaky.md` | issue | 跟进 issue：scheduler 测试在并行负载下 flaky | 已实现 | 已解决（留作先例） | 无 |
| 48 | `implementation-reports/context-pipeline-phase4.md` | report | ContextPipeline Phase 4 实施前报告 | 已实现 | Phase 4 落地；机制以 §4 为准 | 无 |
| 49 | `2026-11-05-路线图.md` | snapshot | 2026-11-05 路线图快照 | 仅证据 | 历史快照；已被四区拆分取代 | 无 |

结局枚举：`已实现` / `部分实现` / `未实施（放弃）` / `已废弃或移除` / `被替代` / `仅证据`。`仅证据` = 当时审计报告，不代表现状结论。

## 已废弃 / 已移除清单

| 项 | 说明 |
|---|---|
| Python 后端（`backend/`）与旧 Tauri 前端（`frontend/`） | 2026-07-12 移除（commit `f390431`） |
| SQLite / ChromaDB / YAML 配置 / Fernet 加密 | 随旧架构移除；现为 JSON/JSONL + AES-256-GCM |
| zvec / sqlite-vec 向量库 | 现为 sidecar HNSW（hnsw_rs，余弦距离） |
| ContextPipeline L1.5 层 | 2026-07-21 移除（commit `ba7f726`）；L2 @提及层 2026-08-18 删除 |
| 前端 IDE 工作区（CodeWorkspace / Monaco / FileTree） | 编程模式前端面板已移除；引擎侧 chat/code 双模式与 `session.set_mode` 2026-08-12 全链路移除 |
| 群聊语义意图路由 / 随机兜底 | 旧架构功能，未迁入新架构 |
| Tauri 桌面端（`apps/desktop/`） | 2026-08-19 移除（commit `2f23679`），产品形态收敛为纯 WebUI |
| 「软件可整体分发（类 Obsidian 模式）」定位 | 2026-08-19 取消，只面向本地运行 |

## 已清账的历史欠账（原路线图 §五，2026-08-18 全部清账）

- 二期欠账清单（turn.ts 拆分、web 重复代码收敛、SSRF DNS、output.log owner、续跑窗口、交接书 REST 全文、蓝图 ephemeral 隔离、蓝图 timeout abort、topic-state 损坏隔离等）已逐项清账，明细见 `2026-11-05-路线图.md` §五。

## 旧 → 新路径映射

| 旧路径 | 新路径 |
|---|---|
| `docs/架构文档.md` | `docs/design/01-architecture.md` |
| `docs/API.md` | `docs/design/02-api.md` |
| `docs/开发指南.md` | `docs/design/03-engineering.md` |
| `docs/design/context-pipeline-v2.md` | `docs/design/04-context-pipeline.md` |
| `docs/design/watchdog.md` | `docs/design/05-watchdog.md` |
| `docs/design/intermind.md` | `docs/design/06-intermind.md` |
| `docs/design/context-pipeline-phase4.md` | `docs/legacy/implementation-reports/context-pipeline-phase4.md` |
| `docs/archive/superpowers/plans/*` | `docs/legacy/plans/*` |
| `docs/archive/superpowers/specs/2026-06-24-js-rewrite-design.md` 等 3 篇 | `docs/legacy/specs/*` |
| `docs/archive/superpowers/specs/` 其余 5 篇（现行决策） | `docs/design/07-*.md` ～ `11-*.md` |
| `docs/archive/reviews/*` | `docs/legacy/reviews/*` |
| `docs/issues/*` | `docs/legacy/issues/*` |
| `docs/项目导览.md` | `docs/status/项目导览.md` |
| `docs/看门狗调参.md` | `docs/status/看门狗调参.md` |
| `docs/DEPLOY.md` | `docs/status/DEPLOY.md` |
| `docs/路线图.md` | `docs/legacy/2026-11-05-路线图.md` |

> 外部深链若因迁移 404，按上表找新位置。

## 编者注索引

迁移时已为全部 49 篇补文首状态行（内容修正之外的纯标注）。需要追加**编者注**纠正历史结论的篇目（批次 2/3 处理）：

- 6 篇有归档横幅：js-rewrite plan/spec、remove-python plan/spec（移除日期实为 2026-07-12）、code-agent-mode plan/spec（引擎侧已全链移除，横幅"已实现"失真）。
- 14 篇 reviews：`2026-07-17-code-agent-mode-review`、`2026-07-17-context-pipeline-phase1-review`、`2026-07-20-architecture-review`、`2026-07-23-full-review-体验/安全/功能/架构/文档`、`2026-07-23-p0-阶段review`、`2026-07-27-p1-阶段review`、`2026-07-29-kimi-code-migration-assessment`、`2026-08-19-full-audit`、`2026-11-01-docs-completeness-audit`、`2026-11-04-full-audit`。
- 2026-11-10 复核批（剩余 P2 另单）：4 篇在既有横幅注之后追加复核注——js-rewrite plan/spec（未落地/被简化项、gRPC 仅 TCP、`@mindcloud` 包名、原 main 口径）、remove-python plan/spec（旧机器绝对路径、`test_data_source.py` 笔误、失效引用）；另 6 篇新增首条注——`plans/2026-07-29-kimi-code-migration-plan`（resume/通知被替代、Skill 二期未做、L6-ext 已封口）、`plans/2026-08-14-cordis-plugin-migration`（P0–P9 已落地；ApiContext/approval-audit/`cordis-primer`/dsh 路径）、`plans/2026-08-25-generate-image-tool-plan`（工具数 13/14 → 15）、`plans/2026-08-26-tool-catalog-plan`（LRU 取回序）、`plans/2026-08-26-blurb-management-v3-plan`（`pages/settings.tools.vue` 口径）、`issues/2026-07-17-scheduler-flaky`（「289 测试」为当时口径，数字以 `STATUS.md` 为准）。

> 审计 P2-12 的目标 spec 已升格为现行合同 `docs/design/07-tool-catalog.md`（「内置 14 工具」口径待按现行合同修正）；P2-13 的 spec 侧同理落在 `docs/design/09-blurb-management.md`。二者不属 legacy「只增不改」的编者注范围。

> 编者注只追加在对应文件状态行之后，不改正文。

## v0.3 文档体系接入（2026-11-11，OP-0001）

- 2026-11-11 文档体系升级到模板 v0.3.1：定稿计划冻结在 [`ops/`](ops/)（`OP-xxxx-*.md`，不代表现状），完成登记在 [`completed.md`](completed.md)（只增不改）。
- 本文件上方的「结局台账（49 篇）」是 2026-11-10 迁移时的冻结台账，继续只增不改；迁入文件正文未受本次升级影响。
- `docs/status/` 保留为**门禁外的现状参考区**（模板允许门禁外自由放参考文档）；上方「旧 → 新路径映射」中 `docs/status/*` 的三行仍然有效。
- 本文件不登记 `ops/` 与 `completed.md`：它们属 v0.3 操作模型，由 `check-ops` 校验，不参与迁移历史台账。

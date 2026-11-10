# 下一步执行清单

> **本文是「接下来怎么一步步做」的唯一入口**（执行文档）：本期任务 + 待设计池 + 已知未闭环风险 + 决策记录 + 工作规矩。
> **最后更新**：2026-11-10
> 现状数字看 [STATUS](STATUS.md)；版本历史看 [CHANGELOG](CHANGELOG.md)；设计合同见 [DESIGN](DESIGN.md) 与 [docs/design/](docs/design/)。
> **发布纪律**：tag / push / Release / 发布包必须由负责人明确确认；本文件不授权任何对外动作。

## 1. 本期：文档体系落地

| # | 任务 | 设计依据 | 验收 | 状态 |
|---|---|---|---|---|
| T1 | 引入模板骨架（STATUS/NEXT_STEPS/DESIGN/AGENTS/CHANGELOG/config/tools） | 文档体系设计 §1–§6 | 根级文件与门禁脚本就位 | 完成 |
| T2 | 四区迁移：11 篇设计文档 + 3 篇 status + 49 篇 legacy；路线图拆分；链接更新 | 同上 §3–§4、§7 | `pnpm docs:check` 绿、零死链 | 完成 |
| T3 | 迁移后内容修复：审计 P0 4 条 + 结构性 P1 + reviews 编者注 | docs-audit 报告 00 总报告 §二/§三、附件 04 C 节 | P0 清零；路径/索引类 P1 清零；14 篇 reviews 编者注落档 | 完成（批次 2/3；剩余 P2 另单） |
| T4 | 测试数门禁（vitest 权威计数，不用 `test(` 正则） | 模板评估 §4.4 | 门禁读 JSON 统计并与 STATUS 对账 | 完成（2026-11-10：`tools/check-test-count.mjs`，report 由 test 脚本产出） |
| T5 | 架构文档按机制拆分后的收尾：失效 § 引用改指新 §、索引/计数口径、重复数字去重、术语分层、API/工程/看门狗的行号改符号引用 | docs-audit 附件 01/02/05 的 P2 清单 | 非 legacy 范围无残留旧 § 引用；`check-design` + `check-docs` 全绿 | 完成（2026-11-10） |

> 纪律：一项一提交；行为变更加测试；改到设计文档 `code:` 声明的文件时，同提交改那份设计文档（确无设计影响时提交信息独占一行写 `Design: none`）。

## 2. 待设计池

| 编号 | 想法 | 为什么现在不做 | 触发条件 |
|---|---|---|---|
| R1 | 公共 Skill 池（pools / Fork / 回收站） | 无真实使用反馈 | 出现跨 Agent 共享/回收 Skill 的需求 |
| R2 | 蓝图条件分支 / 并行 / 循环 / 审批检查点 | 现为线性链，扩展需重写蓝图引擎 | 有非线性的真实工作流需求 |
| R3 | 多用户支持 | 产品定位是本地单用户 | 立场变化（届时整体架构需重估） |
| R4 | 双程压缩灰度（`twoPassCompression` 缺省关） | 需真机观察质量收益 | 有足够对话样本可对比 |
| R5 | 压缩档审计接口前端页（REST 先行） | 使用反馈未知 | REST 被实际使用后再投入 |

## 3. 已知未闭环风险（来自 2026-11-05 审计复核，现行文档未登记）

| # | 风险 | 证据 | 量级 |
|---|---|---|---|
| K1 | swarm 在持久 429 下无限重试（≥2 任务互相视对方未完成，`retryCount` 无上限，批次永不 settle） | `services/engine/src/subagent/agent-run-batch.ts:403-414,436-471` | 高 |
| K2 | 话题台账 per-agent 单桶：私聊/群聊/subagent/scheduler/intermind 混装同一 current，L5 摘要跨场景串味 | `services/engine/src/memory/topic/tracker.ts:36-37,79-81,106-108,187-200` | 高 |
| K3 | 看门狗心跳不随流式 delta 刷新：持续吐 token 的长回答可能整回合被中断 | `services/engine/src/core/agent-worker.ts:1157`（emit 未包节流） | 高（修复量约 1 行） |
| K4 | retire 不接管压缩队列：配置热更时两代 worker 可并发压缩同一 agent | `services/engine/src/core/agent-worker.ts:687-694,714-717` | 中高 |
| K5 | 归档非幂等 + 读取不去重：崩溃窗口后重启对账可能重复归档，recall/历史接口返回重复消息 | `memory/repositories/message.ts:159-204`、`memory/recall.ts:88-100` | 中高 |
| K6 | scheduler 迟到 onDone 用旧快照覆写任务（nextRunAt 回退/时间线倒流）；runningTasks 只覆盖入队窗口 | `services/engine/src/scheduler/scheduler.ts:105-106,129-130,148-152,162-164,186-192` | 中 |
| K7 | 压缩重试链（5s/15s/45s）真实行为零测试覆盖（测试全用 `retryDelaysMs: []`） | `memory/topic/queue.ts:19-37` | 中 |
| K8 | 安全/数据类残余：向量注入通道无内容级过滤、sidecar gRPC 无鉴权、`mind-failed.jsonl` 只写不读、无备份/恢复文档 | `context/semantic.ts:54`、`crates/zome-sidecar/src/server.rs:119-126`、`mind/mind-files.ts:397` | 中 |

> 处理方式：先逐条评估是否本轮修；不修的至少在 STATUS「质量现状」与本表保留登记，避免再次被遗忘。

## 4. 决策记录

| 日期 | 决策 | 理由 | 谁定的 |
|---|---|---|---|
| 2026-11-10 | 文档体系采用模板骨架（STATUS/NEXT_STEPS/DESIGN/AGENTS/CHANGELOG + docs/design § + docs/legacy + 门禁） | 可机器校验、同提交纪律、§ 编号冻结、渐进接入 | 负责人 |
| 2026-11-10 | 架构文档/API/开发指南迁入 `docs/design/` 受门禁覆盖（第一阶段整篇转换） | 高漂移文档纳入 P1 纪律；整篇转换避免一次性重写 | 负责人 |
| 2026-11-10 | 架构文档按机制拆分 §12–§17（§1 收敛为总览 + 启动链 + 机制索引） | 单一机制单篇维护、减少跨机制漂移；§ 编号冻结下只新增不复用 | 负责人 |
| 2026-11-10 | AGENTS.md 入库（`.gitignore` 例外） | AI agent 指引唯一来源 | 负责人 |
| 2026-11-10 | CHANGELOG 采用最小版，只记版本级事实 | 避免与 `apps/web/content/changelog.ts` 重复 | 负责人 |
| 2026-11-10 | P1 门禁只覆盖设计文档 `code:` 声明的少量关键文件 | 渐进接入，避免全仓红灯 | 默认（设计稿） |

## 5. 工作规矩

- **先设计后实现**：新机制先写 `docs/design/NN-*.md`（`status: 草稿`），实现时转 `现行` 并在修订记录写落地范围。
- **门禁失败先修根因**，不绕过、不删断言。
- **数字只写 `STATUS.md`**；文档之间引用而不抄写。
- **legacy 只增不改**：正文不改，只允许追加编者注/状态行。
- **提交粒度**：一个提交一件事，可单独 revert。

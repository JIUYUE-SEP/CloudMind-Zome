# 下一步执行清单

> **本文是「接下来怎么一步步做」的唯一入口**（执行文档）：本期任务 + 待设计池 + 已知未闭环风险 + 决策记录 + 工作规矩。
> **最后更新**：2026-11-10
> 现状数字看 [STATUS](STATUS.md)；版本历史看 [CHANGELOG](CHANGELOG.md)；设计合同见 [DESIGN](DESIGN.md) 与 [docs/design/](docs/design/)。
> **发布纪律**：tag / push / Release / 发布包必须由负责人明确确认；本文件不授权任何对外动作。

## 1. 本期：文档体系落地 + 设计审计

| # | 任务 | 设计依据 | 验收 | 状态 |
|---|---|---|---|---|
| T1 | 引入模板骨架（STATUS/NEXT_STEPS/DESIGN/AGENTS/CHANGELOG/config/tools） | 文档体系设计 §1–§6 | 根级文件与门禁脚本就位 | 完成 |
| T2 | 四区迁移：11 篇设计文档 + 3 篇 status + 49 篇 legacy；路线图拆分；链接更新 | 同上 §3–§4、§7 | `pnpm docs:check` 绿、零死链 | 完成 |
| T3 | 迁移后内容修复：审计 P0 4 条 + 结构性 P1 + reviews 编者注 | docs-audit 报告 00 总报告 §二/§三、附件 04 C 节 | P0 清零；路径/索引类 P1 清零；14 篇 reviews 编者注落档 | 完成（批次 2/3；剩余 P2 另单） |
| T4 | 测试数门禁（vitest 权威计数，不用 `test(` 正则） | 模板评估 §4.4 | 门禁读 JSON 统计并与 STATUS 对账 | 完成（2026-11-10：`tools/check-test-count.mjs`，report 由 test 脚本产出） |
| T5 | 架构文档按机制拆分后的收尾：失效 § 引用改指新 §、索引/计数口径、重复数字去重、术语分层、API/工程/看门狗的行号改符号引用 | docs-audit 附件 01/02/05 的 P2 清单 | 非 legacy 范围无残留旧 § 引用；`check-design` + `check-docs` 全绿 | 完成（2026-11-10） |
| T6 | 设计合同全量语义审计（四组并行）：17 份合同 + DESIGN 逐条对照代码，triage 后按组修正 | `docs-audit-design-2026-11-10/`（README + 四组报告 + 阶段B 修正决定） | 发现全部 triage（0 条文档 P0）；17 份合同修正落地；双门禁绿 | 完成（2026-11-10） |
| T7 | 以修正后设计为基准的全项目代码审计（含 K1–K10 复核与分批修复计划） | `docs-audit-design-2026-11-10/阶段B-修正决定.md`、本文件 §3 | 代码审计报告 + 分批修复计划；K 表逐条有结论 | 进行中 |

> 纪律：一项一提交；行为变更加测试；改到设计文档 `code:` 声明的文件时，同提交改那份设计文档（确无设计影响时提交信息独占一行写 `Design: none`）。

## 2. 待设计池

| 编号 | 想法 | 为什么现在不做 | 触发条件 |
|---|---|---|---|
| R1 | 公共 Skill 池（pools / Fork / 回收站） | 无真实使用反馈 | 出现跨 Agent 共享/回收 Skill 的需求 |
| R2 | 蓝图条件分支 / 并行 / 循环 / 审批检查点 | 现为线性链，扩展需重写蓝图引擎 | 有非线性的真实工作流需求 |
| R3 | 多用户支持 | 产品定位是本地单用户 | 立场变化（届时整体架构需重估） |
| R4 | 双程压缩灰度（`twoPassCompression` 缺省关） | 需真机观察质量收益 | 有足够对话样本可对比 |
| R5 | 压缩档审计接口前端页（REST 先行） | 使用反馈未知 | REST 被实际使用后再投入 |

## 3. 已知未闭环风险（2026-11-10 设计审计复核后的现行版）

| # | 风险 | 证据 | 量级 |
|---|---|---|---|
| K1 | swarm 在持久 429 下无限重试：`retryCount` 无上限，≥2 个未完成任务互相重排，批次可能永不 settle | `services/engine/src/subagent/agent-run-batch.ts` 的 `requeueRateLimited`（`pending.unshift` 无重试上限） | 高 |
| K2 | 话题台账 per-agent 单桶：私聊/群聊/subagent/scheduler/intermind 混装同一 current，L5 摘要跨场景串味 | `memory/topic/tracker.ts`；已登记 §1 §7 已知限制与 §4 §9.4 | 高 |
| K3 | 看门狗心跳不随流式 delta 刷新：单步连续生成超过 `stallThresholdMs` 的长回答可能被整回合中断 | `core/agent-worker.ts` 的 `emit`/`noteToolActivity`/`onStepAppended`；已登记 §5 §4.4-六；修复量约 1 行（delta 纳入心跳节流） | 高 |
| K4 | retire 不接管压缩队列：配置热更时两代 worker 可并发压缩同一 agent；`waitForIdle` 无超时无 abort | `core/agent-worker.ts` 的 `retire`/`waitForIdle`/`drainCompression`、`core/worker-registry.ts`；已登记 §12 §1 | 中高 |
| K5 | 归档非幂等 + recall 读取不去重；历史接口已按 P4-d 同 id 去重 | `memory/repositories/message.ts`、`memory/recall.ts`；已登记 §13 §2 | 中高 |
| K6 | scheduler 迟到 onDone 用旧快照回写 `nextRunAt`（时间线回退）；`runningTasks` 只覆盖入队窗口 | `scheduler/scheduler.ts` 的 `runTask`/`scheduleRetryOnce`；结构成立，待阶段 C 复现 | 中 |
| K7 | 压缩重试链的**生产默认退避常量**零覆盖（`RETRY_DELAYS_MS=[5s,15s,45s]`）；重试逻辑本身已有测试 | `memory/topic/queue.ts`、`tests/topic/queue.test.ts`；已登记 §4 §9.4 | 中 |
| K8 | 安全/数据类残余：①向量注入通道无内容级过滤（§17 已登记）；②sidecar gRPC 无鉴权（§17/§10 已登记）；③`mind-failed.jsonl` 只写不读（待阶段 C）；④无备份/恢复文档 | `context/semantic.ts`、`crates/zome-sidecar/src/server.rs`、`mind/mind-files.ts` | 中 |
| K9 | `edit_file` 可改写 Agent 工作区内非保护文件（SOUL.md/MIND.md/llm_calls.jsonl 等），仅人工审批兜底 | `tools/builtin/edit_file.ts` 与 `PROTECTED_FILES`；按设计审计 D 路线登记（§17 安全模型），收窄与否交阶段 C | 中 |
| K10 | Provider 引用退役范围不含 embedder/image：改配不热更（下次 worker 重建生效）、删除后嵌入静默降 Mock、生图报未配置 | `api/routes/compute.ts` 的 `retireWorkersUsingProvider`、`plugins/llm/index.ts`；§2/§16 已按现状登记 | 中 |

> 处理方式：阶段 C 逐条复现并分批修；不修的保留本表登记并同步 STATUS「质量现状」，避免再次被遗忘。

## 4. 决策记录

| 日期 | 决策 | 理由 | 谁定的 |
|---|---|---|---|
| 2026-11-10 | 文档体系采用模板骨架（STATUS/NEXT_STEPS/DESIGN/AGENTS/CHANGELOG + docs/design § + docs/legacy + 门禁） | 可机器校验、同提交纪律、§ 编号冻结、渐进接入 | 负责人 |
| 2026-11-10 | 架构文档/API/开发指南迁入 `docs/design/` 受门禁覆盖（第一阶段整篇转换） | 高漂移文档纳入 P1 纪律；整篇转换避免一次性重写 | 负责人 |
| 2026-11-10 | 架构文档按机制拆分 §12–§17（§1 收敛为总览 + 启动链 + 机制索引） | 单一机制单篇维护、减少跨机制漂移；§ 编号冻结下只新增不复用 | 负责人 |
| 2026-11-10 | AGENTS.md 入库（`.gitignore` 例外） | AI agent 指引唯一来源 | 负责人 |
| 2026-11-10 | CHANGELOG 采用最小版，只记版本级事实 | 避免与 `apps/web/content/changelog.ts` 重复 | 负责人 |
| 2026-11-10 | P1 门禁只覆盖设计文档 `code:` 声明的少量关键文件 | 渐进接入，避免全仓红灯 | 默认（设计稿） |
| 2026-11-10 | 设计审计判定规则：文档与代码不一致先分类 D（文档过期→改文档）/ C（代码偏离设计→进代码审计，不拿代码给文档背书）/ Q（意图不明→登记待拍板） | 防止把缺陷写成"设计如此" | Lead |
| 2026-11-10 | `code:` 归属扩容到机制主体文件（不再只放单一主入口） | 让 P1 同提交纪律覆盖机制实现面，减少"改了代码没改合同"的漂移 | Lead |
| 2026-11-10 | `edit_file` 写边界按现状登记（Agent 工作区全域、`PROTECTED_FILES` 除外），收窄与否交代码审计阶段 | 代码/测试/§14/§17 一致，仅 DESIGN 不变量原表述写宽；改代码属行为变更，需先评估 | Lead |
| 2026-11-10 | `config.json` 装载/保存失败语义归 §16（安全结论指 §17），不复制到 §17 | 配置系统的失败路径只有一处维护点 | Lead |

## 5. 工作规矩

- **先设计后实现**：新机制先写 `docs/design/NN-*.md`（`status: 草稿`），实现时转 `现行` 并在修订记录写落地范围。
- **设计与代码不一致先判类**：D=文档过期→改文档；C=代码偏离设计→进代码审计清单（不顺手改设计给代码背书）；Q=意图不明→记本文件待拍板。
- **门禁失败先修根因**，不绕过、不删断言。
- **数字只写 `STATUS.md`**；文档之间引用而不抄写。
- **legacy 只增不改**：正文不改，只允许追加编者注/状态行。
- **提交粒度**：一个提交一件事，可单独 revert。

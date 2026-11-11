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
| T7 | 以修正后设计为基准的全项目代码审计（四组并行，含 K1–K10 复核） | `docs-audit-design-2026-11-10/阶段C-代码审计-组1..4.md`、本文件 §3 | 四组报告落盘；K 表逐条有结论；修复批次待排期 | 完成（2026-11-10；修复另立批次） |

> 纪律：一项一提交；行为变更加测试；改到设计文档 `code:` 声明的文件时，同提交改那份设计文档（确无设计影响时提交信息独占一行写 `Design: none`）。

## 2. 待设计池

| 编号 | 想法 | 为什么现在不做 | 触发条件 |
|---|---|---|---|
| R1 | 公共 Skill 池（pools / Fork / 回收站） | 无真实使用反馈 | 出现跨 Agent 共享/回收 Skill 的需求 |
| R2 | 蓝图条件分支 / 并行 / 循环 / 审批检查点 | 现为线性链，扩展需重写蓝图引擎 | 有非线性的真实工作流需求 |
| R3 | 多用户支持 | 产品定位是本地单用户 | 立场变化（届时整体架构需重估） |
| R4 | 双程压缩灰度（`twoPassCompression` 缺省关） | 需真机观察质量收益 | 有足够对话样本可对比 |
| R5 | 压缩档审计接口前端页（REST 先行） | 使用反馈未知 | REST 被实际使用后再投入 |
| R6 | L3 历史窗口放大（20 条 → ?）与降级档位重算 | 需长对话的命中率/成本依据；现无基准 | 有真机长对话反馈或命中率数据后评估 |

## 3. 已知未闭环风险（2026-11-10 设计审计 + 代码审计复核后的现行版）

| # | 风险 | 证据 | 量级 |
|---|---|---|---|
| K1 | swarm 在持久 429 下无限重试：`retryCount` 无上限，≥2 个未完成任务互相重排，批次永不 settle | `services/engine/src/subagent/agent-run-batch.ts` 的 `requeueRateLimited`；代码审计确认 = C3-01。修法：单任务续跑上限 N（建议 8），达上限写 failed 终局（约 8 行 + 2 测试） | 高 |
| K2 | 话题台账 per-agent 单桶：私聊/群聊/subagent/scheduler/intermind 混装同一 current，L5 摘要跨场景串味 | `memory/topic/tracker.ts`；已登记 §1 §7 与 §4 §9.4；代码审计 C1-08 补充：L5 注入侧也无 sourceId 过滤、`usedSkills` 跨场景恢复。短期修 L5 过滤，分桶另立设计（动 `topic-state.json` 格式） | 高 |
| K3 | 看门狗心跳不随流式 delta 刷新：单步连续生成超过 `stallThresholdMs` 的长回答可能被整回合中断 | `core/agent-worker.ts` 的 `emit`；已登记 §5 §4.4-六；C1-09 修复约 6 行（delta 节流刷 `lastActivityAt`）+ 1 测试 | 高 |
| K4 | retire 不接管压缩队列：配置热更时两代 worker 可并发压缩同一 agent；`waitForIdle` 无超时无 abort | `core/agent-worker.ts`；已登记 §12 §1；C1-07 另派生 K13（MIND 并发写丢经验）。加超时需先定义「两 turn 并行」语义，不在本轮直接加 | 中高 |
| K5 | 归档非幂等 + recall 读取不去重；历史接口已按 P4-d 同 id 去重 | `memory/repositories/message.ts`、`memory/recall.ts`；已登记 §13 §2；C1-06 修法：归档写判重 + recall 按 id 去重（约 10 行 + 2 测试） | 中高 |
| K6 | scheduler 迟到 onDone 用旧快照回写 `nextRunAt`（时间线回退）并覆盖用户并发编辑；`runningTasks` 只覆盖入队窗口 | `scheduler/scheduler.ts`；C1-05/C2-01 确认 + C2-02 为另一半。修法：字段级写（只改 nextRunAt）+ runningTasks 生命周期延到 onDone（约 20 行 + 2 测试） | 中 |
| K8 | 安全/数据类残余：①L4 向量注入通道无内容级过滤（§17 已登记）；②sidecar gRPC 无鉴权（§17/§10 已登记，C4-03 给最小修法）；③`mind-failed.jsonl` 只写不读（确认无任何读取方）；④无备份/恢复文档（DEPLOY/§16 缺） | `context/semantic.ts`、`crates/zome-sidecar/src/server.rs`、`mind/mind-files.ts` | 中 |
| K9 | `edit_file` 写边界：现状 = Agent 工作区全域、7 个保护名；可改写 SOUL/MIND 与未保护的归档/审计/控制面文件 | `tools/builtin/edit_file.ts` 与 `PROTECTED_FILES`；C1-10/C3-09 确认。分两步：先扩 `PROTECTED_FILES`（+`messages_archived.jsonl`/`llm_calls.jsonl`/`topic-state.json`/`handoff-state.json`，低风险）；收窄到 `files/` 属破坏性变更，单独立项 | 中 |
| K10 | Provider 引用退役范围不含 embedder/image：改配不热更、删除后嵌入回退 Mock（该 worker 不建索引器 → 语义检索静默关闭）、生图报未配置 | `api/routes/compute.ts` 的 `retireWorkersUsingProvider`、`plugins/llm/index.ts`；C2 Q-2 确认比原描述更轻，§1/§16 已补口径 | 中 |

> **K7 已销项（2026-11-10 代码审计）**：生产默认退避常量有专测（`services/engine/tests/topic/queue.test.ts:119-132`，不注入 `retryDelaysMs`，断言 `[5000,15000,45000]` + 4 次尝试），NEXT_STEPS 原「零覆盖」描述不成立，移出本表。
>
> 处理方式：代码审计已给出每条的最小修法与测试缺口（四份报告在 `docs-audit-design-2026-11-10/`）；修复按批次排期，不修的保留本表登记并同步 STATUS「质量现状」。

### 3.1 代码审计新增风险（2026-11-10 阶段 C，P1/P2 摘录）

| # | 风险 | 证据（报告编号） | 量级 |
|---|---|---|---|
| K11 | `turn.end` 可能双发：post-runTurn 收尾段抛错时 catch 补帧前无「已发」标记，字面违反不变量 #2 | C1-13 / C4-02；修 ~8 行 + 1 测试 | 中 |
| K12 | 首页设置弹窗保存会把 `sidecarAutoStart` 静默写回 `false`（保存其他字段即丢开关） | C4-01；P1，修 web 保存路径 + 测试 | 中高 |
| K13 | 配置热更后两代 worker 并发压缩时 MIND.md 读-改-写无串行化 → 一批经验静默丢失 | C1-01；修 = per-agent 写链（照 `topic/state.ts` 的 `enqueueStateOp`）+ 1 测试 | 中高 |
| K14 | 中断/流错误时「半截 assistant 消息」（`incomplete:true`）落热存储/话题/索引，与 DESIGN 不变量 #3、§5 §2.1 冲突；代码与测试一致 → 待拍板 D/C | C1-03；D 路线=设计补「第四形态」（改 1 篇文档），C 路线=改 3 处代码 + 2 处断言 | 待拍板 |
| K15 | L3 实为最近 20 条入队窗口、keep-15 档生产不可达；合同已回填，窗口是否放大未定 | C1-02；已改 §4（代码审计回填），放大需设计与成本评估 | 中 |
| K16 | step 落盘逐条 `append` 无回滚：中途失败留幽灵消息（不进话题/不归档） | C1-04；修 ~10 行 + 1 测试 | 中 |
| K17 | 群聊 WS `message` 监听晚于首个 `await`，初始化窗口帧被静默丢弃（私聊已修） | C2-03；照私聊 F11 前移 + 1 测试 | 中 |
| K18 | 配置写入后 web 状态不同步 / `PUT /scheduler` 不校验 `enabled` 类型（`"false"` 落盘仍启用） | C2-08；各 1 处校验 + 1 测试 | 中 |
| K19 | 群聊会话成员 id 不归一：重复成员 → 同一条消息重复落盘 + 同一 agent 入队两轮 | C2-09；入队前去重 + 1 测试 | 中 |
| K20 | blurb「用户编辑永不被覆盖」存在 TOCTOU：并发 `ensureBlurbs`/`regenerate` 可覆盖 user 条目 | C3-03；`upsert(...,{protectUser:true})` 同写周期复查（~6 行 + 1 测试） | 中 |
| K21 | sidecar 自启 fire-and-forget 与关停无同步：晚到 spawn 成孤儿进程 | C2-04；关停前 join 自启 promise | 中 |
| K22 | Provider 连接测试 OpenAI 分支无超时（SDK 缺省 ~10 分钟）；连接测试超时属 REST 行为变更 | C2-05；需先确认再改 | 中 |
| K23 | 其余 P2：群聊消息落盘失败仍入队、傀儡工具表恒失败工具、终态通知 at-most-once、`ensureBlurbs` 阻塞 worker 构建、`read_file`/MCP 结果无前置体积上限、sidecar 监听硬编码与 `top_k` 无上限、web 契约镜像滞后、e2e 未覆盖中断/重连/审批超时/换班、设计门禁不在 CI | C2/C3/C4 报告 | 低-中 |

> 完整清单与逐条证据见 `docs-audit-design-2026-11-10/阶段C-代码审计-组1..4.md`（四组共 55 条：0 P0 / 15 P1 / 40 P2，跨组重复已标注）。

### 3.2 审计收尾待拍板（2026-11-11 记录，未开工）

> 现状快照：HEAD `c9ed8e7`；设计门禁 P0 通过（17 份 / 索引 18 行 / 代码归属 50 条）、P1 基线后 11 提交漂移 0；check-docs 79 篇全绿；工作树仅剩两个未跟踪审计目录。本轮审计**未改任何代码、未推送、未起服务**。

| # | 待拍板 | 可选项 / 建议 | 阻塞什么 |
|---|---|---|---|
| P1 | 代码修复批次是否开修、顺序 | 建议先开「批次 1 小修收口」8 项：C4-01 设置保存、K11 `turn.end` 守卫、K3 心跳节流、K5 归档幂等+recall 去重、K6 字段级写、K1 429 上限、K9-B 扩保护名单、K15（已回填文档）。每项独立提交、行为变更带测试 | 全部代码修复 |
| P2 | `edit_file` 写边界路线 | 建议先做 B（扩 `PROTECTED_FILES` +4 名：`messages_archived.jsonl`/`llm_calls.jsonl`/`topic-state.json`/`handoff-state.json`，零行为变化、约 4–6 例测试）；A（收窄到 `files/`）属破坏性变更、需改 11 条测试与前端文案，单独立项 | K9 相关修复 |
| P3 | 是否推送 / CI 实跑 | 本机无 Rust，`pnpm verify` 的 cargo 三关无法本地全绿；推送后由 CI（windows-test / ubuntu）复核。按仓库纪律需负责人明确授权 | 对外动作 |
| P4 | 审计报告是否入库 | `docs-audit-design-2026-11-10/`（含 00 总报告、四份阶段A、修正决定、四份阶段C）与上一轮 `docs-audit-2026-11-10/` 当前均 untracked；如需长期可查，可确认后入库或转 `docs/legacy/` | 审计资产留存 |
| P5 | K8③④ 处置 | ③`mind-failed.jsonl` 只写不读：加重放 或 从话术删「防永久丢失」承诺；④补备份/恢复文档（DEPLOY/§16 缺） | 安全/数据类收尾 |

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
| 2026-11-10 | 代码审计基线 = 修正后的设计合同；四组并行、只读，按「Bug / Deviation / Risk / DocGap」分类并给最小修法与测试缺口 | 先有可信设计基准，代码问题才能判「偏离设计」而不是「设计没写」 | Lead |
| 2026-11-10 | 代码修复分三批：「小修收口」→「中等」→「设计决策」，每批独立提交、行为变更必须带测试 | 控制风险、可单独回退；涉及落盘格式/接口语义的（K2 分桶、K9-A、半截 step 判类）必须先拍板 | Lead |

## 5. 工作规矩

- **先设计后实现**：新机制先写 `docs/design/NN-*.md`（`status: 草稿`），实现时转 `现行` 并在修订记录写落地范围。
- **设计与代码不一致先判类**：D=文档过期→改文档；C=代码偏离设计→进代码审计清单（不顺手改设计给代码背书）；Q=意图不明→记本文件待拍板。
- **门禁失败先修根因**，不绕过、不删断言。
- **数字只写 `STATUS.md`**；文档之间引用而不抄写。
- **legacy 只增不改**：正文不改，只允许追加编者注/状态行。
- **提交粒度**：一个提交一件事，可单独 revert。

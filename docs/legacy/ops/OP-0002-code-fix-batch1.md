---
op: 2
title: "代码修复批次 1：小修收口（8 项）"
date: 2026-11-11
---

# OP-0002 代码修复批次 1：小修收口（8 项）

> 本文件是历史计划（定稿 2026-11-11），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。

## 目标

把 2026-11-10 代码审计批次 1「小修收口」的 8 项落地：7 项代码修复（每项独立提交、行为变更带测试）+ 1 项文档已回填项收口；批次完成后，K1 / K3 / K5 / K6 / K11 / K12 / K9-B 从「已知未闭环风险」转为已修，设计合同同步为修复后口径。

## 背景

- 2026-11-10 代码审计共 55 条（0 P0 / 15 P1 / 40 P2），修复候选与批次划分见 `docs/ops/代码审计修复计划.md`（草稿，包含批次 2/3 与待拍板项 P2–P5）。
- 批次 1 清单已按「低风险、单点、可带测试」筛过：均为局部行为修正，不涉及落盘格式变更、REST/WS 契约破坏或设计决策分歧（K9-A 收窄、K2 分桶、K14 半截 step 判类不在本批）。
- 代码审计报告：`docs-audit-design-2026-11-10/阶段C-代码审计-组1..4.md`（未跟踪资产）。

## 方案要点

| # | 项 | 缺陷 | 代码范围 | 同提交设计文档 | 测试 |
|---|---|---|---|---|---|
| 1 | K12 / C4-01 | 首页设置弹窗保存把 `sidecarAutoStart` 静默写回 `false` | `apps/web/components/SystemSettingsPanel.vue`、`apps/web/stores/settings.ts` | §10（补「保存只提交改动字段」边界） | 新增组件/保存路径测试 |
| 2 | K11 / C1-13 / C4-02 | `turn.end` 收尾段抛错时可能双发 | `services/engine/src/core/agent-worker.ts` | §12（终帧单发改为显式标记保证） | 新增「runTurn 成功、收尾段抛错」帧序列用例 |
| 3 | K3 / C1-09 | 心跳不随流式 delta 刷新，长回答被误判停滞 | `services/engine/src/core/agent-worker.ts` | §5（已知限制改为已修）、§12（心跳刷新点） | 新增「delta 节流刷新 lastActivityAt」用例 |
| 4 | K5 / C1-06 | 归档写入非幂等 + recall 读取不去重 | `services/engine/src/memory/repositories/message.ts`、`services/engine/src/memory/recall.ts` | §13（归档幂等）、§11（recall 去重） | 新增归档重复 append 与 recall 去重用例 |
| 5 | K6 / C1-05 / C2-01 / C2-02 | scheduler 迟到 onDone 旧快照回写、执行期不防重 | `services/engine/src/scheduler/scheduler.ts`、`services/engine/src/scheduler/repository.ts` | 无 `code:` 归属（§ 层无 scheduler 合同） | 新增「重叠触发 + 迟到 onDone 不回退」与「执行期防重」用例 |
| 6 | K1 / C3-01 | swarm 429 续跑无次数上限、批次永不 settle | `services/engine/src/subagent/agent-run-batch.ts` | §14（「429 自适应续跑」改为有限次，上限 N=8） | 新增「≥2 任务持续 429 达上限后 settle」用例 |
| 7 | K9-B / C1-10 / C3-09 | `PROTECTED_FILES` 覆盖面不足 | `services/engine/src/tools/builtin/write.ts` | DESIGN 不变量 #4、§14、§17（保护名单同步） | 新增 4 个保护名各 1–2 例 |
| 8 | K15 | L3 窗口口径（文档项） | 无代码 | 已于 2026-11-10 回填 §4 | 无（验收=合同与代码口径一致） |

实现原则：

- 每项独立提交、可单独 revert；提交信息引用 OP-0002。
- 行为变更必须带测试；修复不顺手改设计给代码背书（C 类问题另立批次 3）。
- 代码与设计同提交：改了 `docs/design/*.md` 的 `code:` 声明文件 → 同提交改那份文档；无设计影响的提交在信息独占一行写 `Design: none`。
- K9 本批只做 B 路线（扩保护名单）；A 路线（`edit_file` 收窄到 `files/`）与服务端 gRPC 鉴权等破坏性/跨端项不在本批。

## 不做什么

- 不做批次 2（K13 / K16 / K17 / K18 / K19 / K20 / K21 / K22）与批次 3（K2 分桶、K14 半截 step 判类、K9-A 收窄）。
- 不改 `docs/legacy/` 冻结历史与已定稿计划；不推送、不打 tag。
- 不为「让测试变绿」放宽既有断言；不删除既有测试。
- 不引入新依赖。

## 验收标准

- [ ] 7 项代码修复各自独立提交，每项提交内测试文件与修复同提交。
- [ ] 每项修复的定向测试通过；engine 全量测试通过（本机 Node 26 口径）；web 侧新增测试定向通过（web 全量在 Node 26 下的 31 例已知环境失败不计入本计划，见 STATUS「复现边界」）。
- [ ] `node tools/check-design.mjs`、`node tools/check-ops.mjs`、`node tools/check-docs.mjs` 全绿。
- [ ] `node tools/check-design.mjs --history --strict` 漂移 0。
- [ ] `STATUS.md` 测试数按实测报告更新，`node tools/check-test-count.mjs` 通过。
- [ ] 完成登记：本文件从 `NEXT_STEPS.md` 移除、`docs/legacy/completed.md` 加一行、`CHANGELOG.md` 记一条（引用 OP-0002）。
- [ ] `docs/ops/代码审计修复计划.md` 中 K1/K3/K5/K6/K11/K12/K9/K15 行标注「已修（OP-0002）」。

## 风险与回滚

- 每项单独提交，可逐项 `git revert`。
- K11/K3 同改 `agent-worker.ts`：分两个提交，先 K11 后 K3，避免一次提交混杂两类语义。
- K6 涉及 scheduler 并发语义：以「只写字段 + 生命周期事件」最小改动，不改 REST/落盘格式。
- K1 上限取 8 次（≈ 3+6+12+24+30×4 秒量级）；达上限写 failed 终局，批次必然 settle。

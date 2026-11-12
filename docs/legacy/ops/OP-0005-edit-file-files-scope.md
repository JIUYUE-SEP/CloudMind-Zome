---
op: 5
title: "edit_file 收窄到工作区 files/（K9-A）"
date: 2026-11-12
---

# OP-0005 edit_file 收窄到工作区 files/（K9-A）

> 本文件是历史计划（定稿 2026-11-12），不代表现状；现状见 [DESIGN](../../../DESIGN.md)。本文档定稿后不再修改。

## 目标

把 `edit_file` 的写边界从「Agent 工作区全域 + 保护名单」收窄为「工作区 `files/` 子目录」，与 `write_file` 同构，彻底关闭 SOUL.md / MIND.md / `_compressed/*.md` / `plans.jsonl` / `plugins.yml` 等非保护文件的改写旁路（K9-A；审计 C1-10 / C3-09）。

## 背景

- 2026-11-12 负责人批准收窄（性质：破坏性行为变更）。
- 现状：`tools/builtin/edit_file.ts` 以 `ctx.projectRoot ?? ctx.workspaceDir` 为根（生产装配不注入 projectRoot → Agent 工作区全域），仅靠 `PROTECTED_FILES`（11 名）拦名单；目录/后缀类文件拦不住，`SOUL.md`/`MIND.md`/`_compressed/*.md`/`plugins.yml` 经人工审批可被 Agent 改写。
- `write_file` 已收窄到 `workspaceDir/files`（`resolveAllowedWritePath` + `resolveProjectPath` 的 realpath 二次包含判定），本操作只把 `edit_file` 对齐到同一模式。
- 设计依据：§4 Phase 7 决策 4 规定 MIND 写权限只来自系统自动沉淀；§17 已把 `edit_file` 旁路登记为已知风险；`DESIGN.md` 不变量 #4 当前明文写「`edit_file` 可在该工作区内替换文件内容」。

## 方案要点

1. `services/engine/src/tools/builtin/edit_file.ts`：
   - 根改为 `path.join(ctx.workspaceDir, "files")`，先 `fs.mkdir(..., { recursive: true })` 再 `resolveProjectPath`（与 `write_file` 完全同构）；**忽略 `projectRoot`**（注释说明：该字段保留给 read/run/list 的兜底语义）。
   - 保留绝对路径拒绝与 `PROTECTED_FILES` basename 检查（纵深防御；`files/` 内同名文件同样拒改）。
   - `description` 改为「Replace a unique occurrence of oldString with newString in a file under the workspace files/ directory」。
   - 保留 `requiresApproval: true` 与原子 tmp+rename 写入；不改变 oldString 唯一性校验与错误文案结构。
2. 测试 `services/engine/tests/tools/edit_file.test.ts`（现有 16 例）：
   - 路径基统一改到 `workspaceDir/files/`（既有用例语义不变）；
   - 新增/改写：`files/` 内编辑成功；`../agent.json`、绝对路径、工作区根 `SOUL.md`、`MIND.md` 一律拒绝（`resolveProjectPath` 逃逸判定）；symlink/junction 逃逸被拒；`files/` 内 protected basename 仍拒改。
   - 预期规模：16 → 约 20 例（以实际为准，跑 test 后用 JSON 报告更新 STATUS）。
3. 设计文档同提交（v0.3：只写现状）：
   - `DESIGN.md` 不变量 #4：`edit_file` 改为「只能改 Agent 工作区 `files/` 子目录」；保护名单保留为纵深防御。
   - `docs/design/14-tools.md`：工具表 `edit_file` 行与第 55 行保护段同步。
   - `docs/design/17-errors-and-security.md` 文件系统逃逸行：从「已知风险 / 待评估」改为已收窄口径（`SOUL.md`/`MIND.md`/`_compressed` 等不可达；残留 TOCTOU 不变）。
   - `docs/design/04-context-pipeline.md` Phase 7 决策 4 若提到 `edit_file` 旁路则同步（先 grep 再改）。

## 不做什么

- 不改 `write_file`、`read_file`、`run_command` 的边界（`run_command` 无沙箱，属另一条已登记风险）。
- 不增加目录白名单、不改工具审批模型、不改 REST/WS 契约。
- 不删除 `PROTECTED_FILES`（保留纵深防御，即使 `files/` 下不再可能命中）。

## 验收标准

- [ ] 代码 + 测试 + 设计文档同提交；提交信息引用 OP-0005。
- [ ] 定向测试通过；engine 全量测试通过；`check-test-count` 按实测报告更新 STATUS。
- [ ] 四个门禁全绿（check-design / check-ops / check-docs / `--history --strict` 漂移 0）。
- [ ] 完成登记三件套（队列移除 / completed.md 加行 / CHANGELOG 引用 OP-0005）。
- [ ] `docs/ops/代码审计修复计划.md` 标注 K9 收口。

## 风险与回滚

- **破坏性**：依赖 `edit_file` 改写 `files/` 之外文件的既有 Agent 行为将失败——设计上本就不允许，属预期收紧；单提交，`git revert` 即回滚。
- 平台差异：Windows 路径大小写/保留设备名由 `resolveProjectPath` 既有逻辑兜底；Linux/macOS 走同一路径解析。
- 性能：`mkdir recursive` 一次开销可忽略。

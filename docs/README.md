# docs 文档地图（文档体系 v0.3.1）

> 本项目文档按**三条时间线**分家，每类事实只有一个出处：
> **现在** = 根级 `STATUS.md`（数字唯一源）+ `DESIGN.md` + `docs/design/`（§ 合同）；
> **未来** = `NEXT_STEPS.md`（唯一待办状态板：当前操作 / 排队操作 / 待设计池）+ `docs/ops/`（计划草稿）+ `docs/legacy/ops/`（定稿计划，冻结）；
> **过去** = `docs/legacy/`（迁移历史，只读）+ `docs/legacy/completed.md`（完成登记，只增不改）+ `CHANGELOG.md`（版本事实）。
> 篇数、链接数等结构数字以门禁实测为准（`node tools/check-docs.mjs` 输出），本文件不复制数字。

## 先读

1. [`../STATUS.md`](../STATUS.md) — 现在是什么状态、多少、到哪一步（数字唯一源）
2. [`../DESIGN.md`](../DESIGN.md) — 原则、不变量、术语、不做清单、§ 设计树索引
3. [`status/项目导览.md`](status/项目导览.md) — 概念地图与词汇表（新人入口）
4. [`../NEXT_STEPS.md`](../NEXT_STEPS.md) — 接下来做什么（当前操作 / 排队操作 / 待设计池）

## 根级文档

| 文档 | 内容 |
|---|---|
| [`../STATUS.md`](../STATUS.md) | 版本 / 质量现状 / 门禁 / 里程碑（覆写式，数字唯一源） |
| [`../NEXT_STEPS.md`](../NEXT_STEPS.md) | 唯一的待办状态板：当前操作 + 排队操作 + 待设计池（在队列 = 还没做） |
| [`../DESIGN.md`](../DESIGN.md) | 设计合同总览：原则 / 不变量 / 术语 / § 设计树索引 / 不做清单 |
| [`../AGENTS.md`](../AGENTS.md) | AI agent 指引唯一来源（命令 / 代码地图 / 纪律 / 边界） |
| [`../CHANGELOG.md`](../CHANGELOG.md) | 版本级事实（最小版；用户特性文案在 web `/changelog`） |
| [`legacy/completed.md`](legacy/completed.md) | 已完成操作登记（只增不改；引用 OP 编号） |

## 分区

| 区 | 位置 | 说明 |
|---|---|---|
| **design 现行设计** | [`../DESIGN.md`](../DESIGN.md) 的「设计树索引」→ [`design/`](design/) | §1 总览与启动链 / §2 API / §3 工程 / §4–§17 一机制一篇；front-matter 只认 `id / title / verified / code`，`code:` 声明归属供提交门禁核对 |
| **ops 计划草稿** | [`ops/README.md`](ops/README.md) | 未定稿计划（可改可删，不参与门禁）；定稿后分配 OP 编号、移入 `legacy/ops/` |
| **legacy 冻结历史** | [`legacy/README.md`](legacy/README.md) | 迁移历史 49 篇 + 结局台账（只读）；定稿计划在 [`legacy/ops/`](legacy/ops/)，完成登记在 [`legacy/completed.md`](legacy/completed.md) |
| **status 现状参考** | [`status/README.md`](status/README.md) | 门禁外的现行参考/操作类文档：功能状态总表 + 项目导览 / 看门狗调参 / DEPLOY；不属设计合同 |

## 支撑材料（门禁外的自由文档）

| 路径 | 说明 |
|---|---|
| [`references/`](references/) | 外部参考资料（只读；设计输入） |
| [`examples/`](examples/) | 可运行示例（外部插件 hello 等） |
| `../services/engine/src/plugins/README.md` | 代码区插件文档（随代码维护） |
| `../packages/skills/core/SKILL.md` | 内置技能定义（代码资产） |
| `../spikes/001-mcp-integration/README.md` | 一次性技术验证（throwaway，历史参考） |
| web `/changelog`（`apps/web/content/changelog.ts`） | 用户可见更新日志；与根 `CHANGELOG.md` 分工：前者特性文案，后者版本事实，两者不互抄 |

> 上表里 `services/…`、`packages/…`、`spikes/…` 三行是**代码区 3 篇**：归属随各自代码维护，docs 侧只登记路径与用途，不计入 docs 篇数，也不参与 `check-docs` 的登记/台账检查。

## 维护规则

1. **DESIGN 只存现状**：不写修订历史、不写未来计划、不写状态字段；行为/机制变更时同提交更新对应 `docs/design/` § 并刷新 `verified`。
2. **操作流程**：想法进 `NEXT_STEPS.md`「待设计池」→ 写 `docs/ops/` 草稿 → 定稿分配 `OP-xxxx` 并冻结进 `docs/legacy/ops/` → 在 `NEXT_STEPS.md` 排队；默认最多一个当前操作（`ops.maxCurrent`）。
3. **完成三件事同提交**：从 `NEXT_STEPS.md` 移除、`docs/legacy/completed.md` 加一行、`CHANGELOG.md` 记一条（引用 OP）；执行中不能静默取消。
4. **legacy 只增不改**：迁入时写文首状态行并在 `legacy/README.md` 台账登记；正文不改，只允许追加编者注；冻结计划与完成登记同样只读。
5. **迁移用 `git mv`**，同提交更新索引与所有引用；迁移后跑 `pnpm docs:check`。
6. **单一权威**：数字只写 `STATUS.md`；设计只写 `DESIGN.md` + `docs/design/`；待办只写 `NEXT_STEPS.md`；历史只写 `docs/legacy/`。新增重复维护点视为缺陷。

## 校验

```sh
pnpm docs:check    # 日常门禁（现行设计结构）+ 操作门禁（编号/队列/登记）+ 文档区检查（链接/登记/旧路径/legacy 台账）
node tools/check-design.mjs --history --strict   # 提交门禁（代码↔设计同提交纪律，发布/合并前）
```

## 与旧版文档的对应

2026-11-10 迁移：原档案区（plans / specs / reviews）整体迁入 `docs/legacy/`；原 issues、references 目录分别并入 legacy 与 references；原《架构文档》《API》《开发指南》与 3 篇机制设计、5 篇现行 spec 统一并入 `docs/design/`（§1–§11）。同日二次拆分：原《架构文档》§4–§9 按机制迁出为 **§12–§17**（§12 核心运行时 / §13 记忆存储与向量索引 / §14 工具系统 / §15 通信协议 / §16 配置与数据目录 / §17 错误处理、安全模型与已知限制），§1 收敛为总览 + 启动链 + 机制索引——§12–§17 是同一批机制的**机制合同**（不在原 §1 里重复维护），跨文档引用一律改指新 §。旧→新路径映射见 [`legacy/README.md`](legacy/README.md)。

2026-11-11 升级到文档体系 v0.3.1（OP-0001）：设计文档去状态化、DESIGN 索引四列、新增 OP 队列与操作门禁；`docs/status/` 保留为门禁外的现状参考区（模板允许自由放参考文档）。

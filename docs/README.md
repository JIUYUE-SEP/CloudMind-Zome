# docs 文档地图

> 本目录按**文档生命周期**分四区：`status` 现状 / `next` 下一步 / `design` 设计 / `legacy` 历史。
> 找现状读根级 `STATUS.md` 与 `docs/status/`；找待做读 `NEXT_STEPS.md`；找设计读 `DESIGN.md` 与 `docs/design/`；找历史读 `docs/legacy/`。
> **最后对账**：2026-11-10（HEAD 基线见 STATUS）。篇数：docs 73 篇 + 根 6 篇 = 79 篇（门禁扫描范围），另含代码区 3 篇，合计 82 篇。链接：内联链接 180 处（179 相对 + 1 外部）零死链。台账口径：只统计显式路径引用，不计 `API.md`、`SKILL.md` 这类名称式/简写引用（它们不是路径，按名检索即可）。

## 先读

1. [`../STATUS.md`](../STATUS.md) — 现在是什么状态、多少、到哪一步（数字唯一源）
2. [`../DESIGN.md`](../DESIGN.md) — 原则、不变量、§ 设计树索引、不做清单
3. [`status/项目导览.md`](status/项目导览.md) — 概念地图与词汇表（新人入口）
4. [`../NEXT_STEPS.md`](../NEXT_STEPS.md) — 接下来做什么（含未闭环风险）

## 根级文档

| 文档 | 内容 |
|---|---|
| [`../STATUS.md`](../STATUS.md) | 版本 / 质量现状 / 门禁 / 里程碑（覆写式，数字唯一源） |
| [`../NEXT_STEPS.md`](../NEXT_STEPS.md) | 本期任务 / 待设计池 / 未闭环风险 / 决策记录 |
| [`../DESIGN.md`](../DESIGN.md) | 设计合同总览：原则 / 不变量 / § 索引 / 不做清单 |
| [`../AGENTS.md`](../AGENTS.md) | AI agent 指引唯一来源（命令 / 代码地图 / 纪律 / 边界） |
| [`../CHANGELOG.md`](../CHANGELOG.md) | 版本级事实（最小版；用户特性文案在 web `/changelog`） |

## 四区

| 区 | 索引 | 说明 |
|---|---|---|
| **status 现状** | [`status/README.md`](status/README.md) | 功能状态总表 + 3 篇参考文档（项目导览 / 看门狗调参 / DEPLOY）；不属设计合同 |
| **design 设计** | [`../DESIGN.md`](../DESIGN.md) 的「设计树索引」 | 17 份 § 设计合同：§1 总览与启动链 / §2 API / §3 工程 / §4–§17 一机制一篇（ContextPipeline、看护、Intermind、工具目录、blurb 策展、blurb 管理面、sidecar 自启、记忆召回、核心运行时、记忆存储与向量索引、工具系统、通信协议、配置与数据目录、错误与安全） |
| **next 下一步** | [`../NEXT_STEPS.md`](../NEXT_STEPS.md) | 计划与未决事项；完成即迁 status，废弃则写 legacy |
| **legacy 历史** | [`legacy/README.md`](legacy/README.md) | 冻结历史：49 篇（plans / 废止 specs / reviews / issue / phase4 报告 / 路线图快照）+ 结局台账；只增不改 |

## 支撑材料（不属四区）

| 路径 | 说明 |
|---|---|
| [`references/`](references/) | 外部参考资料（只读；设计输入） |
| [`examples/`](examples/) | 可运行示例（外部插件 hello） |
| `../services/engine/src/plugins/README.md` | 代码区插件文档（随代码维护） |
| `../packages/skills/core/SKILL.md` | 内置技能定义（代码资产） |
| `../spikes/001-mcp-integration/README.md` | 一次性技术验证（throwaway，历史参考） |
| web `/changelog`（`apps/web/content/changelog.ts`） | 用户可见更新日志；与根 `CHANGELOG.md` 分工：前者特性文案，后者版本事实，两者不互抄 |

> 上表里 `services/…`、`packages/…`、`spikes/…` 三行是**代码区 3 篇**：归属随各自代码维护，docs 侧只登记路径与用途，不计入 docs 篇数，也不上 `check-docs` 的登记/台账检查。

## 维护规则

1. **status 与代码同步**：功能/机制变更时，同一提交内更新对应 status 文档或 § 设计文档，并刷新其"最后对账/verified"。
2. **next 只放未实施项**：完成即从 `NEXT_STEPS.md` 删除并更新 status/CHANGELOG；放弃即删除并写 legacy（结局=未实施（放弃））。
3. **design 定稿即冻结**：正文不再改写；结构变更用追加修订（带日期）或新文 + `superseded by`。
4. **legacy 只增不改**：迁入时写文首状态行并在 `legacy/README.md` 台账登记；正文不改，只允许追加编者注。
5. **迁移用 `git mv`**，同提交更新索引与所有引用；迁移后跑 `pnpm docs:check`。
6. **单一权威**：数字只写 `STATUS.md`；设计只写 `docs/design/`；计划只写 `NEXT_STEPS.md`；历史只写 `docs/legacy/`。新增重复维护点视为缺陷。

## 校验

```sh
pnpm docs:check    # check-design（P0 结构 / 索引 / code 归属）+ check-docs（链接 / 登记 / 旧路径 / legacy 台账）
node tools/check-design.mjs --history --strict   # P1 代码↔设计同提交纪律（发布/合并前）
```

## 与旧版文档的对应

2026-11-10 迁移：原档案区（plans / specs / reviews）整体迁入 `docs/legacy/`；原 issues、references 目录分别并入 legacy 与 references；原《架构文档》《API》《开发指南》与 3 篇机制设计、5 篇现行 spec 统一并入 `docs/design/`（§1–§11）。同日二次拆分：原《架构文档》§4–§9 按机制迁出为 **§12–§17**（§12 核心运行时 / §13 记忆存储与向量索引 / §14 工具系统 / §15 通信协议 / §16 配置与数据目录 / §17 错误处理、安全模型与已知限制），§1 收敛为总览 + 启动链 + 机制索引——§12–§17 是同一批机制的**机制合同**（不在原 §1 里重复维护），跨文档引用一律改指新 §。旧→新路径映射见 [`legacy/README.md`](legacy/README.md)。

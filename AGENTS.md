# AGENTS.md

> 本文件是本仓库 AI agent 指引的**唯一来源**；新增指引只改这里，不要再建 `CLAUDE.md` / Cursor rules / 多份规则文件。
> 所有数字（测试数 / 门禁结果 / 版本状态）以 [STATUS.md](STATUS.md) 为准，本文件不复述。

## 项目速览

- CloudMind-Zome：**本地运行、单用户**的"数字生命 / 人形"系统——每个 Agent 有独立人格（SOUL.md）、经验档案（MIND.md）、记忆与工具，不是聊天框套壳。
- 形态：`services/engine`（Fastify 引擎，`127.0.0.1:8848`）+ `apps/web`（Nuxt 前端，`:3000`）+ 可选 `crates/zome-sidecar`（Rust HNSW 向量侧车，gRPC `127.0.0.1:50051`）。
- 数据：默认 `~/.cloudmind-zome`，`CLOUDMIND_DATA_DIR` 可覆盖；无数据库，per-Agent JSON/JSONL。
- 唯一生成物：无（`.nuxt/`、`dist/`、`target/` 均构建产物，禁止手改）。

## 技术栈与环境

- Node 22（CI 与 `.nvmrc` 口径；本机可能更新，见 STATUS 复现边界）。
- pnpm 10.33.0（根 `package.json` 的 `packageManager` 固定；本机若无 corepack，用 `npx pnpm@10.33.0` 或全局 pnpm）。
- Windows 是实际运行环境（PowerShell；CI 另有 windows-test job）。
- Rust 1.88 + protoc 27+ 仅构建/运行 sidecar 时需要。

## 命令

```sh
pnpm dev                  # turbo run dev：engine + web + shared(tsc --watch)
pnpm build                # 全部包
pnpm test                 # 全部单测（vitest）
pnpm typecheck / pnpm lint
pnpm verify               # 本地总闸：lint + typecheck + vitest + cargo fmt/clippy/test
pnpm test:e2e             # Playwright（自动起 engine+web）
pnpm docs:check           # 日常门禁 + 操作门禁 + 文档区检查
pnpm check:ops            # 只跑操作门禁
pnpm check:test-count     # 测试数门禁：STATUS.md 声明 ↔ 最近一次 pnpm test 的 JSON 报告
node tools/check-design.mjs --history --strict   # 提交门禁（同提交纪律，发布/合并前）
```

单包：`pnpm --filter @cloudmind/engine test`、`pnpm --filter @cloudmind/web test`。

## 代码地图

| 路径 | 职责 |
|---|---|
| `services/engine/src/bootstrap.ts` | 薄组合根：23 个 Cordis 插件挂载 → 断言 → engine/ready → listen → 关停钩 |
| `services/engine/src/plugins/` | 内部插件（log/config/llm/tools/skills/memory/mind/pipeline/compute/agents/conductor/blueprint/handoff/scheduler/plans/intermind/subagents/perception/invariants/sidecar/watchdog/http/external） |
| `services/engine/src/core/` | AgentWorker、ReAct 循环（react/）、pipeline-factory、工具目录/blurb |
| `services/engine/src/api/` | Fastify REST 路由 + WS（私聊/群聊）+ Swagger |
| `services/engine/src/context/` `memory/` `mind/` `tools/` `provider/` `sidecar/` | 上下文管线 / 记忆 / 心智 / 工具 / LLM / 侧车 |
| `apps/web/` | Nuxt 页面、stores、composables、流式 UI |
| `packages/shared/` | 跨端类型与协议常量（WS/REST DTO 单一来源） |
| `crates/zome-sidecar/` | HNSW 向量索引 + supervisor |
| `tests/e2e/` | Playwright 8 例 |
| `tools/` | 文档门禁脚本 |
| `docs/design/` | 现行设计合同（§N，front-matter `code:` 声明归属） |
| `docs/ops/` | 计划草稿（未定稿，可改可删） |
| `docs/legacy/ops/` | 定稿计划（冻结，只读） |
| `docs/legacy/completed.md` | 完成登记（只增不改） |
| `docs/status/` | 现状参考文档（架构外的操作/导览类） |
| `docs/legacy/` | 冻结历史（只读） |

## 文档地图

- **现在**：根级 `STATUS.md`（数字唯一源）/ `DESIGN.md`（设计合同索引）/ 本文件；`docs/design/`（§ 合同）。
- **未来**：`NEXT_STEPS.md`（唯一待办状态板：当前操作 / 排队操作 / 待设计池）/ `docs/ops/`（计划草稿）/ `docs/legacy/ops/`（定稿计划，冻结）。
- **过去**：`docs/legacy/`（历史，只读）/ `docs/legacy/completed.md`（完成登记）/ `CHANGELOG.md`（版本事实）。
- 现状参考：`docs/status/`（门禁外，数字以 `STATUS.md` 为准）；完整地图与阅读顺序见 [docs/README.md](docs/README.md)，设计与代码的对应见 [DESIGN.md](DESIGN.md) § 索引。

## 约定（改代码前先读）

- **DESIGN 只存现状**：`DESIGN.md` 与 `docs/design/` 不写修订历史/未来计划；行为变了同提交改现行设计（提交门禁检查）。
- **§ 编号永久冻结**：不重排、不复用；新增机制才新增 §，机制退役留空号不复用。
- **操作流程**：想法 → `docs/ops/` 草稿（可改可删）→ 定稿分配 `OP-xxxx` 冻结进 `docs/legacy/ops/` → `NEXT_STEPS.md` 排队；默认最多一个当前操作（配置 `ops.maxCurrent`）。
- **执行中不能静默取消**：已开始的 OP 先回滚到一致状态或做完；未开始的可只从队列移除。
- **完成三件事同提交**：`NEXT_STEPS.md` 队列移除 + `docs/legacy/completed.md` 加一行 + `CHANGELOG.md` 条目引用 OP 编号。
- **代码与设计同提交**：改了某份 `docs/design/*.md` 的 `code:` 声明的文件，必须同提交改那份文档；确无设计影响时，在提交信息独占一行写 `Design: none`（提交门禁）。
- **数字必须实测**：测试数、体积、SHA 只写 `STATUS.md`，禁止"大概 / 估计"。
- **测试数变更必须过门禁**：测试规模变了 → 跑 `pnpm test`（写 `.tmp/` JSON 报告）→ 更新 `STATUS.md` → `pnpm check:test-count` 全绿。门禁只认报告，不数字面 `test(`。
- **行为变更必须有测试**；测试全绿才算完成。
- **文档迁移用 `git mv`**，同提交更新索引、`verified` 日期与所有引用；不得引用迁移前旧路径（映射见 `docs/legacy/README.md`）。
- **legacy 只增不改**：历史正文不改，只允许追加编者注/状态行；`docs/legacy/ops/` 定稿计划与 `docs/legacy/completed.md` 冻结。
- **提交信息**：`feat(scope): …` / `fix(scope): …` / `docs(scope): …` / `chore: …` / `release: …`。

## 边界

**总是做**

- 改行为就加/改测试，并让 `pnpm test` 全绿
- 数字变了同步 `STATUS.md`；里程碑更新 `NEXT_STEPS.md` / `CHANGELOG.md`
- 提交前扫一遍本机路径、用户名、密钥、真实用户数据

**先问用户**

- `git push`、打 tag、建 Release、改仓库可见性、删库
- 新增依赖
- 破坏性接口变更：REST/WS 契约、配置键、落盘格式

**绝不做**

- 提交本机路径、个人身份信息、密钥、真实用户数据
- 把 `docs/legacy/` 当现行文档修改，或修改已冻结的 OP 计划 / 完成登记
- 手改生成物；`force-push`、重写已发布历史

## 完成后自检

1. `pnpm test`（或对应包测试）全绿。
2. `pnpm docs:check` 全绿；测试数 / 门禁状态与 `STATUS.md` 一致。
3. 操作状态三处一致（`NEXT_STEPS.md` / `docs/legacy/ops/` / `docs/legacy/completed.md`）：`node tools/check-ops.mjs` 全绿。
4. 设计文档与代码同提交（`node tools/check-design.mjs --history --strict`）。
5. 提交里没有本机信息、密钥、真实数据。

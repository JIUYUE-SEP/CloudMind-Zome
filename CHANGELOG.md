# Changelog

格式：版本 — 日期 / 主题；未发布版本置顶并标注「未发布」。只记录**版本级事实**（改了什么、为什么），当前数字与验证状态以 [STATUS.md](STATUS.md) 为准；详细实现见对应提交与 `docs/design/`。用户可见的特性文案在 web 端 `/changelog`（`apps/web/content/changelog.ts`），与本文件分工：本文件记版本事实，不复制特性文案。涉及操作时，条目末尾引用操作编号（OP-xxxx），与 docs/legacy/ops/、docs/legacy/completed.md 对应。

## 2.0.0 — 未发布（文档体系落地）

> 发布物：暂无正式发布（本地 Web 应用）。验证状态：见 [STATUS.md](STATUS.md)「质量现状」。

- **文档体系 v0.3.1**：升级到模板 v0.3.1 模型——设计文档去状态化（front-matter 只留 id/title/verified/code；DESIGN 索引四列）、新增 OP 操作队列（docs/ops 草稿 → docs/legacy/ops 定稿冻结 → NEXT_STEPS 排队 → docs/legacy/completed.md 完成登记）、门禁拆为日常门禁 + 操作门禁 + 提交门禁（OP-0001）。
- **门禁**：check-design.mjs 升 v0.3（四列索引 / § 空号语义 / 批量提交门禁）；新增 check-ops.mjs；check-docs.mjs 适配 v0.3 legacy 模型；CI 增加文档门禁与提交门禁步骤。
- **代码修复批次 1（OP-0002）**：K12 设置弹窗保存不再覆盖 `sidecarAutoStart`；K11 `turn.end` 单发守卫；K3 心跳随流式 delta 节流刷新；K5 归档写入幂等 + recall 按 id 去重；K6 scheduler 字段级写入 + 执行期防重；K1 swarm 429 续跑上限 8 次；K9-B `PROTECTED_FILES` 扩到 11 名（K15 为文档项已回填）。7 项独立提交，新增 17 例 engine 测试 + 4 例 web 测试。
- **代码修复批次 2（OP-0003）**：K13 MIND 经验沉淀按 agent 串行化；K16 step 落盘失败按已写 id 回滚；K17 群聊 WS 监听前移（ready 前帧缓冲）；K18 `PUT /scheduler` 校验 `enabled` 类型与非空串；K19 群聊成员 id 归一；K20 blurb 用户编辑保护下移到写周期内复检；K21 sidecar 关停与在途自启同步；K22 Provider 连接测试 OpenAI 分支统一 30s 上限。7 项独立提交，新增 20 例 engine 测试。
- **代码修复批次 3a（OP-0004）**：K14 人工拍板 D2——中断半截消息保留在热存储/下一轮上下文/话题/压缩摘要，但不进 L4 语义索引；K2 止血——L5 注入与 `usedSkills` 恢复按 `source_id` 场景过滤（压缩仍单桶，分桶根治见 NEXT_STEPS R9）。两处均带测试，新增 4 例。
- **代码修复批次 3b（OP-0005）**：K9-A 收窄——`edit_file` 与 `write_file` 同构，只能改 Agent 工作区 `files/` 子目录，关闭 SOUL.md / MIND.md / `_compressed/*.md` / `plugins.yml` 的改写旁路；保护名单保留为纵深防御。16 例既有测试重基 + 5 例新增。
- **话题场景分桶（OP-0006）**：K2 根治阶段 1+2——`topic-state.json` 增 `openBySource`（旧单桶兼容读、不升 schemaVersion）；TopicTracker/AgentWorker/对账全链路按场景（sourceId）分桶，独立切段/裁判/压缩，空闲 24h 自动收尾，worker 替换逐桶恢复；L5 只注入当前场景。新增 13 例 engine 测试。
- **跨场景召回（OP-0007）**：`recall` 工具输出标注来源/跨对话提示；跨场景摘要自动召回（默认开，agent 级 `crossSceneRecall` 可关）——当前场景 L5 不足或命中跨场景指代时，取其他场景最近 1–2 条摘要以「在另一个对话里」注入。新增 5 例 engine 测试。
- **历史整理**：原 `docs/archive` 迁入 `docs/legacy`（49 篇，逐篇标结局）；原 `docs/status/README.md` 拆分进 `STATUS` / `NEXT_STEPS` / `docs/legacy/README.md` 后整篇留档。
- **测试**：2026-11-12 全量复跑——engine 189 文件 / 1894 用例（1893 通过 / 1 跳过）、web 41 文件 / 313 用例（Node 26 下 31 例既有环境失败，见 STATUS「复现边界」）、e2e 8 例。

---
id: 14
title: "工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）"
status: 现行
since: 2.0.0
verified: 2026-11-10
code: ["services/engine/src/tools/builtin/index.ts", "services/engine/src/tools/mcp/wrapper.ts", "services/engine/src/subagent/puppet-models.ts", "services/engine/src/tools/mcp/client-manager.ts"]
supersedes: []
superseded_by: null
---

# 工具系统（内置工具 / 审批 / 执行上限 / MCP / 傀儡型号）

> 本文是 §14 设计合同；总览与不变量见 [DESIGN.md](../../DESIGN.md)，当前数字见 `STATUS.md`，历史见 `docs/legacy/`。
> 2026-11-10 对账修正：§7 补 MCP 启动期退避重试、MCP 绕过 agent 白名单特例与 task/list 已知限制；§1 `bash` 审批列补"可本会话免问"、五件清单改指 §2 唯一维护点；§2 标注 timeoutMs 声明唯一维护点；`code:` 归属补 `client-manager.ts`。
> 2026-11-10 代码审计回填：`dispatch_subagent_batch` 的 `timeoutMs` 是计划时长而非硬上限（无总时限/clamp，429 续跑可延长），已登记为已知限制。

> 拆自 §1《系统总览与启动链》原 §4.6（工具系统，2026-11-10 按机制拆分；内容不删减，只重写节内编号与跨文档引用）。
> 一句话边界：本文管「有哪些工具、谁能用、要不要批、能跑多久」；动态工具的目录化与 blurb 见 §7《动态工具按需目录》、§8《动态工具 blurb LLM 策展》、§9《blurb 管理面 v3》，审批帧怎么走 WS 见 §15《通信协议（WebSocket / 群聊路由）》，写路径的安全判定见 §17《错误处理、安全模型与已知限制》。

## 1. 内置工具

内置工具位于 `services/engine/src/tools/builtin/`，按 `agentConfig.tools` 名单启用：

| 工具 | 文件 | 审批 | 功能 |
|---|---|---|---|
| `read_file` | `builtin/read.ts` | 否 | 读取工作区文件 |
| `write_file` | `builtin/write.ts` | 是（不可免问） | 写入工作区 `files/` 子目录 |
| `edit_file` | `builtin/edit_file.ts` | 是（不可免问） | oldString/newString 唯一匹配替换 |
| `list_files` | `builtin/list_files.ts` | 否 | 列目录（`recursive` 参数未实现） |
| `bash` | `builtin/bash.ts` | 是（可本会话免问） | 白名单命令，禁 shell 元字符与脚本执行 |
| `run_command` | `builtin/run_command.ts` | 是（不可免问） | **无沙箱**任意 shell，timeout 上限 600s |
| `dispatch_subagent` | `builtin/dispatch_subagent.ts` | 是（不可免问） | 借用其他 Agent（delegate）或派一次性傀儡分身（puppet）执行子任务（前台/后台；后台任务持久化、lost 语义、输出双轨、可 resume）；kind=puppet 可选 `puppetModel` 型号——persona 片段注入傀儡基础设定、推荐工具白名单按交集窄化（型号不存在/交集为空返回明确错误） |
| `dispatch_subagent_batch` | `builtin/dispatch_subagent_batch.ts` | 是（不可免问） | swarm 批量派发：模板 × ≤16 items 全傀儡（无审批桥接，写类 fail-closed）；burst 坡道 + 429 限流自适应续跑；结果 XML 原位聚合 |
| `skill` | `builtin/skill.ts` | 否（只读） | 按名取技能规程正文（SKILL.md 原样）；不存在返回可用列表（fail-closed）；调用记录落 skill-history.jsonl |
| `web_search` | `builtin/web-search.ts` | 是（可本会话免问） | Tavily 联网搜索（`tavilyApiKey` 来自系统设置），返回 title/url/content 紧凑列表（content 截断 ~500 字符、总输出 ≤ ~4000 字符）；未配置 key 时返回明确错误；10s 超时 |
| `generate_image` | `builtin/generate_image.ts` | 是（可本会话免问） | 调用生图 Provider 生成图片并落盘 `files/images/`（url 结果 15s 下载 / 20MB 上限 / png/jpeg/webp/gif 白名单；data/base64 直接解码写盘；下载失败回退 `persisted:false` + `sourceUrl`；未配置生图 provider 返回配置指引） |
| `send_private_message` | `builtin/send_private_message.ts` | 否（审计留痕） | Intermind 人形间私信：写信进双方 intermind 会话并触发接收方感知回合（搭车回合回信不唤醒）；免审批但需白名单授权；傀儡上下文硬拒（傀儡无社交权） |
| `read_private_messages` | `builtin/read_private_messages.ts` | 否（只读） | Intermind 读全文：从本 agent 的 `intermind:<from>` 会话读完整来往信件（含方向/时间/全文）；免审批但需白名单授权；傀儡上下文硬拒；对端无会话返回空列表 |
| `recall` | `builtin/recall.ts` | 否（只读） | 回忆工具（上阁楼）：topics 浏览压缩档目录（label/起止时间/msgCount，时间倒序分页）+ read 按 topicId/关键词取归档原文（带时间戳，分页 + 翻页指引）；单条/总输出截断护栏；免审批、需白名单授权；傀儡硬禁（傀儡无记忆）；L4 排除语义不受影响 |
| `load_tool` | `builtin/load_tool.ts` | 否（只读元数据） | 按需工具目录取回入口：把 `mcp__`/`ext__` 动态工具的完整说明与参数 schema 注入本会话后续步骤（loaded set LRU 16）；未知名/内置名 fail-closed，任一非法整体不写 loaded set |

## 2. 工具执行上限声明（`Tool.timeoutMs`，P3）

可选字段，工具自报单次执行的最长阻塞时长，只影响看护判定、不产生实际中断（真正的超时由工具自己实现）。看门狗在工具执行期间按 `max(停滞阈值, timeoutMs + 60s 宽限)` 放宽——不声明的话，`run_command` 跑满 600s（它自己的合法上限）会被当成卡死杀掉。已声明：`bash` 30s、`run_command` 600s、`web_search` 10s、`dispatch_subagent` / `_batch` 前台上限 300s、MCP 包装按 server 的 `callTimeoutMs`（或协议缺省）。`generate_image` 已声明 120s（`IMAGE_GENERATE_TIMEOUT_MS`，provider 层 timeout 与 maxRetries=0 共用；2026-11-05 审计 P1-6）。本文是该声明清单的**唯一维护点**；看护消费口径（阈值放宽公式）见 §5《后台看护（心跳 + 语义审查）》§4.4。**已知限制**：`dispatch_subagent_batch` 的 300s 是「前台计划时长」而非硬上限——工具自身无总时限、`timeoutMs` 参数无 `.max()`，并发封顶/429 续跑可让实际阻塞远超 300s（2026-11-10 代码审计 C3-02，待修）。

## 3. 工具审批

标记 `requiresApproval` 的工具（write_file / edit_file / bash / run_command / dispatch_subagent / dispatch_subagent_batch / web_search / generate_image）执行前需人工审批——交互式 WS 会话中前端弹出 inline 确认（`tool.approval_request` → `tool.approval`，60s 超时视为拒绝，可选"本会话不再询问"）；其中不可「本会话免问」的工具清单见 §2《REST / WebSocket 接口合同》的「不可『本会话免问』的工具」唯一维护点（本文不复制）——裸 shell、写操作与跨 agent 派发在其中，remember 一次 = 放行一切，一律每次批；不在该清单的审批工具（如 `bash`、`web_search`、`generate_image`）可「本会话免问」；无审批通道的调用方（定时任务、蓝图、subagent）一律拒绝。`send_private_message` 是社交动作：免审批、需白名单显式授权、每次写信写 warn 级审计（谁给谁写了什么，内容摘要截 200）。

## 4. 全部信任开关（`AgentConfig.trustAllTools`）

agent 级开关，缺省 `false`（安全默认）。开启后该 agent 的需审批工具在**有审批通道**时自动批准（含不可免问五工具——用户明确信任即放行，这正是开关的意义），不再询问前端；每次自动放行写审计事件 `trusted-auto-approve`（工具名 + 参数摘要，沿用既有脱敏）——用户主权最终体现，审计留痕。无审批通道的路径（定时任务、蓝图、无桥接 subagent/后台傀儡）不受开关影响，仍 fail-closed 拒绝，防止静默越权。

## 5. Puppet 型号库（`subagent/puppet-models.ts`）

型号 = 命名预设包（`{ name, description, personaSnippet, suggestedTools? }`）。内置四型号（规划师/码农/调研员/审查员，代码常量）；自定义走 `DATA_DIR/puppet-models/*.json`（每型号一文件，zod 字段校验，坏文件跳过 warn，缺失目录按空），同名自定义覆盖内置并 warn（用户主权）。`dispatch_subagent` 的 `kind=puppet` 可选 `puppetModel`：persona 片段拼入傀儡基础设定（不改变傀儡制语义——仍无 SOUL/无 MIND）；`suggestedTools` 有值时傀儡最终工具 = 调用方 agent 白名单 ∩ 型号推荐（只窄化绝不扩权，交集为空拒绝派遣并明确报错）；型号不存在返回明确错误并列出可用型号。只读端点 `GET /puppet-models`（每项带 `source: builtin/custom`），第一版无 CRUD 写端点。

## 6. 写入限制

`write_file` 通过路径解析限制只能写入工作区 `files/` 子目录；`write_file`/`edit_file` 共同保护 `agent.json`、`messages.jsonl`、`scheduler.jsonl`、`memories.jsonl`、`actions.jsonl`、`config.json`、`.master-key` 等关键文件。

## 7. MCP 工具（`tools/mcp/`）

`DATA_DIR/mcp-servers.json` 配置 stdio server，engine 启动连接（单 server 失败降级不阻塞整体）；启动期连接失败的 server 进入低频退避重试（30s 起、×2 封顶 5min，连上即停，告警按窗口折叠，engine 关停即清），工具注册在恢复前保留。每个 MCP tool 包装为 `mcp__<server>__<tool>` 命名工具（白名单字符 + 下划线折叠，64 字符封顶 FNV-1a 哈希后缀；同名冲突跳过记 warn），与内置工具同管线注入。**白名单特例**：仅内置/外部工具受 `agentConfig.tools` 白名单约束；已配置 MCP server 的 `mcp__` 工具对全部 agent 注入（配置即全局可用）。审批 fail-closed：仅 `readOnlyHint===true` 免审批；`toolOverrides` 按限定名覆盖（显式免审批 / 强制审批 / `allowRemember` 放行——`mcp__` 前缀默认禁「本会话免问」）。调用失败自愈封顶一次（ping 探活分流 + single-flight 重连后重试，at-least-once 取舍）；server 断线工具保注册（调用时重连）。Windows 经 shim 启动并清理进程树。**已知限制**：task 化（`execution.taskSupport=required`）MCP 工具暂不注册；`tools/list` 分页 100 页 / 单 server 1000 条封顶截断；迟到连上的 MCP server 的工具对已创建的 worker 不可见，需等 worker 重建（见 §7 决策 6）。

## 8. 相邻设计合同

- `Tool.timeoutMs` 的消费方（看护怎么放宽判定）：§5《后台看护（心跳 + 语义审查）》
- 动态工具（`mcp__`/`ext__`）不进 L6 全量而走目录：§7《动态工具按需目录》；目录 blurb 的 LLM 策展与管理面：§8《动态工具 blurb LLM 策展》、§9《blurb 管理面 v3》
- 审批请求/回执的帧形状：§15《通信协议（WebSocket / 群聊路由）》
- 写路径的 realpath 二次判定与其余安全取舍：§17《错误处理、安全模型与已知限制》

import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { renameWithRetry } from "../../plugins/memory/document-store.js";
import { resolveProjectPath } from "../project-paths.js";
import type { Tool, ToolContext, ToolResult } from "../types.js";

/**
 * 引擎自管状态文件名单，工具写/改一律拦截（与 edit_file.ts 共用，语义一致）。
 * K9-B：除配置/消息/记忆等既有状态文件外，归档（messages_archived.jsonl，归档
 * 只增不减、是压缩档损坏时的最后防线）、用量审计（llm_calls.jsonl）、启动对账
 * 与换班控制面（topic-state.json / handoff-state.json）同为引擎自管状态——
 * 这些文件只应由引擎自身写入或归档，工具一律拒改。
 */
export const PROTECTED_FILES = new Set([
  "agent.json",
  "messages.jsonl",
  "scheduler.jsonl",
  "memories.jsonl",
  "actions.jsonl",
  "config.json",
  ".master-key",
  "messages_archived.jsonl",
  "llm_calls.jsonl",
  "topic-state.json",
  "handoff-state.json",
]);

async function resolveAllowedWritePath(
  workspaceDir: string,
  filePath: string,
): Promise<{ fullPath: string; relativePath: string }> {
  if (path.isAbsolute(filePath)) {
    throw new Error("absolute paths are not allowed");
  }

  const normalized = path.normalize(filePath);
  const basename = path.basename(normalized).toLowerCase();
  if (PROTECTED_FILES.has(basename)) {
    throw new Error(`cannot write protected file: ${filePath}`);
  }

  // P2-1：fallback 复用 resolveProjectPath（realpath 二次比较堵 junction/
  // symlink 写穿，安全 review 路径 Major-2；win32 小写比较顺带对齐 Minor-1，
  // 词法-only 的前缀比较已删）。root 仍是 workspaceDir/files（行为不变）；
  // files/ 可能尚不存在（首次写入），先建目录让 realpath 可解析
  const filesDir = path.join(workspaceDir, "files");
  await fs.mkdir(filesDir, { recursive: true });
  const fullPath = await resolveProjectPath(filesDir, normalized);
  return { fullPath, relativePath: normalized };
}

export const writeTool: Tool = {
  name: "write_file",
  description: "Write content to a file under the workspace files/ directory",
  parameters: z.object({
    path: z.string(),
    content: z.string(),
  }),
  accesses: [{ resource: "file", action: "write" }],
  requiresApproval: true,
  async execute(ctx: ToolContext, args: unknown): Promise<ToolResult> {
    const { path: filePath, content } = args as { path: string; content: string };
    try {
      // M16：写路径恒走 files/ 子目录限制（ToolContext.projectRoot 不再影响 write_file；
      // 该字段保留给 read/edit/run/list 的 `?? workspaceDir` 兜底）
      const { fullPath, relativePath } = await resolveAllowedWritePath(ctx.workspaceDir, filePath);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      // 原子写：先写 tmp 再 rename，避免写一半崩溃留下半截文件
      const tmpPath = `${fullPath}.tmp`;
      await fs.writeFile(tmpPath, content, "utf-8");
      await renameWithRetry(tmpPath, fullPath);
      return { success: true, output: `Wrote ${relativePath}` };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  },
};

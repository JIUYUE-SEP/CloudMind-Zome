import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { renameWithRetry } from "../../plugins/memory/document-store.js";
import { resolveProjectPath } from "../project-paths.js";
import { PROTECTED_FILES } from "./write.js";
import type { Tool, ToolContext, ToolResult } from "../types.js";

const parameters = z.object({
  path: z.string(),
  oldString: z.string(),
  newString: z.string(),
});

function countOccurrences(content: string, search: string): number {
  if (search.length === 0) {
    return content.length + 1;
  }

  let count = 0;
  let position = 0;

  while ((position = content.indexOf(search, position)) !== -1) {
    count += 1;
    position += search.length;
  }

  return count;
}

/**
 * K9-A（OP-0005）：与 write_file 同构的写边界——根恒为 workspaceDir/files，
 * 忽略 ctx.projectRoot（该字段保留给 read/run/list 的 `?? workspaceDir` 兜底语义）。
 * 绝对路径拒绝 + PROTECTED_FILES basename 检查保留为纵深防御（files/ 内同名文件
 * 同样拒改）；路径逃逸（含 symlink/junction 写穿）由 resolveProjectPath 的
 * realpath 二次包含判定兜底。
 */
async function resolveEditPath(
  workspaceDir: string,
  filePath: string,
): Promise<{ fullPath: string; relativePath: string }> {
  if (path.isAbsolute(filePath)) {
    throw new Error("absolute paths are not allowed");
  }

  const normalized = path.normalize(filePath);
  const basename = path.basename(normalized).toLowerCase();
  if (PROTECTED_FILES.has(basename)) {
    throw new Error(`cannot edit protected file: ${filePath}`);
  }

  // files/ 可能尚不存在（首次编辑前还没写过文件）：先建目录让 realpath 可解析
  const filesDir = path.join(workspaceDir, "files");
  await fs.mkdir(filesDir, { recursive: true });
  const fullPath = await resolveProjectPath(filesDir, normalized);
  return { fullPath, relativePath: normalized };
}

export const editFileTool: Tool = {
  name: "edit_file",
  description: "Replace a unique occurrence of oldString with newString in a file under the workspace files/ directory",
  parameters,
  accesses: [{ resource: "file", action: "write" }],
  requiresApproval: true,
  async execute(ctx: ToolContext, args: unknown): Promise<ToolResult> {
    // K9-A：根恒为 workspaceDir/files（与 write_file 同构）；ctx.projectRoot 被
    // 忽略——该字段保留给 read/run/list 的 `?? workspaceDir` 兜底语义。
    try {
      const { path: filePath, oldString, newString } = parameters.parse(args);

      if (oldString === "") {
        return { success: false, error: "oldString must not be empty" };
      }

      const { fullPath } = await resolveEditPath(ctx.workspaceDir, filePath);
      const content = await fs.readFile(fullPath, "utf-8");
      const occurrences = countOccurrences(content, oldString);

      if (occurrences === 0) {
        return { success: false, error: `oldString not found in ${filePath}` };
      }

      if (occurrences > 1) {
        return {
          success: false,
          error: `oldString is not unique in ${filePath} (${occurrences} occurrences)`,
        };
      }

      const updated = content.replace(oldString, () => newString);
      // 原子写：先写 tmp 再 rename，避免写一半崩溃留下半截文件
      const tmpPath = `${fullPath}.tmp`;
      await fs.writeFile(tmpPath, updated, "utf-8");
      await renameWithRetry(tmpPath, fullPath);
      return { success: true, output: `Edited ${filePath}` };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};

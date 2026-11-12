import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { editFileTool } from "../../src/tools/builtin/edit_file.js";
import type { ToolContext } from "../../src/tools/types.js";

function makeCtx(workspaceDir: string, projectRoot?: string): ToolContext {
  return {
    agentId: "test-agent",
    workspaceDir,
    approve: async () => true,
    projectRoot,
  };
}

describe("editFileTool", () => {
  let workspaceDir: string;
  let projectRoot: string;
  let filesDir: string;

  beforeEach(() => {
    workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-edit-"));
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), "engine-project-edit-"));
    filesDir = path.join(workspaceDir, "files");
    fs.mkdirSync(filesDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it("replaces a unique oldString", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "hello world");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.txt",
      oldString: "hello",
      newString: "hi",
    });

    expect(result.success).toBe(true);
    expect(fs.readFileSync(filePath, "utf-8")).toBe("hi world");
  });

  it("fails when oldString is not found", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "hello world");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.txt",
      oldString: "missing",
      newString: "replacement",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("oldString not found in sample.txt");
  });

  it("fails when oldString is not unique", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "foo bar foo");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.txt",
      oldString: "foo",
      newString: "baz",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("oldString is not unique in sample.txt (2 occurrences)");
  });

  it("fails when oldString is empty", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "hello world");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.txt",
      oldString: "",
      newString: "replacement",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("oldString must not be empty");
    expect(fs.readFileSync(filePath, "utf-8")).toBe("hello world");
  });

  it("does not interpret $ in newString as a replacement pattern", async () => {
    const filePath = path.join(filesDir, "sample.ts");
    fs.writeFileSync(filePath, "function count() { return 1; }");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.ts",
      oldString: "return 1;",
      newString: "return $$count;",
    });

    expect(result.success).toBe(true);
    expect(fs.readFileSync(filePath, "utf-8")).toBe(
      "function count() { return $$count; }",
    );
  });

  it("replaces only the first matching occurrence", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "foo bar foo");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sample.txt",
      oldString: "foo bar",
      newString: "baz",
    });

    expect(result.success).toBe(true);
    expect(fs.readFileSync(filePath, "utf-8")).toBe("baz foo");
  });

  it("rejects absolute paths", async () => {
    const filePath = path.join(filesDir, "sample.txt");
    fs.writeFileSync(filePath, "hello world");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: filePath,
      oldString: "hello",
      newString: "hi",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("absolute paths are not allowed");
  });

  it("fails on invalid arguments", async () => {
    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: 123,
      oldString: "x",
      newString: "y",
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Expected string, received number/);
  });

  it("does not modify files outside project root via path traversal", async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-outside-"));
    const outsideFile = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(outsideFile, "secret");

    const relativeToProject = path.relative(filesDir, outsideFile);

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: relativeToProject,
      oldString: "secret",
      newString: "hacked",
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/path traversal detected|absolute paths are not allowed/);
    expect(fs.readFileSync(outsideFile, "utf-8")).toBe("secret");

    fs.rmSync(outsideDir, { recursive: true, force: true });
  });

  it("rejects editing protected files (M17, 与 write_file 同名单同语义)", async () => {
    const filePath = path.join(filesDir, "agent.json");
    fs.writeFileSync(filePath, '{"name":"a"}');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "agent.json",
      oldString: '"a"',
      newString: '"b"',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: agent.json");
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"name":"a"}');
  });

  it("rejects protected files by basename even under a subdirectory", async () => {
    const sub = path.join(filesDir, "sub");
    fs.mkdirSync(sub);
    const filePath = path.join(sub, "config.json");
    fs.writeFileSync(filePath, "{}");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "sub/config.json",
      oldString: "{}",
      newString: '{"x":1}',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: sub/config.json");
    expect(fs.readFileSync(filePath, "utf-8")).toBe("{}");
  });

  it("拒绝改写归档文件 messages_archived.jsonl", async () => {
    const filePath = path.join(filesDir, "messages_archived.jsonl");
    fs.writeFileSync(filePath, '{"id":"m1"}\n');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "messages_archived.jsonl",
      oldString: '"m1"',
      newString: '"m2"',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: messages_archived.jsonl");
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"id":"m1"}\n');
  });

  it("拒绝改写用量审计文件 llm_calls.jsonl", async () => {
    const filePath = path.join(filesDir, "llm_calls.jsonl");
    fs.writeFileSync(filePath, '{"model":"m"}\n');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "llm_calls.jsonl",
      oldString: '"m"',
      newString: '"x"',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: llm_calls.jsonl");
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"model":"m"}\n');
  });

  it("拒绝改写话题对账状态文件 topic-state.json", async () => {
    const filePath = path.join(filesDir, "topic-state.json");
    fs.writeFileSync(filePath, '{"open":null}');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "topic-state.json",
      oldString: "null",
      newString: "{}",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: topic-state.json");
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"open":null}');
  });

  it("拒绝改写换班控制面文件 handoff-state.json", async () => {
    const filePath = path.join(filesDir, "handoff-state.json");
    fs.writeFileSync(filePath, '{"records":[]}');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "handoff-state.json",
      oldString: "[]",
      newString: "[1]",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("cannot edit protected file: handoff-state.json");
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"records":[]}');
  });

  it("子目录下同名保护文件也按 basename 拒绝", async () => {
    const sub = path.join(filesDir, "nested", "agent-data");
    fs.mkdirSync(sub, { recursive: true });
    const filePath = path.join(sub, "handoff-state.json");
    fs.writeFileSync(filePath, '{"records":[]}');

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "nested/agent-data/handoff-state.json",
      oldString: "[]",
      newString: "[1]",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      "cannot edit protected file: nested/agent-data/handoff-state.json",
    );
    expect(fs.readFileSync(filePath, "utf-8")).toBe('{"records":[]}');
  });

  // —— K9-A（OP-0005）：edit_file 收窄到 workspaceDir/files ——

  it("K9-A：files/ 内正常编辑成功，且忽略 ctx.projectRoot", async () => {
    fs.mkdirSync(path.join(filesDir, "docs"), { recursive: true });
    const target = path.join(filesDir, "docs", "note.txt");
    fs.writeFileSync(target, "hello files");
    // projectRoot 下放同名文件：收窄后只能改 files/ 的那份
    fs.writeFileSync(path.join(projectRoot, "note.txt"), "hello project");

    const ctx = makeCtx(workspaceDir, projectRoot);
    const result = await editFileTool.execute(ctx, {
      path: "docs/note.txt",
      oldString: "hello",
      newString: "hi",
    });

    expect(result.success).toBe(true);
    expect(fs.readFileSync(target, "utf-8")).toBe("hi files");
    expect(fs.readFileSync(path.join(projectRoot, "note.txt"), "utf-8")).toBe("hello project");
  });

  it("K9-A：../SOUL.md 路径逃逸被拒，工作区根人格文件不被改写", async () => {
    const soul = path.join(workspaceDir, "SOUL.md");
    fs.writeFileSync(soul, "# soul");

    const result = await editFileTool.execute(makeCtx(workspaceDir, projectRoot), {
      path: "../SOUL.md",
      oldString: "# soul",
      newString: "# hacked",
    });

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/path traversal detected/);
    expect(fs.readFileSync(soul, "utf-8")).toBe("# soul");
  });

  it("K9-A：绝对路径被拒（指向工作区根人格文件的绝对路径同样拒）", async () => {
    const soul = path.join(workspaceDir, "SOUL.md");
    fs.writeFileSync(soul, "# soul");

    const result = await editFileTool.execute(makeCtx(workspaceDir, projectRoot), {
      path: soul,
      oldString: "# soul",
      newString: "# hacked",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("absolute paths are not allowed");
    expect(fs.readFileSync(soul, "utf-8")).toBe("# soul");
  });

  it("K9-A：工作区根 SOUL.md / MIND.md 不在 files/ 下——相对路径不可达", async () => {
    const soulRoot = path.join(workspaceDir, "SOUL.md");
    const mindRoot = path.join(workspaceDir, "MIND.md");
    fs.writeFileSync(soulRoot, "# soul-root");
    fs.writeFileSync(mindRoot, "# mind-root");
    // files/ 内同名文件：收窄后只操作 files/ 副本，绝不回落到工作区根
    fs.writeFileSync(path.join(filesDir, "SOUL.md"), "# soul-files");

    const ctx = makeCtx(workspaceDir, projectRoot);
    // files/MIND.md 不存在 → 失败（不会去读工作区根的 MIND.md）
    const miss = await editFileTool.execute(ctx, {
      path: "MIND.md",
      oldString: "# mind-root",
      newString: "hacked",
    });
    expect(miss.success).toBe(false);

    // files/SOUL.md 存在 → 只改这份
    const hit = await editFileTool.execute(ctx, {
      path: "SOUL.md",
      oldString: "# soul-files",
      newString: "# soul-edited",
    });
    expect(hit.success).toBe(true);
    expect(fs.readFileSync(path.join(filesDir, "SOUL.md"), "utf-8")).toBe("# soul-edited");
    // 工作区根的人格/经验文件毫发无损
    expect(fs.readFileSync(soulRoot, "utf-8")).toBe("# soul-root");
    expect(fs.readFileSync(mindRoot, "utf-8")).toBe("# mind-root");
  });

  it("K9-A：files/ 内的 junction/symlink 逃逸被拒，边界外文件不被改写", async () => {
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "engine-edit-outside-"));
    const outsideFile = path.join(outsideDir, "secret.txt");
    fs.writeFileSync(outsideFile, "secret");
    // junction（Windows 无需管理员）；POSIX 下 type 被忽略即普通 dir symlink
    fs.symlinkSync(outsideDir, path.join(filesDir, "evil"), "junction");
    try {
      const result = await editFileTool.execute(makeCtx(workspaceDir, projectRoot), {
        path: "evil/secret.txt",
        oldString: "secret",
        newString: "hacked",
      });
      expect(result.success).toBe(false);
      expect(result.error).toContain("path traversal detected");
      expect(fs.readFileSync(outsideFile, "utf-8")).toBe("secret");
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ChatMessage } from "@cloudmind/shared";
import {
  clearTopicState,
  loadTopicState,
  saveTopicState,
} from "../../src/memory/topic/state.js";
import { TopicTracker } from "../../src/memory/topic/tracker.js";
import { UnsupportedSchemaVersionError } from "../../src/versioning.js";
import { restoreDataDir } from "../helpers/env.js";

function msg(id: string, role: "user" | "assistant", createdAt: string): ChatMessage {
  return { id, role, content: [{ type: "text", text: `消息 ${id}` }], createdAt };
}

function at(min: number): string {
  return new Date(Date.parse("2026-07-24T10:00:00.000Z") + min * 60_000).toISOString();
}

describe("topic-state 落盘（P1-2）", () => {
  let tmpDir: string;
  let originalDataDir: string | undefined;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "topic-state-test-"));
    originalDataDir = process.env.CLOUDMIND_DATA_DIR;
    process.env.CLOUDMIND_DATA_DIR = tmpDir;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    restoreDataDir(originalDataDir);
  });

  it("save/load roundtrip，文件带 P1-1 版本字段", async () => {
    await saveTopicState("a1", {
      s1: { messageIds: ["m1", "m2"], startedAt: at(0), sourceId: "s1", sourceName: "私聊" },
    });
    const raw = JSON.parse(
      await fs.readFile(path.join(tmpDir, "agents", "a1", "topic-state.json"), "utf-8"),
    ) as Record<string, unknown>;
    expect(raw.schemaVersion).toBe(1);
    // 新写路径：旧 open 字段恒 null，多桶在 openBySource
    expect(raw.open).toBeNull();

    expect(await loadTopicState("a1")).toEqual({
      open: null,
      openBySource: {
        s1: { messageIds: ["m1", "m2"], startedAt: at(0), sourceId: "s1", sourceName: "私聊" },
      },
    });
  });

  it("旧格式（只有单个 open）读取归一为单桶，open 置 null 且不回写", async () => {
    const agentDir = path.join(tmpDir, "agents", "a1");
    await fs.mkdir(agentDir, { recursive: true });
    const filePath = path.join(agentDir, "topic-state.json");
    const raw = JSON.stringify({
      schemaVersion: 1,
      open: { messageIds: ["m1"], startedAt: at(0), sourceId: "s1" },
    });
    await fs.writeFile(filePath, raw, "utf-8");

    const loaded = await loadTopicState("a1");
    expect(loaded).toEqual({
      open: null,
      openBySource: {
        s1: { messageIds: ["m1"], startedAt: at(0), sourceId: "s1" },
      },
    });
    // 归一只在内存，文件原样保留（下次 save 才升级）
    expect(await fs.readFile(filePath, "utf-8")).toBe(raw);
  });

  it("空 sourceId 归一为 default 兜底桶", async () => {
    await saveTopicState("a1", {
      "": { messageIds: ["m1"], startedAt: at(0), sourceId: "" },
    });
    const loaded = await loadTopicState("a1");
    expect(loaded?.openBySource?.default?.messageIds).toEqual(["m1"]);
    expect(loaded?.openBySource?.default?.sourceId).toBe("default");
  });

  it("多桶读写：各场景快照互不覆盖", async () => {
    await saveTopicState("a1", {
      s1: { messageIds: ["m1"], startedAt: at(0), sourceId: "s1" },
      s2: { messageIds: ["m2"], startedAt: at(1), sourceId: "s2", sourceName: "群聊" },
    });
    const loaded = await loadTopicState("a1");
    expect(Object.keys(loaded?.openBySource ?? {})).toEqual(["s1", "s2"]);
    expect(loaded?.openBySource?.s2?.sourceName).toBe("群聊");
  });

  it("pending 与 openBySource 并存：save 不清 pending", async () => {
    const { addPendingSegment } = await import("../../src/memory/topic/state.js");
    await saveTopicState("a1", {
      s1: { messageIds: ["o1"], startedAt: at(0), sourceId: "s1" },
    });
    await addPendingSegment("a1", {
      topicId: "tp_p1",
      messageIds: ["m1"],
      startedAt: at(1),
      endedAt: at(2),
      sourceId: "s1",
      archiveOnly: false,
    });
    await saveTopicState("a1", {
      s1: { messageIds: ["o1", "o2"], startedAt: at(0), sourceId: "s1" },
    });
    const loaded = await loadTopicState("a1");
    expect(loaded?.pending?.map((p) => p.topicId)).toEqual(["tp_p1"]);
    expect(loaded?.openBySource?.s1?.messageIds).toEqual(["o1", "o2"]);
  });

  it("open=null 表示无未关闭话题；clearTopicState 删除状态文件", async () => {
    await saveTopicState("a1", {});
    expect(await loadTopicState("a1")).toEqual({ open: null, openBySource: {} });

    await clearTopicState("a1");
    expect(await loadTopicState("a1")).toBeUndefined();
    // 重复清除安全
    await clearTopicState("a1");
  });

  it("无状态文件时 load 返回 undefined", async () => {
    expect(await loadTopicState("ghost")).toBeUndefined();
  });

  it("损坏文件隔离为 .corrupt-* 并空态启动，不覆盖坏数据（D1，照 handoff A3 同模式）", async () => {
    const agentDir = path.join(tmpDir, "agents", "a1");
    const filePath = path.join(agentDir, "topic-state.json");
    await fs.mkdir(agentDir, { recursive: true });
    await fs.writeFile(filePath, "{ this is not json", "utf-8");

    // 损坏不再上抛：按空态处理（undefined）
    expect(await loadTopicState("a1")).toBeUndefined();

    // 隔离文件生成且损坏内容原样保留；原路径不再占位
    const files = await fs.readdir(agentDir);
    const corrupt = files.find((f) => f.startsWith("topic-state.json.corrupt-"));
    expect(corrupt).toBeDefined();
    expect(await fs.readFile(path.join(agentDir, corrupt!), "utf-8")).toBe("{ this is not json");
    await expect(fs.access(filePath)).rejects.toThrow();

    // 空态启动后可继续 save/load（重建干净文件）
    await saveTopicState("a1", {
      s1: { messageIds: ["m1"], startedAt: at(0), sourceId: "s1" },
    });
    expect((await loadTopicState("a1"))?.openBySource?.s1?.messageIds).toEqual(["m1"]);
  });

  it("F2：高版本文件原样保留且上抛 UnsupportedSchemaVersionError（不隔离、不回空态）", async () => {
    const agentDir = path.join(tmpDir, "agents", "a1");
    const filePath = path.join(agentDir, "topic-state.json");
    await fs.mkdir(agentDir, { recursive: true });
    // v99：由更新版本程序写入——文件没坏，是代码太旧（versioning.ts 契约：不做任何改动）
    const raw = JSON.stringify({ schemaVersion: 99, open: null });
    await fs.writeFile(filePath, raw, "utf-8");

    // 版本错误原样上抛，不被损坏隔离吞掉
    await expect(loadTopicState("a1")).rejects.toThrow(UnsupportedSchemaVersionError);

    // 文件原样保留在原路径，未生成 .corrupt-* 隔离文件
    expect(await fs.readFile(filePath, "utf-8")).toBe(raw);
    const files = await fs.readdir(agentDir);
    expect(files.find((f) => f.startsWith("topic-state.json.corrupt-"))).toBeUndefined();
  });
});

describe("TopicTracker 开放话题快照（P1-2）", () => {
  const config = { enabled: true, windowMinutes: 30, messageThreshold: 5 };

  it("快照随话题累积更新，达到阈值关闭后清空", () => {
    const tracker = new TopicTracker(config);

    expect(tracker.openTopics).toEqual([]);
    tracker.onUserMessage(msg("u1", "user", at(0)), "s1");
    expect(tracker.openTopics).toMatchObject([
      { messageIds: ["u1"], startedAt: at(0), sourceId: "s1" },
    ]);

    tracker.onTurnAppended([msg("a1", "assistant", at(1))], "s1");
    expect(tracker.openTopics[0]?.messageIds).toEqual(["u1", "a1"]);

    // 累积到 5 条（阈值）→ onTurnAppended 关闭话题 → 快照清空
    tracker.onTurnAppended(
      [msg("a2", "assistant", at(2)), msg("a3", "assistant", at(3)), msg("a4", "assistant", at(4))],
      "s1",
    );
    expect(tracker.openTopics).toEqual([]);
  });

  it("多场景各自一个快照，互不覆盖", () => {
    const tracker = new TopicTracker(config);
    tracker.onUserMessage(msg("u1", "user", at(0)), "s1", "私聊");
    tracker.onUserMessage(msg("u2", "user", at(1)), "s2", "群聊");
    const snapshots = tracker.openTopics;
    expect(snapshots).toHaveLength(2);
    expect(snapshots.map((s) => s.sourceId).sort()).toEqual(["s1", "s2"]);
    expect(snapshots.find((s) => s.sourceId === "s2")?.sourceName).toBe("群聊");
  });

  it("enabled=false 时快照恒为空", () => {
    const tracker = new TopicTracker({ ...config, enabled: false });
    tracker.onUserMessage(msg("u1", "user", at(0)), "s1");
    tracker.onTurnAppended([msg("a1", "assistant", at(1))], "s1");
    expect(tracker.openTopics).toEqual([]);
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeCompressedTopic, latestSummaries, latestSummariesFromOtherSources, compressedDir, archivedMessageIds, removeCompressedTopic } from "../../src/memory/topic/store.js";
import type { CompressedTopic } from "../../src/memory/topic/types.js";
import { restoreDataDir } from "../helpers/env.js";

function makeTopic(overrides: Partial<CompressedTopic> = {}): CompressedTopic {
  return {
    topicId: `tp_${Math.random().toString(36).slice(2)}`,
    label: "前端状态管理",
    summary: "话题主题：前端状态管理\n关键结论：\n- 决定用 Zustand",
    keyPoints: ["决定用 Zustand", "持久化用 localStorage"],
    msgIds: ["m1", "m2"],
    msgCount: 2,
    importance: "normal",
    sourceId: "s1",
    sourceName: "与指挥官的私聊",
    compressedAt: "2026-07-21T10:00:00.000Z",
    ...overrides,
  };
}

describe("topic store", () => {
  let tmpDir: string;
  let originalDataDir: string | undefined;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "topic-store-test-"));
    originalDataDir = process.env.CLOUDMIND_DATA_DIR;
    process.env.CLOUDMIND_DATA_DIR = tmpDir;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    restoreDataDir(originalDataDir);
  });

  it("写入压缩档：frontmatter 字段与各分节齐全", async () => {
    const topic = makeTopic();
    const filePath = await writeCompressedTopic("a1", topic);
    const raw = await fs.readFile(filePath, "utf-8");

    expect(raw).toContain("topic_id: " + topic.topicId);
    expect(raw).toContain("label: 前端状态管理");
    expect(raw).toContain("importance: normal");
    expect(raw).toContain("source_id: s1");
    expect(raw).toContain("source_name: 与指挥官的私聊");
    expect(raw).toContain("msg_count: 2");
    expect(raw).toContain("embedding_id:");
    expect(raw).toContain("## Summary");
    expect(raw).toContain("## Key Points");
    expect(raw).toContain("- 决定用 Zustand");
    expect(raw).toContain("## Messages Archived");
    expect(raw).toContain("m1, m2");
  });

  it("latestSummaries 按文件名（topicId 时间戳）倒序取最近 N 个", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", label: "旧话题" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_3000_cccc", label: "最新话题" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", label: "中间话题" }));

    const two = await latestSummaries("a1", 2);
    expect(two).toHaveLength(2);
    expect(two[0].label).toBe("最新话题");
    expect(two[1].label).toBe("中间话题");

    const all = await latestSummaries("a1", 10);
    expect(all).toHaveLength(3);
  });

  it("结构化条目：id/label/text/createdAt 齐全，支撑自然化注入与去重", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_4000_dddd" }));
    const [entry] = await latestSummaries("a1", 1);
    expect(entry.id).toBe("tp_4000_dddd");
    expect(entry.label).toBe("前端状态管理");
    expect(entry.createdAt).toBe("2026-07-21T10:00:00.000Z");
    // text 为摘要正文（不含 [话题摘要] 元信息包装——自然化由注入侧负责）
    expect(entry.text).not.toContain("[话题摘要]");
    expect(entry.text).toContain("话题主题：前端状态管理");
    expect(entry.text).toContain("关键结论");
    expect(entry.text).toContain("决定用 Zustand");
  });

  it("损坏的压缩档跳过不中断", async () => {
    await writeCompressedTopic("a1", makeTopic({ label: "好档" }));
    await fs.writeFile(path.join(compressedDir("a1"), "broken.md"), "这不是压缩档", "utf-8");

    const result = await latestSummaries("a1", 5);
    expect(result).toHaveLength(1);
    expect(result[0].label).toBe("好档");
  });

  it("目录不存在时返回空数组", async () => {
    expect(await latestSummaries("ghost", 2)).toEqual([]);
  });

  it("count<=0 时不读取目录直接返回空", async () => {
    await writeCompressedTopic("a1", makeTopic());
    expect(await latestSummaries("a1", 0)).toEqual([]);
  });

  // P4-b 差异化保留：最近 N 个之外，最近一个 importance=high 的档始终追加注入
  it("高重要常驻：high 档被挤出最近 N 个时仍追加（置末尾，时间倒序不破）", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_high", label: "高重要旧话题", importance: "high" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_n1", label: "新话题一" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_3000_n2", label: "新话题二" }));

    const out = await latestSummaries("a1", 2);
    expect(out.map((t) => t.id)).toEqual(["tp_3000_n2", "tp_2000_n1", "tp_1000_high"]);
    expect(out[2]!.importance).toBe("high");
  });

  it("高重要常驻：high 档已在最近 N 个内时不重复追加", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", label: "旧话题" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_high", label: "高重要新话题", importance: "high" }));

    const out = await latestSummaries("a1", 2);
    expect(out.map((t) => t.id)).toEqual(["tp_2000_high", "tp_1000_aaaa"]);
  });

  it("高重要常驻：多个 high 档只追加最近一个", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_h1", label: "高重要一", importance: "high" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_h2", label: "高重要二", importance: "high" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_3000_n1", label: "新话题一" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_4000_n2", label: "新话题二" }));

    const out = await latestSummaries("a1", 2);
    expect(out.map((t) => t.id)).toEqual(["tp_4000_n2", "tp_3000_n1", "tp_2000_h2"]);
  });

  it("normal 档不常驻：全部 normal 时返回与旧版一致（逐字节不变）", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", label: "旧话题" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", label: "中间话题" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_3000_cccc", label: "最新话题" }));

    const out = await latestSummaries("a1", 2);
    expect(out.map((t) => t.id)).toEqual(["tp_3000_cccc", "tp_2000_bbbb"]);
    expect(out.every((t) => t.importance === "normal")).toBe(true);
  });

  it("存量档（frontmatter 无 importance 行）按 normal 处理：不常驻、不炸", async () => {
    // 手工构造 P4-a 之前的旧格式档（无 importance 行）
    const legacy = [
      "---",
      "schema: 1",
      "topic_id: tp_0500_legacy",
      "embedding_id: ",
      "label: 存量旧话题",
      "source_id: s1",
      "source_name: ",
      "compressed_at: 2026-07-01T10:00:00.000Z",
      "started_at: ",
      "ended_at: ",
      "msg_count: 2",
      "used_skills: ",
      "---",
      "",
      "## Summary",
      "",
      "旧话题摘要",
      "",
      "## Key Points",
      "",
      "- 旧结论",
      "",
      "## Messages Archived",
      "",
      "m1, m2",
      "",
    ].join("\n");
    await fs.mkdir(compressedDir("a1"), { recursive: true });
    await fs.writeFile(path.join(compressedDir("a1"), "tp_0500_legacy.md"), legacy, "utf-8");
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", label: "新话题" }));

    const out = await latestSummaries("a1", 1);
    // 存量档无 importance → 不触发常驻追加；读回条目无 importance 字段
    expect(out.map((t) => t.id)).toEqual(["tp_2000_bbbb"]);
    const all = await latestSummaries("a1", 10);
    expect(all.find((t) => t.id === "tp_0500_legacy")!.importance).toBeUndefined();
  });

  it("archivedMessageIds 汇总全部压缩档的消息 id，重复调用结果一致", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", msgIds: ["m1", "m2"] }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", msgIds: ["m3"] }));

    const first = await archivedMessageIds("a1");
    expect(first).toEqual(new Set(["m1", "m2", "m3"]));
    // 第二次走缓存路径，结果必须一致
    const second = await archivedMessageIds("a1");
    expect(second).toEqual(first);
  });

  it("archivedMessageIds：新写压缩档后 id 集合更新", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", msgIds: ["m1"] }));
    expect(await archivedMessageIds("a1")).toEqual(new Set(["m1"]));

    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", msgIds: ["m2"] }));
    expect(await archivedMessageIds("a1")).toEqual(new Set(["m1", "m2"]));
  });

  it("archivedMessageIds：压缩档删除后 id 集合收缩", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_aaaa", msgIds: ["m1"] }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_bbbb", msgIds: ["m2"] }));
    expect(await archivedMessageIds("a1")).toEqual(new Set(["m1", "m2"]));

    await removeCompressedTopic("a1", "tp_2000_bbbb");
    expect(await archivedMessageIds("a1")).toEqual(new Set(["m1"]));
  });

  // K2 止血（OP-0004）：latestSummaries 增加 sourceId 过滤——话题台账仍单桶，
  // 注入侧按压缩档 frontmatter source_id 只取当前场景；数量按过滤后计。
  it("sourceId 过滤：混合来源下只返回当前来源的最近 N 条，被过滤的档不占名额", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_a1", label: "A 旧话题", sourceId: "A" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_4000_b1", label: "B 中间话题", sourceId: "B" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_5000_a2", label: "A 新话题", sourceId: "A" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_6000_b2", label: "B 最新话题", sourceId: "B" }));

    // 文件序最新的 B 档被跳过，继续向更旧档扫描补齐到 2 条 A
    const two = await latestSummaries("a1", 2, "A");
    expect(two.map((t) => t.id)).toEqual(["tp_5000_a2", "tp_2000_a1"]);

    // count=1 时同样不能「先取文件序前 1 个再过滤」——必须继续向旧档找 A
    const one = await latestSummaries("a1", 1, "A");
    expect(one.map((t) => t.id)).toEqual(["tp_5000_a2"]);
  });

  it("sourceId 过滤：无匹配来源返回空数组（目录里有别的来源档也不串）", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_1000_b", label: "B 话题一", sourceId: "B" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_b2", label: "B 话题二", sourceId: "B" }));

    expect(await latestSummaries("a1", 2, "A")).toEqual([]);
    // 对照：同目录 B 来源可正常取到（证明空数组不是没写档）
    expect((await latestSummaries("a1", 2, "B")).map((t) => t.id)).toEqual([
      "tp_2000_b2",
      "tp_1000_b",
    ]);
  });

  it("sourceId 过滤：高重要常驻不跨来源——B 的 high 档不追加给 A", async () => {
    await writeCompressedTopic(
      "a1",
      makeTopic({ topicId: "tp_1000_b_high", label: "B 高重要", sourceId: "B", importance: "high" }),
    );
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_2000_a_old", label: "A 旧话题", sourceId: "A" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_3000_a_new", label: "A 新话题", sourceId: "A" }));

    const onlyA = await latestSummaries("a1", 1, "A");
    expect(onlyA.map((t) => t.id)).toEqual(["tp_3000_a_new"]);

    // 对照（无 sourceId 的旧口径）：P4-b 高重要常驻仍会追加归档里最近的 high 档，
    // 说明隔离来自注入侧的来源过滤，高重要追加机制本身未变
    const noFilter = await latestSummaries("a1", 1);
    expect(noFilter.map((t) => t.id)).toEqual(["tp_3000_a_new", "tp_1000_b_high"]);
  });
});

describe("latestSummariesFromOtherSources 跨场景召回（OP-0007）", () => {
  let tmpDir: string;
  let originalDataDir: string | undefined;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "topic-cross-scene-test-"));
    originalDataDir = process.env.CLOUDMIND_DATA_DIR;
    process.env.CLOUDMIND_DATA_DIR = tmpDir;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
    restoreDataDir(originalDataDir);
  });

  it("只取其他场景：跳过同场景与无来源档，high 优先，带来源标注", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_0001_current", sourceId: "s-current", sourceName: "私聊", compressedAt: "2026-07-21T10:00:00.000Z" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_0002_group", sourceId: "s-group", sourceName: "群聊", importance: "normal", compressedAt: "2026-07-21T11:00:00.000Z" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_0003_task", sourceId: "s-task", sourceName: "定时任务", importance: "high", compressedAt: "2026-07-20T10:00:00.000Z" }));
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_0004_legacy", sourceId: "", compressedAt: "2026-07-21T12:00:00.000Z" }));

    const picked = await latestSummariesFromOtherSources("a1", "s-current", 2);
    // high 优先，其次按时间倒序补；同场景与无来源旧档都不取
    expect(picked.map((s) => s.id)).toEqual(["tp_0003_task", "tp_0002_group"]);
    expect(picked[0]!.sourceId).toBe("s-task");
    expect(picked[1]!.sourceName).toBe("群聊");
    expect(picked.some((s) => s.id === "tp_0001_current" || s.id === "tp_0004_legacy")).toBe(false);
  });

  it("无其他场景档 / count<=0 返回空", async () => {
    await writeCompressedTopic("a1", makeTopic({ topicId: "tp_only_self", sourceId: "s-current" }));
    expect(await latestSummariesFromOtherSources("a1", "s-current", 2)).toEqual([]);
    expect(await latestSummariesFromOtherSources("a1", "s-current", 0)).toEqual([]);
  });
});

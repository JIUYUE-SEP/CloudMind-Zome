import { logger } from "../../logger.js";
import fs from "node:fs/promises";
import path from "node:path";
import { getAgentDir } from "../../config/paths.js";
import { renameWithRetry } from "../../plugins/memory/document-store.js";
import {
  CURRENT_SCHEMA_VERSION,
  MigrationChain,
  UnsupportedSchemaVersionError,
  frontmatterVersion,
} from "../../versioning.js";
import type { CompressedTopic } from "./types.js";
import { topicSourceKey } from "./state.js";
// P5 核实：本边为 type-only（TopicSummary 仅类型引用），按 P3 复审口径批准保留
import type { TopicSummary } from "../../context/layers.js";

/** 压缩档 frontmatter 迁移链（P1-1）：当前 v1 无实际迁移，机制就位 */
const COMPRESSED_TOPIC_CHAIN = new MigrationChain<Record<string, string>>(CURRENT_SCHEMA_VERSION);

export function compressedDir(agentId: string): string {
  return path.join(getAgentDir(agentId), "_compressed");
}

/** frontmatter 值只放单行，换行/冒号冲突压平 */
function fmValue(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** 写入压缩档：markdown + frontmatter（格式见设计文档 §三） */
export async function writeCompressedTopic(
  agentId: string,
  topic: CompressedTopic,
): Promise<string> {
  const lines = [
    "---",
    `schema: ${COMPRESSED_TOPIC_CHAIN.currentVersion}`,
    `topic_id: ${topic.topicId}`,
    `embedding_id: ${topic.embeddingId ?? ""}`,
    `label: ${fmValue(topic.label)}`,
    `importance: ${topic.importance}`,
    `source_id: ${topic.sourceId}`,
    `source_name: ${fmValue(topic.sourceName ?? "")}`,
    `compressed_at: ${topic.compressedAt}`,
    `started_at: ${topic.startedAt ?? ""}`,
    `ended_at: ${topic.endedAt ?? ""}`,
    `msg_count: ${topic.msgCount}`,
    `used_skills: ${(topic.usedSkills ?? []).map(fmValue).join(", ")}`,
    "---",
    "",
    "## Summary",
    "",
    topic.summary,
    "",
    "## Key Points",
    "",
    ...topic.keyPoints.map((p) => `- ${p}`),
    "",
    "## Messages Archived",
    "",
    topic.msgIds.join(", "),
    "",
  ];
  const dir = compressedDir(agentId);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${topic.topicId}.md`);
  // tmp + rename 原子写：崩溃不留半截压缩档（与 DocumentStore 同一模式）
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, lines.join("\n"), "utf-8");
  await renameWithRetry(tmpPath, filePath);
  return filePath;
}

/** 删除压缩档（归档失败时隔离用：避免"摘要已注入 + 原文仍在热存储"的重复） */
export async function removeCompressedTopic(agentId: string, topicId: string): Promise<void> {
  await fs.unlink(path.join(compressedDir(agentId), `${topicId}.md`)).catch(() => {});
}

/** 压缩档元信息（recall topics 浏览记忆目录用） */
export interface CompressedTopicMeta {
  topicId: string;
  label: string;
  startedAt: string;
  endedAt: string;
  msgCount: number;
  sourceId: string;
}

/**
 * topicId 作为文件名段，只放本系统生成的 `tp_<ts>_<rand>`（复核子段带 _1/_2 后缀）。
 * 白名单校验防 LLM 传任意字符串拼路径穿越。
 */
const SAFE_TOPIC_ID = /^[A-Za-z0-9_-]+$/;

/** topicId 白名单校验（P4-d REST 入参防路径穿越，与文件名段同一 regex） */
export function isValidTopicId(topicId: string): boolean {
  return SAFE_TOPIC_ID.test(topicId);
}

/**
 * 列出压缩档元信息（recall 浏览记忆目录）：按开始时间倒序，可选 offset/limit 分页。
 * 缺省 limit=不限（调用方——RecallService——统一负责分页与总数，避免这里先截
 * 20 条导致 service 侧 offset 越界拿不到后续页）；目录文件数有限（单档体积小），
 * 逐个读 frontmatter；损坏档跳过不中断。
 */
export async function listCompressedTopicMeta(
  agentId: string,
  options?: { limit?: number; offset?: number },
): Promise<CompressedTopicMeta[]> {
  const dir = compressedDir(agentId);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const metas: CompressedTopicMeta[] = [];
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    try {
      const raw = await fs.readFile(path.join(dir, file), "utf-8");
      assertCompressedVersion(raw, path.join(dir, file));
      const fm = parseFrontmatterBlock(raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "");
      const compressedAt = fm["compressed_at"] ?? "";
      const rawCount = Number(fm["msg_count"] ?? 0);
      metas.push({
        topicId: fm["topic_id"] || file.replace(/\.md$/, ""),
        label: fm["label"] || "（未命名话题）",
        startedAt: fm["started_at"] || compressedAt,
        endedAt: fm["ended_at"] || compressedAt,
        msgCount: Number.isFinite(rawCount) ? rawCount : 0,
        sourceId: fm["source_id"] ?? "",
      });
    } catch (err) {
      // 版本过高显式上抛；其余损坏档跳过（与 latestSummaries 同口径）
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      logger.warn({ err: err }, `[topic] 压缩档读取失败，已跳过：${file}`);
    }
  }
  const offset = Math.max(0, Math.floor(options?.offset ?? 0));
  const limit =
    options?.limit === undefined ? Infinity : Math.max(1, Math.floor(options.limit));
  return metas
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(offset, offset + limit);
}

/** frontmatter importance 归一（P4-d）：只认三个合法值，存量档无此行/非法值按 normal 语义 */
function normalizeImportance(raw: string | undefined): "high" | "normal" | "low" {
  return raw === "high" || raw === "low" ? raw : "normal";
}

/** 压缩档审计元信息（P4-d REST 列表项）：frontmatter 的审计视图，importance 已归一 */
export interface CompressedTopicAuditMeta {
  topicId: string;
  label: string;
  importance: "high" | "normal" | "low";
  sourceId: string;
  sourceName: string;
  compressedAt: string;
  msgCount: number;
}

/**
 * 审计元信息的按档指纹缓存（P4-d）：与 archivedIdsCache 同一 (mtimeMs, size)
 * 指纹口径——压缩档一经写入不再变化，指纹兜底外部改动；REST 列表每页都调，
 * 命中时只付 readdir + stat，不再每页全量读所有 .md 内容
 */
const auditMetaCache = new Map<
  string,
  { mtimeMs: number; size: number; meta: CompressedTopicAuditMeta }
>();

/**
 * 列出压缩档审计元信息（P4-d REST 列表）：按压缩时间倒序，offset/limit 分页。
 * 损坏档 warn 跳过、高版本档显式上抛——与 listCompressedTopicMeta 同口径。
 */
export async function listCompressedTopics(
  agentId: string,
  options?: { limit?: number; offset?: number },
): Promise<CompressedTopicAuditMeta[]> {
  const dir = compressedDir(agentId);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const present = new Set<string>();
  const metas: CompressedTopicAuditMeta[] = [];
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    const filePath = path.join(dir, file);
    present.add(filePath);
    try {
      const stat = await fs.stat(filePath);
      const cached = auditMetaCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        metas.push(cached.meta);
        continue;
      }
      const raw = await fs.readFile(filePath, "utf-8");
      // 版本门禁（P1-1）：高版本档显式报错，不按旧格式静默抠字段
      assertCompressedVersion(raw, filePath);
      const fm = parseFrontmatterBlock(raw.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "");
      const rawCount = Number(fm["msg_count"] ?? 0);
      const meta: CompressedTopicAuditMeta = {
        topicId: fm["topic_id"] || file.replace(/\.md$/, ""),
        label: fm["label"] || "（未命名话题）",
        importance: normalizeImportance(fm["importance"]),
        sourceId: fm["source_id"] ?? "",
        sourceName: fm["source_name"] ?? "",
        compressedAt: fm["compressed_at"] ?? "",
        msgCount: Number.isFinite(rawCount) ? rawCount : 0,
      };
      auditMetaCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, meta });
      metas.push(meta);
    } catch (err) {
      // 版本过高（数据由更新版本的程序写入）显式上抛，不按坏档静默跳过
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      logger.warn({ err: err }, `[topic] 压缩档读取失败，已跳过：${file}`);
    }
  }
  // 清理已删除压缩档的缓存项（restore 删档 / 外部清理），避免无限增长
  for (const key of auditMetaCache.keys()) {
    if (path.dirname(key) === dir && !present.has(key)) auditMetaCache.delete(key);
  }
  const offset = Math.max(0, Math.floor(options?.offset ?? 0));
  const limit =
    options?.limit === undefined ? Infinity : Math.max(1, Math.floor(options.limit));
  return metas
    .sort((a, b) => b.compressedAt.localeCompare(a.compressedAt))
    .slice(offset, offset + limit);
}

/** 压缩档全文（P4-d REST 单档详情）：frontmatter 归一字段 + 正文 Summary/Key Points 区 + msgIds */
export interface CompressedTopicDetail {
  topicId: string;
  label: string;
  importance: "high" | "normal" | "low";
  sourceId: string;
  sourceName: string;
  compressedAt: string;
  startedAt: string;
  endedAt: string;
  msgCount: number;
  usedSkills: string[];
  summary: string;
  keyPoints: string[];
  msgIds: string[];
}

/**
 * 读单档全文（P4-d REST 详情用）；档不存在/topicId 非法/frontmatter 损坏返回 null，
 * 高版本档显式上抛（与 readCompressedTopicMsgIds 同口径）。
 */
export async function readCompressedTopic(
  agentId: string,
  topicId: string,
): Promise<CompressedTopicDetail | null> {
  if (!SAFE_TOPIC_ID.test(topicId)) return null;
  const filePath = path.join(compressedDir(agentId), `${topicId}.md`);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, "utf-8");
  } catch {
    return null;
  }
  // 版本门禁（P1-1）：高版本档显式报错
  assertCompressedVersion(raw, filePath);
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!fmMatch) return null;
  const fm = parseFrontmatterBlock(fmMatch[1]!);
  const compressedAt = fm["compressed_at"];
  if (!compressedAt) return null;
  const body = fmMatch[2]!;
  const summary = body.match(/## Summary\n\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() ?? "";
  const keyPointsBlock = body.match(/## Key Points\n\n([\s\S]*?)(?=\n## |$)/)?.[1]?.trim() ?? "";
  const keyPoints = keyPointsBlock
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2));
  const rawCount = Number(fm["msg_count"] ?? 0);
  return {
    topicId: fm["topic_id"] || topicId,
    label: fm["label"] || "（未命名话题）",
    importance: normalizeImportance(fm["importance"]),
    sourceId: fm["source_id"] ?? "",
    sourceName: fm["source_name"] ?? "",
    compressedAt,
    startedAt: fm["started_at"] || compressedAt,
    endedAt: fm["ended_at"] || compressedAt,
    msgCount: Number.isFinite(rawCount) ? rawCount : 0,
    usedSkills: (fm["used_skills"] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    summary,
    keyPoints,
    msgIds: parseArchivedMsgIds(raw),
  };
}

/**
 * 解析 "## Messages Archived" 段的 msgIds（review M11）：
 * 取最后一个独立成行的标题——真实分节由 writeCompressedTopic 恒写在文末，
 * 摘要/关键结论正文混入的同名字样（即使顶格成行）都在它之前，不会污染解析；
 * 旧实现按首个正则命中抠到文末，正文里的同名字样会把伪 id 带进结果
 * （L4 归档排除失效、recall 取错档）。
 */
function parseArchivedMsgIds(raw: string): string[] {
  const lines = raw.split("\n");
  const heading = lines.lastIndexOf("## Messages Archived");
  if (heading < 0) return [];
  const section = lines
    .slice(heading + 1)
    .join("\n")
    .trim();
  return section
    ? section
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

/**
 * 读压缩档的 msgIds（recall read by topicId 用）；档不存在或 topicId 非法返回 null。
 */
export async function readCompressedTopicMsgIds(
  agentId: string,
  topicId: string,
): Promise<string[] | null> {
  if (!SAFE_TOPIC_ID.test(topicId)) return null;
  try {
    const filePath = path.join(compressedDir(agentId), `${topicId}.md`);
    const raw = await fs.readFile(filePath, "utf-8");
    assertCompressedVersion(raw, filePath);
    return parseArchivedMsgIds(raw);
  } catch (err) {
    if (err instanceof UnsupportedSchemaVersionError) throw err;
    return null;
  }
}

/**
 * 压缩档的 id 划分（L4 归档排除用）：`all` = 全部已归档消息；`highKept` = importance=high
 * 话题的（L4 不排除、可跨档召回原文——设计决策 6「high 话题保留更多原文引用」）。
 */
export interface ArchivedIdIndex {
  all: Set<string>;
  highKept: Set<string>;
}

/**
 * archivedIdsByKeep 的按档缓存：压缩档一经写入不再变化（topicId 唯一、单档原子写），
 * 以 (mtimeMs, size) 指纹兜底外部改动。L4 每轮都调，命中时只付 readdir + stat，
 * 不再每轮全量读所有 .md 内容。
 */
const archivedIdsCache = new Map<
  string,
  { mtimeMs: number; size: number; ids: string[]; highIds: string[] }
>();

/**
 * 从压缩档 frontmatter 读 importance（缺失/非法值按 normal，与 normalizeImportance 同口径）。
 * 只解析 frontmatter 块——消息 id 在正文段，由 parseArchivedMsgIds 负责。
 */
function readCompressedImportance(raw: string): "high" | "normal" | "low" {
  const block = raw.match(/^---\n([\s\S]*?)\n---/)?.[1];
  if (!block) return "normal";
  return normalizeImportance(parseFrontmatterBlock(block)["importance"]);
}

/**
 * 已压缩话题的原始消息 id 划分（L4 归档排除用）：
 * 读全部压缩档的 "## Messages Archived" 段，避免每轮全量读 messages_archived.jsonl
 * （归档文件只增不减；压缩档 frontmatter 体积小得多）。
 *
 * highKept 的来由：importance=high 话题的原文向量在归档时被保留
 * （`compression-task.ts#deleteArchivedVectorsUnlessHigh`），因此 L4 不排除它们，
 * 并从归档回读正文——摘要之外的那部分细节由这条路径兜住。
 *
 * 注意：archiveOnly 短话题没有压缩档，其消息不在此集合——它们没有 L5 摘要，
 * 被 L4 检索到是预期行为，不算重复。
 */
export async function archivedIdsByKeep(agentId: string): Promise<ArchivedIdIndex> {
  const all = new Set<string>();
  const highKept = new Set<string>();
  const dir = compressedDir(agentId);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return { all, highKept };
  }
  const present = new Set<string>();
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    const filePath = path.join(dir, file);
    present.add(filePath);
    try {
      const stat = await fs.stat(filePath);
      const cached = archivedIdsCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        for (const id of cached.ids) all.add(id);
        for (const id of cached.highIds) highKept.add(id);
        continue;
      }
      const raw = await fs.readFile(filePath, "utf-8");
      // 版本门禁（P1-1）：高版本档显式报错，而不是按旧格式正则静默抠字段
      assertCompressedVersion(raw, filePath);
      const fileIds = parseArchivedMsgIds(raw);
      const highIds = readCompressedImportance(raw) === "high" ? fileIds : [];
      archivedIdsCache.set(filePath, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        ids: fileIds,
        highIds,
      });
      for (const id of fileIds) all.add(id);
      for (const id of highIds) highKept.add(id);
    } catch (err) {
      // 版本过高（数据由更新版本的程序写入）显式上抛，不按坏档静默跳过
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      logger.warn({ err: err }, `[topic] 压缩档读取失败，已跳过：${file}`);
    }
  }
  // 清理已删除压缩档的缓存项（removeCompressedTopic / 外部清理），避免无限增长
  for (const key of archivedIdsCache.keys()) {
    if (path.dirname(key) === dir && !present.has(key)) archivedIdsCache.delete(key);
  }
  return { all, highKept };
}

/**
 * 已压缩话题的原始消息 id 全集（启动对账用：只关心"哪些消息已归档"，不区分
 * importance）。与 `archivedIdsByKeep` 共用同一份缓存，不额外读盘。
 */
export async function archivedMessageIds(agentId: string): Promise<Set<string>> {
  return (await archivedIdsByKeep(agentId)).all;
}

interface ParsedCompressedFile {
  topicId: string;
  label: string;
  compressedAt: string;
  /** 来源场景 id（frontmatter source_id；无字段的旧档为 ""）——K2 注入侧按场景过滤用 */
  sourceId: string;
  /** 来源场景名称（frontmatter source_name；无字段的旧档为 ""）——跨场景召回标注用 */
  sourceName: string;
  /** 摘要正文：summary + 关键结论（不含 label 与元信息包装） */
  text: string;
  /** 阶段 5 二期：该话题内使用过的技能名（无字段的旧档为 undefined） */
  usedSkills?: string[];
  /** P4-b：重要性（P4-a 起写入 frontmatter）；存量档无此行/非法值按 normal 语义（undefined） */
  importance?: "high" | "normal" | "low";
}

/** 解析 frontmatter 块的 key: value 行（未知 key 保留，供版本迁移链使用） */
function parseFrontmatterBlock(block: string): Record<string, string> {
  const fm: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) fm[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return fm;
}

/**
 * 只做版本门禁的轻量检查（P1-1）：archivedMessageIds 按正则抠正文段、不解析
 * frontmatter，但高版本档必须显式报错，不能按旧格式静默抠字段
 */
function assertCompressedVersion(raw: string, filePath: string): void {
  const block = raw.match(/^---\n([\s\S]*?)\n---/)?.[1];
  if (!block) return; // 无 frontmatter 属损坏档，交给调用方既有的单档降级
  const fm = parseFrontmatterBlock(block);
  COMPRESSED_TOPIC_CHAIN.migrate(fm, frontmatterVersion(fm), filePath);
}

/** 解析压缩档为结构化条目；frontmatter 损坏时返回 null（单档跳过） */
function parseCompressedFile(raw: string, fallbackId: string): ParsedCompressedFile | null {
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!fmMatch) return null;
  // 版本字段（P1-1）：无 schema 的旧档视为 v1；高版本抛 UnsupportedSchemaVersionError
  //（不判废跳过——档没坏，是代码太旧）；旧版经迁移链惰性迁移
  const fmRaw = parseFrontmatterBlock(fmMatch[1]!);
  const fm = COMPRESSED_TOPIC_CHAIN.migrate(fmRaw, frontmatterVersion(fmRaw), `压缩档 ${fallbackId}`);
  const compressedAt = fm["compressed_at"];
  if (!compressedAt) return null;

  const body = fmMatch[2]!;
  const summary = body.match(/## Summary\n\n([\s\S]*?)(?=\n## )/)?.[1]?.trim() ?? "";
  const keyPointsBlock = body.match(/## Key Points\n\n([\s\S]*?)(?=\n## |$)/)?.[1]?.trim() ?? "";

  const parts: string[] = [];
  if (summary) parts.push(summary);
  if (keyPointsBlock) parts.push(`关键结论：\n${keyPointsBlock}`);
  const usedSkills = (fm["used_skills"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  // P4-b：重要性读回——只认三个合法值；存量档无此行或值非法时为 undefined（按 normal 语义）
  const rawImportance = fm["importance"];
  const importance =
    rawImportance === "high" || rawImportance === "normal" || rawImportance === "low"
      ? rawImportance
      : undefined;
  return {
    topicId: fm["topic_id"] || fallbackId,
    label: fm["label"] || "（未命名话题）",
    compressedAt,
    sourceId: fm["source_id"] ?? "",
    sourceName: fm["source_name"] ?? "",
    text: parts.join("\n"),
    ...(usedSkills.length > 0 ? { usedSkills } : {}),
    ...(importance ? { importance } : {}),
  };
}

/**
 * 读取最近 count 个压缩档，返回结构化 L5 条目（id/label/text/createdAt）。
 * 自然化改写与时间渲染由注入侧（context/recall.ts）负责，本层只供数据。
 * topicId 自带时间戳前缀（tp_<Date.now()>），文件名倒序即时间倒序：
 * 先按文件名取前 N 个再读内容，避免每轮全量扫描目录。
 * 目录不存在/单档损坏不中断，最多返回空数组。
 *
 * `sourceId`（K2 止血，OP-0004）：传了就只收 frontmatter `source_id` 命中的档
 * ——话题台账仍 per-agent 单桶（压缩写入侧未分桶），注入侧按当前会话来源过滤，
 * 避免群聊/定时任务/subagent 的摘要串进私聊上下文。数量按**过滤后**计：最近
 * N 个里被过滤掉的档不占名额，继续向更旧档扫描补齐（不因过滤返回不足）。
 *
 * P4-b 高重要常驻（差异化保留）：最近 count 个之外，最近一个 importance=high
 * 的压缩档若不在其中，则始终追加注入（防高重要话题被新话题挤出）。追加档比
 * 前 N 个都旧，置于数组末尾——整体仍按时间倒序（降级 drop-oldest 从末尾砍的
 * 口径不变）。前 N 个里已有 high 或全目录无 high 时不追加，返回与旧版一致。
 * 传 sourceId 时高重要追加同样只看同来源档，不从别的场景捞 high。
 */
export async function latestSummaries(
  agentId: string,
  count: number,
  sourceId?: string,
): Promise<TopicSummary[]> {
  if (count <= 0) return [];
  const dir = compressedDir(agentId);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const sorted = files
    .filter((f) => f.endsWith(".md"))
    .sort()
    .reverse();
  /** 单档读取结果：sourceId 只供过滤（K2），不进 TopicSummary 对外字段 */
  type LoadedSummary = { summary: TopicSummary; sourceId: string };
  // 读单档的统一降级口径：损坏档返回 null（调用处 warn 跳过），高版本档显式上抛
  const readOne = async (file: string): Promise<LoadedSummary | null> => {
    const raw = await fs.readFile(path.join(dir, file), "utf-8");
    const p = parseCompressedFile(raw, file.replace(/\.md$/, ""));
    if (!p) return null;
    return {
      summary: {
        id: p.topicId,
        label: p.label,
        text: p.text,
        createdAt: p.compressedAt,
        ...(p.usedSkills ? { usedSkills: p.usedSkills } : {}),
        ...(p.importance ? { importance: p.importance } : {}),
      },
      sourceId: p.sourceId,
    };
  };
  const readSafely = async (file: string): Promise<LoadedSummary | null> => {
    try {
      return await readOne(file);
    } catch (err) {
      // 版本过高（数据由更新版本的程序写入）显式上抛，不按坏档静默跳过
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      logger.warn({ err: err }, `[topic] 压缩档读取失败，已跳过：${file}`);
      return null;
    }
  };

  const parsed: TopicSummary[] = [];
  // P4-b 高重要追加扫描的起点：无 sourceId 时与旧口径一致（前 count 个之后）
  let scanFrom = count;
  if (sourceId === undefined) {
    // 旧口径（不传 sourceId，行为不变）：只读文件序前 count 个，坏档跳过不向更旧补齐
    for (const file of sorted.slice(0, count)) {
      const loaded = await readSafely(file);
      if (loaded) parsed.push(loaded.summary);
    }
  } else {
    // K2：只收同来源档；数量按过滤后计——被过滤掉的档不占名额，继续向更旧档补齐
    for (scanFrom = 0; scanFrom < sorted.length; scanFrom++) {
      const loaded = await readSafely(sorted[scanFrom]!);
      if (!loaded || loaded.sourceId !== sourceId) continue;
      parsed.push(loaded.summary);
      if (parsed.length >= count) {
        scanFrom += 1;
        break;
      }
    }
  }
  // P4-b：前 N 个无 high 才向旧扫描——找到最近一个 high 即追加并停。
  // 最坏情况（无 high 档）全目录扫一遍：目录文件数有限、单档体积小，
  // 与 listCompressedTopicMeta 的逐个读 frontmatter 同口径，可接受。
  // 传 sourceId 时同口径：只认同来源的 high 档，不从别的场景捞
  if (!parsed.some((t) => t.importance === "high")) {
    for (let i = scanFrom; i < sorted.length; i++) {
      const loaded = await readSafely(sorted[i]!);
      if (!loaded) continue;
      if (sourceId !== undefined && loaded.sourceId !== sourceId) continue;
      if (loaded.summary.importance === "high") {
        parsed.push(loaded.summary);
        break;
      }
    }
  }
  return parsed;
}

/**
 * 跨场景回忆（OP-0007）：取「其他场景」最近的压缩档摘要，供 L5 自动召回。
 * - 跳过同场景（sourceId 归一后相等）与无来源旧档；
 * - 优先 high importance（按时间倒序），不足再按时间倒序补普通档；
 * - 返回的 TopicSummary 带 sourceId/sourceName，注入层据此标注「在另一个对话里」；
 * - 损坏档 warn 跳过、高版本档照旧显式上抛（与 latestSummaries 同口径）。
 */
export async function latestSummariesFromOtherSources(
  agentId: string,
  excludeSourceId: string,
  count: number,
): Promise<TopicSummary[]> {
  if (count <= 0) return [];
  const excluded = topicSourceKey(excludeSourceId);
  const dir = compressedDir(agentId);
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const sorted = files
    .filter((f) => f.endsWith(".md"))
    .sort()
    .reverse();
  const high: TopicSummary[] = [];
  const normal: TopicSummary[] = [];
  for (const file of sorted) {
    try {
      const raw = await fs.readFile(path.join(dir, file), "utf-8");
      const p = parseCompressedFile(raw, file.replace(/\.md$/, ""));
      if (!p || p.sourceId === "" || topicSourceKey(p.sourceId) === excluded) continue;
      const summary: TopicSummary = {
        id: p.topicId,
        label: p.label,
        text: p.text,
        createdAt: p.compressedAt,
        sourceId: p.sourceId,
        ...(p.sourceName ? { sourceName: p.sourceName } : {}),
        ...(p.usedSkills ? { usedSkills: p.usedSkills } : {}),
        ...(p.importance ? { importance: p.importance } : {}),
      };
      if (summary.importance === "high") high.push(summary);
      else normal.push(summary);
    } catch (err) {
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      logger.warn({ err: err }, `[topic] 压缩档读取失败，已跳过：${file}`);
    }
  }
  const picked: TopicSummary[] = [];
  for (const s of [...high, ...normal]) {
    if (picked.length >= count) break;
    picked.push(s);
  }
  return picked;
}

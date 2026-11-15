import { randomUUID } from "node:crypto";
import type { ChatMessage } from "@cloudmind/shared";
import { detectTopicBoundary } from "./detector.js";
import {
  JUDGE_ROUND_INTERVAL,
  MIN_SEGMENT_MESSAGES,
  type TopicCompressionConfig,
  type TopicSegment,
} from "./types.js";
import { topicSourceKey, type OpenTopicSnapshot } from "./state.js";

export { MIN_SEGMENT_MESSAGES };

/** 话题边界裁判的在途判决上下文（worker 取走异步执行，判完回写切分） */
export interface PendingTopicJudge {
  id: string;
  /** 判决依据的用户消息 id：判 NEW_TOPIC 时在其**之前**切一刀（最新用户消息之前） */
  baseMessageId: string;
  /** 当前话题第一条消息（话题在聊什么的锚点） */
  anchor: ChatMessage;
  /** 最近 6 轮的完整消息快照（判决依据窗口） */
  recentMessages: ChatMessage[];
  /** 判决所属场景（key 已归一）——决议只作用于该桶 */
  sourceId: string;
  sourceName?: string;
}

/** 单场景的话题累积状态（OP-0006：每个 sourceId 一份） */
interface Bucket {
  messages: ChatMessage[];
  sourceName?: string;
  /** 自上次判决/切段以来累计的完整轮数（一轮 = 一条用户消息 + 一条助手回复） */
  roundsSinceJudge: number;
  /** 最近一轮的用户消息 id（裁判切点 = 这条用户消息之前） */
  lastRoundUserMessageId: string | null;
}

/**
 * per-agent 话题跟踪（TopicContext 规则版），按场景（sourceId）分桶（OP-0006）。
 *
 * - 每个场景一份独立累积状态：边界检测/计数/裁判/关闭都只作用于当前桶；
 * - 跨场景切换不切段——私聊/群聊/定时任务交替发言不会互相把话题切碎；
 * - 当前所有开放桶经 openTopics 快照暴露，由 AgentWorker 在 turn 边界落盘
 *   （topic/state.ts 的 openBySource），worker 替换/重启时按桶重建；
 * - 全局至多一个在途裁判（保留现状 LLM 并发语义），裁判带 sourceId，只作用于该桶；
 * - sweepIdle：空闲超阈值的桶由调用方（worker）统一关闭并入压缩队列。
 */
export class TopicTracker {
  private buckets = new Map<string, Bucket>();
  /** 在途的 LLM 裁判（同一时刻至多一个；规则切段时作废） */
  private pendingJudge: PendingTopicJudge | null = null;

  constructor(
    private config: Pick<
      TopicCompressionConfig,
      "enabled" | "windowMinutes" | "messageThreshold"
    >,
  ) {}

  /** 全部开放桶的快照（无未关闭话题时为空数组；供 turn 边界落盘/交接） */
  get openTopics(): OpenTopicSnapshot[] {
    const snapshots: OpenTopicSnapshot[] = [];
    for (const [key, bucket] of this.buckets) {
      if (bucket.messages.length === 0) continue;
      snapshots.push({
        messageIds: bucket.messages.map((m) => m.id),
        startedAt: bucket.messages[0]!.createdAt,
        sourceId: key,
        sourceName: bucket.sourceName,
      });
    }
    return snapshots;
  }

  /**
   * 从落盘快照重建某个场景的开放话题（P3-6 配置变更 worker 替换交接）：
   * 正文按 id 从热存储回读（调用方职责），此处只恢复内存态；可多次调用
   * （每个桶一次），同 key 覆盖。
   */
  restoreOpen(messages: ChatMessage[], sourceId: string, sourceName?: string): void {
    const key = topicSourceKey(sourceId);
    this.buckets.set(key, {
      messages: [...messages],
      sourceName,
      roundsSinceJudge: this.countRounds(messages),
      lastRoundUserMessageId:
        [...messages].reverse().find((m) => m.role === "user")?.id ?? null,
    });
    // 交接话题里已有的轮数照常累计（tool 不计数）；在途裁判不跨 worker
    this.pendingJudge = null;
  }

  /** 新用户消息到达（turn 开始前）调用；返回被关闭的话题片段（无则 null） */
  onUserMessage(msg: ChatMessage, sourceId: string, sourceName?: string): TopicSegment | null {
    // 禁用时直接返回，不累积消息（否则长跑进程内存无界增长）
    if (!this.config.enabled) return null;
    const key = topicSourceKey(sourceId);
    const bucket = this.getOrCreateBucket(key);
    if (sourceName !== undefined) bucket.sourceName = sourceName;
    const prev = bucket.messages[bucket.messages.length - 1];
    const boundary = detectTopicBoundary({
      prevMessage: prev,
      newMessage: msg,
      currentCount: bucket.messages.length,
      windowMinutes: this.config.windowMinutes,
      messageThreshold: this.config.messageThreshold,
    });
    if (boundary === "new_topic") {
      const closed = this.closeBucket(key);
      // 规则切段：属于该桶的在途裁判作废（判决依据已不在当前话题），轮数重新累计
      if (this.pendingJudge && topicSourceKey(this.pendingJudge.sourceId) === key) {
        this.resetJudgeState();
      }
      const fresh = this.getOrCreateBucket(key);
      if (sourceName !== undefined) fresh.sourceName = sourceName;
      fresh.messages.push(msg);
      fresh.lastRoundUserMessageId = msg.id;
      return closed;
    }
    bucket.messages.push(msg);
    bucket.lastRoundUserMessageId = msg.id;
    return null;
  }

  /** turn 完成（assistant/tool 消息已按 step 落库，P1-6）调用；达到数量阈值则关闭当前话题 */
  onTurnAppended(
    messages: ChatMessage[],
    sourceId: string,
    sourceName?: string,
  ): TopicSegment | null {
    if (!this.config.enabled) return null;
    const key = topicSourceKey(sourceId);
    const bucket = this.getOrCreateBucket(key);
    if (sourceName !== undefined) bucket.sourceName = sourceName;
    bucket.messages.push(...messages);
    bucket.roundsSinceJudge += 1;
    if (bucket.messages.length >= this.config.messageThreshold) {
      const closed = this.closeBucket(key);
      if (this.pendingJudge && topicSourceKey(this.pendingJudge.sourceId) === key) {
        this.resetJudgeState();
      }
      return closed;
    }
    // 裁判只在规则沉默时运行：攒够 6 轮且无在途判决才挂起一次（回合结束后异步判）
    if (bucket.roundsSinceJudge >= JUDGE_ROUND_INTERVAL && !this.pendingJudge) {
      this.pendingJudge = this.buildPendingJudge(key, bucket);
    }
    return null;
  }

  /** 在途裁判上下文（worker 在回合结束后取走，异步 fire-and-forget） */
  peekPendingJudge(): PendingTopicJudge | null {
    return this.pendingJudge;
  }

  /**
   * 裁判判决回写（方案 C 六点定案 2/3）：
   * - NEW_TOPIC：在判决依据的用户消息**之前**一刀切——旧段关闭返回，
   *   该消息与其后内容（含判决期间新进来的消息）开新话题；
   * - SAME：无事发生，轮数重新累计。
   * 判决所属桶已不存在（规则切走/空闲收尾）时按无操作处理。
   */
  resolvePendingJudge(
    judgeId: string,
    verdict: "new_topic" | "same",
  ): TopicSegment | null {
    const judge = this.pendingJudge;
    if (!judge || judge.id !== judgeId) return null; // 已作废/过期
    this.pendingJudge = null;
    const key = topicSourceKey(judge.sourceId);
    const bucket = this.buckets.get(key);
    if (!bucket) return null;
    if (verdict === "same") {
      bucket.roundsSinceJudge = 0;
      return null;
    }
    const baseIndex = bucket.messages.findIndex((m) => m.id === judge.baseMessageId);
    if (baseIndex <= 0) return null; // 已被规则切走（-1）或无可切旧段（0）
    const closed = this.makeSegment(bucket.messages.slice(0, baseIndex), key, bucket.sourceName);
    bucket.messages = bucket.messages.slice(baseIndex);
    bucket.roundsSinceJudge = this.countRounds(bucket.messages);
    return closed;
  }

  /**
   * 空闲桶收尾（OP-0006）：最后一条消息距今超过 idleMinutes 的桶关闭并返回段
   * （短段 archiveOnly），同时作废属于这些桶的在途裁判。返回顺序 = Map 迭代序。
   */
  sweepIdle(nowMs: number, idleMinutes: number): TopicSegment[] {
    if (!this.config.enabled || !Number.isFinite(idleMinutes) || idleMinutes <= 0) return [];
    const cutoff = nowMs - idleMinutes * 60_000;
    const closed: TopicSegment[] = [];
    for (const key of [...this.buckets.keys()]) {
      const bucket = this.buckets.get(key);
      if (!bucket || bucket.messages.length === 0) {
        this.buckets.delete(key);
        continue;
      }
      const last = bucket.messages[bucket.messages.length - 1]!;
      const lastAt = Date.parse(last.createdAt);
      if (!Number.isFinite(lastAt) || lastAt >= cutoff) continue;
      const segment = this.closeBucket(key);
      if (segment) closed.push(segment);
      if (this.pendingJudge && topicSourceKey(this.pendingJudge.sourceId) === key) {
        this.resetJudgeState();
      }
    }
    return closed;
  }

  private getOrCreateBucket(key: string): Bucket {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { messages: [], roundsSinceJudge: 0, lastRoundUserMessageId: null };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private countRounds(messages: ChatMessage[]): number {
    // 一轮 = 一条用户消息 + 一条助手回复；tool 消息不计数
    return messages.filter((m) => m.role === "user").length;
  }

  private resetJudgeState(): void {
    this.pendingJudge = null;
  }

  private buildPendingJudge(key: string, bucket: Bucket): PendingTopicJudge | null {
    const baseIndex = bucket.lastRoundUserMessageId
      ? bucket.messages.findIndex((m) => m.id === bucket.lastRoundUserMessageId)
      : -1;
    if (baseIndex < 0 || bucket.messages.length === 0) return null;
    // 最近 6 轮窗口：从倒数第 6 条用户消息开始（tool 消息混入但不计数）
    let windowStart = 0;
    let userCount = 0;
    for (let i = bucket.messages.length - 1; i >= 0; i--) {
      if (bucket.messages[i]!.role === "user") {
        userCount += 1;
        if (userCount === JUDGE_ROUND_INTERVAL) {
          windowStart = i;
          break;
        }
      }
    }
    return {
      id: randomUUID(),
      baseMessageId: bucket.messages[baseIndex]!.id,
      anchor: bucket.messages[0]!,
      recentMessages: [...bucket.messages.slice(windowStart)],
      sourceId: key,
      sourceName: bucket.sourceName,
    };
  }

  private makeSegment(
    messages: ChatMessage[],
    sourceId: string,
    sourceName?: string,
  ): TopicSegment | null {
    if (messages.length === 0) return null;
    const first = messages[0]!;
    const last = messages[messages.length - 1]!;
    return {
      topicId: `tp_${Date.now()}_${randomUUID().slice(0, 8)}`,
      messages,
      sourceId,
      sourceName,
      startedAt: first.createdAt,
      endedAt: last.createdAt,
      archiveOnly: messages.length < MIN_SEGMENT_MESSAGES,
    };
  }

  /**
   * 关闭某场景当前话题：任何非空话题都产出 segment——
   * 达到 MIN_SEGMENT_MESSAGES 的走 LLM 压缩；更短的标记 archiveOnly
   * （不调用 LLM，仅归档，保证热存储有界且不产生噪声压缩档）。
   * 关闭即从 Map 删除该桶（空桶不占位，下次消息重建）。
   */
  private closeBucket(key: string): TopicSegment | null {
    const bucket = this.buckets.get(key);
    if (!bucket || bucket.messages.length === 0) {
      this.buckets.delete(key);
      return null;
    }
    this.buckets.delete(key);
    return this.makeSegment(bucket.messages, key, bucket.sourceName);
  }
}

import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { logger } from "../logger.js";
import { DocumentStore, renameWithRetry } from "../plugins/memory/document-store.js";
import { getDataDir } from "../config/paths.js";
import { UnsupportedSchemaVersionError } from "../versioning.js";

/**
 * 工具 blurb 落盘条目（spec 决策 2）：只存 blurb + 描述哈希 + source + 时间，
 * **不存描述原文**。source: "llm"（v2 自动策展）| "user"（v3 用户编辑预留——
 * user 条目永不被自动重新生成覆盖，本层只管存取，覆盖规则在调用方）。
 */
export interface ToolBlurbEntry {
  blurb: string;
  descHash: string;
  source: "llm" | "user";
  updatedAt: string;
}

export type ToolBlurbFile = Record<string, ToolBlurbEntry>;

/** 写周期选项（K20）：`protectUser=true` 时在同一写周期内复检 user 条目并跳过 */
export interface ToolBlurbUpsertOptions {
  protectUser?: boolean;
}

/**
 * 写周期队列（按文件路径、模块级）：装配面可能各持一个 ToolBlurbStore 实例
 * （`plugins/agents` 与 `plugins/http` 各 new 一个），实例级锁覆盖不了跨实例
 * 并发——按文件路径串行才能保证「读最新 → 过滤 user → 写」这个读-改-写周期
 * 不被其它实例交错。与 DocumentStore 的写队列同模式：写操作排队，失败不堵
 * 后续周期（队列只认 settle 不认成败）。
 */
const writeCycleQueues = new Map<string, Promise<void>>();

/** 描述原文哈希（复用命中键）：sha1 截 12 */
export function descHashOf(description: string): string {
  return createHash("sha1").update(description).digest("hex").slice(0, 12);
}

/**
 * tool-blurbs.json 存储层：DocumentStore 同款 tmp+rename 原子写；
 * 损坏 .corrupt 隔离 + 空态启动（照 topic-state 先例）——坏文件绝不静默覆盖，
 * 也绝不让它炸 worker 装配（blurb 是可再生缓存，空态重算即可）。
 * 装配面非单例（agents / http 插件各持一个实例），upsert 的读-改-写周期
 * 由模块级按文件路径写队列串行（见 writeCycleQueues）。
 */
export class ToolBlurbStore {
  private readonly store: DocumentStore<ToolBlurbFile>;

  constructor(filePath: string = path.join(getDataDir(), "tool-blurbs.json")) {
    this.store = new DocumentStore<ToolBlurbFile>(filePath);
  }

  get filePath(): string {
    return this.store.filePath;
  }

  /** 读-改-写周期串行化（整体入同一队列槽位；失败不堵后续周期） */
  private enqueueWriteCycle(op: () => Promise<void>): Promise<void> {
    const prev = writeCycleQueues.get(this.store.filePath) ?? Promise.resolve();
    const next = prev.then(op, op);
    writeCycleQueues.set(this.store.filePath, next);
    // 队列尾部 settle 后清理，避免 Map 随文件数无限增长
    const cleanup = () => {
      if (writeCycleQueues.get(this.store.filePath) === next) {
        writeCycleQueues.delete(this.store.filePath);
      }
    };
    next.then(cleanup, cleanup);
    return next;
  }

  /** 全量读取；文件不存在/损坏（已隔离）返回空表 */
  async getAll(): Promise<ToolBlurbFile> {
    try {
      return (await this.store.readJson()) ?? {};
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
      // 高版本文件不是损坏（versioning 契约：不做任何改动），原样上抛
      if (err instanceof UnsupportedSchemaVersionError) throw err;
      // 损坏隔离（照 topic-state.ts 同模式）：.corrupt-{ts}-{随机} 备份后空态启动
      const quarantinePath = `${this.store.filePath}.corrupt-${Date.now()}-${randomUUID().slice(0, 8)}`;
      let quarantined = false;
      try {
        await renameWithRetry(this.store.filePath, quarantinePath);
        quarantined = true;
      } catch (renameErr) {
        logger.warn(
          { err: renameErr, quarantinePath },
          "[tool-blurb] tool-blurbs.json 隔离失败（损坏文件仍在原路径）",
        );
      }
      logger.warn(
        { err: err, quarantinePath, quarantined },
        quarantined
          ? "[tool-blurb] tool-blurbs.json 损坏，已隔离并以空态启动（blurb 将重新生成）"
          : "[tool-blurb] tool-blurbs.json 损坏且隔离失败：以空态启动",
      );
      return {};
    }
  }

  async get(name: string): Promise<ToolBlurbEntry | undefined> {
    return (await this.getAll())[name];
  }

  /**
   * 合并写入（读-改-写在同一写周期内完成）：
   * `protectUser: true` 时在写周期内**重读当前文件**，`source:"user"` 的键跳过
   * 不覆盖并返回被跳过名单——并发策展/重生成即使持有旧快照，也不会覆盖用户
   * 在此期间的编辑；`putUser` 不传该选项（用户编辑本身允许覆盖）。
   */
  async upsert(
    entries: Array<[string, ToolBlurbEntry]>,
    opts?: ToolBlurbUpsertOptions,
  ): Promise<string[]> {
    if (entries.length === 0) return [];
    const skipped: string[] = [];
    await this.enqueueWriteCycle(async () => {
      const current = await this.getAll();
      let changed = false;
      for (const [name, entry] of entries) {
        if (opts?.protectUser === true && current[name]?.source === "user") {
          skipped.push(name);
          continue;
        }
        current[name] = entry;
        changed = true;
      }
      if (changed) await this.store.writeJson(current);
    });
    return skipped;
  }

  /** 单件写（v3 用户编辑用；options 透传 upsert，putUser 不传 protectUser） */
  async upsertOne(
    name: string,
    entry: ToolBlurbEntry,
    opts?: ToolBlurbUpsertOptions,
  ): Promise<string[]> {
    return this.upsert([[name, entry]], opts);
  }
}

import { randomUUID } from "node:crypto";
import path from "node:path";
// document-store 已迁入 memory 插件目录作内部实现（P4）；本边为批准的保留边——
// 库级直 import（非 ctx 服务），scheduler P7 插件化时再评估收口
import { DocumentStore } from "../plugins/memory/document-store.js";
import { getAgentDir, sanitizeAgentId } from "../config/paths.js";
import type { ScheduledTask } from "./types.js";

export class SchedulerRepository {
  private store: DocumentStore<ScheduledTask>;

  constructor(agentId: string) {
    sanitizeAgentId(agentId);
    this.store = new DocumentStore<ScheduledTask>(path.join(getAgentDir(agentId), "scheduler.jsonl"));
  }

  async list(): Promise<ScheduledTask[]> {
    return this.store.readLines();
  }

  async get(id: string): Promise<ScheduledTask | undefined> {
    const tasks = await this.list();
    return tasks.find((t) => t.id === id);
  }

  async create(task: Omit<ScheduledTask, "id" | "createdAt" | "updatedAt">): Promise<ScheduledTask> {
    const now = new Date().toISOString();
    const full: ScheduledTask = { ...task, id: randomUUID(), createdAt: now, updatedAt: now };
    await this.store.appendLine(full);
    return full;
  }

  async update(task: ScheduledTask): Promise<void> {
    await this.store.mutateLines((tasks) => {
      const index = tasks.findIndex((t) => t.id === task.id);
      if (index === -1) throw new Error(`task not found: ${task.id}`);
      tasks[index] = { ...task, updatedAt: new Date().toISOString() };
      return tasks;
    });
  }

  /**
   * K6-a：字段级调度写入——镜像更新最新行，只覆盖 lastRunAt / nextRunAt / enabled
   * 这些调度字段（+updatedAt），绝不整行回写旧快照：避免用触发时刻的快照覆盖
   * 用户并发编辑的 prompt / cron / enabled（REST PUT 与 scheduler 心跳并发时）。
   * 任务不存在时抛错（与 update 同口径），由调用方 catch 记 warn。
   */
  async updateScheduleFields(
    id: string,
    fields: Partial<Pick<ScheduledTask, "lastRunAt" | "nextRunAt" | "enabled">>,
  ): Promise<void> {
    await this.store.mutateLines((tasks) => {
      const index = tasks.findIndex((t) => t.id === id);
      if (index === -1) throw new Error(`task not found: ${id}`);
      tasks[index] = { ...tasks[index], ...fields, updatedAt: new Date().toISOString() };
      return tasks;
    });
  }

  /**
   * K6-a：重试排程专用——只改 nextRunAt（+updatedAt），并做 CAS：
   * - 落盘 nextRunAt 已不是本次执行推进的值（用户改 cron 重算、或新触发已推进）
   *   → 跳过：迟到 onDone 不回退时间线、不多跑一轮；
   * - 任务已被用户禁用 → 跳过（禁用后不再排补跑）。
   * 返回是否真的写入。
   */
  async updateNextRunAt(id: string, nextRunAt: string, expectedNextRunAt?: string): Promise<boolean> {
    let written = false;
    await this.store.mutateLines((tasks) => {
      const index = tasks.findIndex((t) => t.id === id);
      if (index === -1) throw new Error(`task not found: ${id}`);
      const current = tasks[index];
      if (!current.enabled) return tasks;
      if (expectedNextRunAt !== undefined && current.nextRunAt !== expectedNextRunAt) return tasks;
      tasks[index] = { ...current, nextRunAt, updatedAt: new Date().toISOString() };
      written = true;
      return tasks;
    });
    return written;
  }

  async delete(id: string): Promise<void> {
    await this.store.mutateLines((tasks) => tasks.filter((t) => t.id !== id));
  }
}

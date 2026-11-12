import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";
import { SchedulerRepository } from "../../scheduler/repository.js";
import { computeNextRun } from "../../scheduler/engine.js";
import { isValidAgentId } from "@cloudmind/shared";

/** K18（OP-0003）：运行时非空字符串判定（trim 后非空；类型断言不构成校验） */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export async function registerSchedulerRoutes(app: FastifyInstance, context: ApiContext) {
  app.get("/scheduler/:agentId", {
    schema: { summary: "List scheduled tasks for an agent", tags: ["scheduler"] },
  }, async (request, reply) => {
    const { agentId } = request.params as { agentId: string };
    if (!isValidAgentId(agentId)) {
      return reply.status(400).send({ error: "Invalid agent id" });
    }
    const repo = new SchedulerRepository(agentId);
    return repo.list();
  });

  app.post("/scheduler/:agentId", {
    schema: { summary: "Create a scheduled task for an agent", tags: ["scheduler"] },
  }, async (request, reply) => {
    const { agentId } = request.params as { agentId: string };
    if (!isValidAgentId(agentId)) {
      return reply.status(400).send({ error: "Invalid agent id" });
    }
    // M27：拒绝幽灵任务——agent 不存在时创建的任务永远不会被 tick 扫到执行
    // （tick 只遍历 agentRepository.list()），与 agents/plans 路由同口径 404
    const agent = await context.agentRepository.get(agentId);
    if (!agent) return reply.status(404).send({ error: "Agent not found" });
    // M28：无 body/无 content-type 时 request.body 为 undefined，?? {} 兜底避免 TypeError 500（同 plans.ts 口径）
    const body = (request.body ?? {}) as { description: string; prompt: string; cron: string; enabled?: boolean };
    if (!body.description || !body.prompt || !body.cron) {
      return reply.status(400).send({ error: "description, prompt, cron required" });
    }
    const nextRunAt = computeNextRun(body.cron);
    if (!nextRunAt) {
      return reply.status(400).send({ error: "invalid cron expression" });
    }
    const repo = new SchedulerRepository(agentId);
    const task = await repo.create({
      agentId,
      description: body.description,
      prompt: body.prompt,
      cron: body.cron,
      enabled: body.enabled ?? true,
      nextRunAt,
    });
    return task;
  });

  app.put("/scheduler/:agentId/:taskId", {
    schema: { summary: "Update a scheduled task", tags: ["scheduler"] },
  }, async (request, reply) => {
    const { agentId, taskId } = request.params as { agentId: string; taskId: string };
    if (!isValidAgentId(agentId)) {
      return reply.status(400).send({ error: "Invalid agent id" });
    }
    // M27：同 POST——幽灵 agent 不允许更新任务
    const agent = await context.agentRepository.get(agentId);
    if (!agent) return reply.status(404).send({ error: "Agent not found" });
    const body = (request.body ?? {}) as Partial<{ description: string; prompt: string; cron: string; enabled: boolean }>;
    const repo = new SchedulerRepository(agentId);
    const task = await repo.get(taskId);
    if (!task) return reply.status(404).send({ error: "Task not found" });

    // K18（OP-0003）：类型断言不是运行时校验——PUT 与 POST 同口径补校验：
    // - enabled 若出现必须是 boolean（"false" 字符串是 truthy，落盘后 tick 的 `!task.enabled` 为假 → 任务继续触发）；
    // - description / prompt 若出现必须 trim 后非空（空串落盘后到点会以空消息触发一轮 LLM 调用）。
    // 校验失败一律 400 且在任何字段 mutate 之前返回，不触碰落盘。
    if (body.enabled !== undefined && typeof body.enabled !== "boolean") {
      return reply.status(400).send({ error: "enabled must be a boolean" });
    }
    if (body.description !== undefined && !isNonEmptyString(body.description)) {
      return reply.status(400).send({ error: "description must be a non-empty string" });
    }
    if (body.prompt !== undefined && !isNonEmptyString(body.prompt)) {
      return reply.status(400).send({ error: "prompt must be a non-empty string" });
    }

    if (body.description !== undefined) task.description = body.description;
    if (body.prompt !== undefined) task.prompt = body.prompt;
    if (body.cron !== undefined) {
      const nextRunAt = computeNextRun(body.cron);
      if (!nextRunAt) return reply.status(400).send({ error: "invalid cron expression" });
      task.cron = body.cron;
      task.nextRunAt = nextRunAt;
    }
    if (body.enabled !== undefined) {
      task.enabled = body.enabled;
      if (task.enabled && !task.nextRunAt) {
        task.nextRunAt = computeNextRun(task.cron);
      }
    }

    await repo.update(task);
    return task;
  });

  app.delete("/scheduler/:agentId/:taskId", {
    schema: { summary: "Delete a scheduled task", tags: ["scheduler"] },
  }, async (request, reply) => {
    const { agentId, taskId } = request.params as { agentId: string; taskId: string };
    if (!isValidAgentId(agentId)) {
      return reply.status(400).send({ error: "Invalid agent id" });
    }
    const repo = new SchedulerRepository(agentId);
    // M32：删除不存在资源与 GET/PUT 同口径返回 404，不再恒 204
    const task = await repo.get(taskId);
    if (!task) return reply.status(404).send({ error: "Task not found" });
    await repo.delete(taskId);
    return reply.status(204).send();
  });
}

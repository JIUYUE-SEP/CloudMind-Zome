import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { authedRequest } from "../helpers/auth.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createServer } from "../../src/api/server.js";
import { AgentRepository } from "../../src/memory/repositories/agent.js";
import { MessageRepository } from "../../src/memory/repositories/message.js";
import { MemoryRepository } from "../../src/memory/repositories/memory.js";
import { ActionRepository } from "../../src/memory/repositories/action.js";
import { LLMCallRepository } from "../../src/memory/repositories/llm-call.js";
import { ConfigRepository } from "../../src/config/repository.js";
import { SessionRepository } from "../../src/conductor/repository.js";
import { BlueprintRepository } from "../../src/blueprint/repository.js";
import { SchedulerRepository } from "../../src/scheduler/repository.js";
import type { ApiContext } from "../../src/api/context.js";
import type { FastifyInstance } from "fastify";
import { restoreDataDir } from "../helpers/env.js";

async function buildContext(agentId: string): Promise<{ context: ApiContext; cleanup: () => Promise<void> }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "scheduler-api-test-"));
  const originalDataDir = process.env.CLOUDMIND_DATA_DIR;
  process.env.CLOUDMIND_DATA_DIR = tmpDir;

  const agentRepository = new AgentRepository();
  await agentRepository.save(agentId, {
    id: agentId,
    name: "Test",
    persona: "",
    model: "mock",
    skills: [],
    tools: [],
  });

  const context: ApiContext = {
    agentRepository,
    getMessageRepository: (id: string) => new MessageRepository(id),
    getMemoryRepository: (id: string) => new MemoryRepository(id),
    getActionRepository: (id: string) => new ActionRepository(id),
    getLLMCallRepository: (id: string) => new LLMCallRepository(id),
    configRepository: new ConfigRepository(),
    sessionRepository: new SessionRepository(),
    blueprintRepository: new BlueprintRepository(),
    getAgentWorker: async () => undefined,
  };

  return {
    context,
    cleanup: async () => {
      await fs.rm(tmpDir, { recursive: true, force: true });
      restoreDataDir(originalDataDir);
    },
  };
}

describe("Scheduler API", () => {
  let context: ApiContext;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    const built = await buildContext("a1");
    context = built.context;
    cleanup = built.cleanup;
  });

  afterEach(async () => {
    await cleanup();
  });

  async function makeApp(): Promise<FastifyInstance> {
    const app = await createServer(context);
    await app.ready();
    return app;
  }

  it("returns 400 for invalid agent id", async () => {
    const app = await makeApp();
    const res = await authedRequest(app.server).get("/scheduler/invalid!");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Invalid agent id");
    await app.close();
  });

  it("M28：POST /scheduler/:agentId 缺 body 返回 400 不 500", async () => {
    const app = await makeApp();
    // 无 content-type 无 body：request.body 为 undefined，原先 TypeError 500
    const res = await authedRequest(app.server).post("/scheduler/a1");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("description, prompt, cron required");
    await app.close();
  });

  it("M28：PUT /scheduler/:agentId/:taskId 缺 body 按无字段变更 no-op 处理（不 500）", async () => {
    const app = await makeApp();
    const createRes = await authedRequest(app.server).post("/scheduler/a1").send({
      description: "task",
      prompt: "do it",
      cron: "0 9 * * *",
    });
    expect(createRes.status).toBe(200);

    const res = await authedRequest(app.server).put(`/scheduler/a1/${createRes.body.id}`);
    expect(res.status).toBe(200);
    expect(res.body.description).toBe("task");
    await app.close();
  });

  it("M32：DELETE 不存在 task 返回 404（不再恒 204）", async () => {
    const app = await makeApp();
    const res = await authedRequest(app.server).delete("/scheduler/a1/nope");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Task not found");
    await app.close();
  });

  it("M27：POST 幽灵 agent 返回 404（拒绝幽灵任务）", async () => {
    const app = await makeApp();
    const res = await authedRequest(app.server).post("/scheduler/ghost").send({
      description: "task",
      prompt: "do it",
      cron: "0 9 * * *",
    });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Agent not found");
    await app.close();
  });

  it("M27：PUT 幽灵 agent 返回 404（拒绝幽灵任务）", async () => {
    const app = await makeApp();
    const res = await authedRequest(app.server)
      .put("/scheduler/ghost/whatever")
      .send({ prompt: "x" });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Agent not found");
    await app.close();
  });

  // ---- K18（OP-0003）：PUT /scheduler 运行时参数校验（enabled 类型 / 空串） ----

  /** K18 夹具：建一个默认启用的任务（POST 校验已保证合法） */
  async function createTask(app: FastifyInstance): Promise<string> {
    const createRes = await authedRequest(app.server).post("/scheduler/a1").send({
      description: "task",
      prompt: "do it",
      cron: "0 9 * * *",
    });
    expect(createRes.status).toBe(200);
    expect(createRes.body.enabled).toBe(true);
    return createRes.body.id as string;
  }

  it("K18：PUT enabled 传字符串 \"false\" → 400 且不落盘（任务仍启用）", async () => {
    const app = await makeApp();
    const taskId = await createTask(app);

    // "false" 字符串是 truthy：修前会落盘并让 tick 继续触发，用户以为关了
    const res = await authedRequest(app.server)
      .put(`/scheduler/a1/${taskId}`)
      .send({ enabled: "false" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("enabled must be a boolean");

    // 落盘校验：直接读盘（等价重启后读），enabled 仍是 boolean true
    const persisted = await new SchedulerRepository("a1").get(taskId);
    expect(persisted?.enabled).toBe(true);
    expect(typeof persisted?.enabled).toBe("boolean");
    await app.close();
  });

  it("K18：PUT enabled 传 0/null → 400（非 boolean 一律拒绝）", async () => {
    const app = await makeApp();
    const taskId = await createTask(app);

    for (const enabled of [0, null]) {
      const res = await authedRequest(app.server)
        .put(`/scheduler/a1/${taskId}`)
        .send({ enabled });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("enabled must be a boolean");
    }

    const persisted = await new SchedulerRepository("a1").get(taskId);
    expect(persisted?.enabled).toBe(true);
    await app.close();
  });

  it("K18：PUT 空/纯空白 description、prompt → 400 且不落盘", async () => {
    const app = await makeApp();
    const taskId = await createTask(app);

    for (const patch of [
      { description: "" },
      { description: "   " },
      { prompt: "" },
      { prompt: " \t " },
    ]) {
      const res = await authedRequest(app.server)
        .put(`/scheduler/a1/${taskId}`)
        .send(patch);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^(description|prompt) must be a non-empty string$/);
    }

    const persisted = await new SchedulerRepository("a1").get(taskId);
    expect(persisted?.description).toBe("task");
    expect(persisted?.prompt).toBe("do it");
    await app.close();
  });

  it("K18：PUT 合法 boolean 与非空串 → 200 且落盘正确", async () => {
    const app = await makeApp();
    const taskId = await createTask(app);

    const res = await authedRequest(app.server)
      .put(`/scheduler/a1/${taskId}`)
      .send({ enabled: false, description: "更新后的任务", prompt: "继续干活" });
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(false);
    expect(res.body.description).toBe("更新后的任务");
    expect(res.body.prompt).toBe("继续干活");

    const persisted = await new SchedulerRepository("a1").get(taskId);
    expect(persisted?.enabled).toBe(false);
    expect(typeof persisted?.enabled).toBe("boolean");
    expect(persisted?.description).toBe("更新后的任务");
    expect(persisted?.prompt).toBe("继续干活");
    await app.close();
  });
});

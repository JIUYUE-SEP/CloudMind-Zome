import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_SIDECAR_ADDR } from "@cloudmind/shared";
import { logger } from "../logger.js";
import { getDataDir } from "../config/paths.js";
import type { ConfigRepository } from "../config/repository.js";
import type { SidecarClient } from "./client.js";

/** 纳用探活短超时（spec 决策 2：200ms——主启动不被慢探活拖住） */
const ADOPT_PROBE_MS = 200;
/** 关停两段式：SIGTERM 后超时升级 SIGKILL（spec 决策 5，照 MCP 关停纪律） */
const SIGKILL_AFTER_MS = 5_000;

export interface SidecarBin {
  command: string;
  args: string[];
  /** 日志展示用的来源描述 */
  display: string;
}

export interface AutostartDeps {
  configRepository: ConfigRepository;
  /** 纳用探活 client（生产 = root.sidecar 同实例；测试注入假 client） */
  sidecarClient?: Pick<SidecarClient, "isAvailable">;
  /** 以下为可测性注入点（生产全缺省） */
  spawnFn?: typeof spawn;
  existsFn?: (p: string) => Promise<boolean>;
  envBin?: string | undefined;
  pathEnv?: string;
  /** 仓内二进制/Cargo.toml 探测基准目录（生产 = process.cwd() 上探） */
  repoDir?: string;
}

async function defaultExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function winExe(name: string): string {
  return process.platform === "win32" ? `${name}.exe` : name;
}

async function findOnPath(name: string, pathEnv: string, exists: (p: string) => Promise<boolean>): Promise<string | undefined> {
  const delimiter = process.platform === "win32" ? ";" : ":";
  const candidates = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name] : [name];
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    for (const candidate of candidates) {
      const full = path.join(dir, candidate);
      if (await exists(full)) return full;
    }
  }
  return undefined;
}

/**
 * 二进制发现序（spec 决策 3）：`ZOME_SIDECAR_BIN` 环境变量 → 仓内 release →
 * 仓内 debug → PATH `zome-sidecar` → `cargo run` 兜底；全灭返回 undefined
 * （调用方 warn 降级，不炸 engine）。
 */
export async function resolveSidecarBin(deps: Pick<AutostartDeps, "existsFn" | "envBin" | "pathEnv" | "repoDir">): Promise<SidecarBin | undefined> {
  const exists = deps.existsFn ?? defaultExists;
  const envBin = deps.envBin !== undefined ? deps.envBin : process.env.ZOME_SIDECAR_BIN;
  const pathEnv = deps.pathEnv ?? process.env.PATH ?? "";
  const repoDir = deps.repoDir ?? process.cwd();

  if (envBin && (await exists(envBin))) {
    return { command: envBin, args: [], display: `ZOME_SIDECAR_BIN=${envBin}` };
  }
  const release = path.join(repoDir, "crates", "zome-sidecar", "target", "release", winExe("zome-sidecar"));
  if (await exists(release)) {
    return { command: release, args: [], display: `仓内 release 二进制（${release}）` };
  }
  const debug = path.join(repoDir, "crates", "zome-sidecar", "target", "debug", winExe("zome-sidecar"));
  if (await exists(debug)) {
    return { command: debug, args: [], display: `仓内 debug 二进制（${debug}）` };
  }
  const onPath = await findOnPath("zome-sidecar", pathEnv, exists);
  if (onPath) {
    return { command: onPath, args: [], display: `PATH 二进制（${onPath}）` };
  }
  const manifest = path.join(repoDir, "crates", "zome-sidecar", "Cargo.toml");
  const cargo = await findOnPath("cargo", pathEnv, exists);
  if (cargo && (await exists(manifest))) {
    return { command: cargo, args: ["run", "--manifest-path", manifest], display: `cargo run（${manifest}）` };
  }
  return undefined;
}

// —— 进程内状态（spec 决策 5：仅内存，本进程 spawn 的 child 引用；
// engine 崩溃侧由 sidecar 收编监控的既有语义兜底） ——
let spawnedChild: ChildProcess | undefined;
/**
 * 在途自启（K21）：`stopSidecar` 需要等它收尾——自启链有多个 await
 * （读配置 → 纳用探活 → 五档发现），关停可能落在 spawn 之前。
 */
let inFlightStart: Promise<void> | undefined;
/** 关停标志（K21）：置位后自启在 spawn 前主动放弃，晚到 spawn 不产生孤儿 */
let shuttingDown = false;
/** 关停等在途自启的上限（K21）：超时只记 warn，不阻断退出 */
const STOP_WAIT_START_MS = 5_000;

/** 测试专用：清进程内 child/在途启动/关停标志（不杀进程——测试用假 child 无真实进程） */
export function __resetAutostartForTest(): void {
  spawnedChild = undefined;
  inFlightStart = undefined;
  shuttingDown = false;
}

/** 测试专用：本进程是否有在管 child（smoke 断言真拉起用） */
export function __hasSpawnedChildForTest(): boolean {
  return spawnedChild !== undefined;
}

/**
 * 自启唤醒（spec 决策 1/2/4；K21 起与关停同步）：开关缺省 false 直返（与现状恒等）；
 * 纳用优先——已有健康 sidecar 在跑直接纳用不重复 spawn；发现序全灭 warn
 * 降级；spawn 后**不等就绪**（健康检查自然接管，向量检索本按健康降级）；
 * spawn 'error' 记 error 一次不重试。任何内部失败只降级不抛出。
 * 关停（`stopSidecar`）期间调用：入口直接放弃，且在途启动在 spawn 前再判一次。
 */
export function startSidecarIfEnabled(deps: AutostartDeps): Promise<void> {
  if (shuttingDown) {
    logger.info("[sidecar-autostart] 关停中，跳过自启（不 spawn）");
    return Promise.resolve();
  }
  const run = runStartSidecar(deps);
  inFlightStart = run;
  const clear = () => {
    if (inFlightStart === run) inFlightStart = undefined;
  };
  run.then(clear, clear);
  return run;
}

async function runStartSidecar(deps: AutostartDeps): Promise<void> {
  let enabled = false;
  try {
    const config = await deps.configRepository.load();
    enabled = config.settings.sidecarAutoStart === true;
  } catch (err) {
    logger.warn({ err: err }, "[sidecar-autostart] 读取配置失败，按开关关处理（恒等降级）");
    return;
  }
  if (!enabled) return;

  if (deps.sidecarClient && (await deps.sidecarClient.isAvailable(ADOPT_PROBE_MS))) {
    logger.info("[sidecar-autostart] 已有健康 sidecar 在跑，纳用不重复 spawn");
    return;
  }

  const bin = await resolveSidecarBin(deps);
  if (!bin) {
    logger.warn("[sidecar-autostart] sidecar 二进制发现序全灭（ZOME_SIDECAR_BIN / 仓内 target / PATH / cargo 均无），按 sidecar 缺席降级（引擎照常）");
    return;
  }

  // K21：发现/探活期间可能已进入关停——spawn 前再判一次，主动放弃避免孤儿
  if (shuttingDown) {
    logger.info("[sidecar-autostart] 关停中，放弃拉起 sidecar（不 spawn）");
    return;
  }

  const spawnFn = deps.spawnFn ?? spawn;
  const child = spawnFn(bin.command, bin.args, {
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      ZOME_SIDECAR_ADDR: process.env.ZOME_SIDECAR_ADDR || DEFAULT_SIDECAR_ADDR,
      CLOUDMIND_DATA_DIR: getDataDir(),
      ZOME_LOG_LEVEL: process.env.ZOME_LOG_LEVEL || "info",
    },
  });
  spawnedChild = child;
  // spawn 失败（ENOENT/EACCES）：error 记一次，不重试风暴（spec 决策 4）
  child.once("error", (err) => {
    if (spawnedChild === child) spawnedChild = undefined;
    logger.error({ err: err, display: bin.display }, "[sidecar-autostart] spawn 失败，按 sidecar 缺席降级（不重试）");
  });
  child.once("exit", (code, signal) => {
    if (spawnedChild === child) spawnedChild = undefined;
    logger.warn({ code, signal }, "[sidecar-autostart] sidecar 进程退出");
  });
  // stdio pipe 进 pino warn 级（spec 决策 6）
  child.stdout?.on("data", (chunk: Buffer) => logger.warn(`[sidecar] ${String(chunk).trimEnd()}`));
  child.stderr?.on("data", (chunk: Buffer) => logger.warn(`[sidecar] ${String(chunk).trimEnd()}`));
  logger.info(`[sidecar-autostart] 已拉起 sidecar（${bin.display}），健康检查自然接管`);
}

/** POSIX 两段式（spec 决策 5）：SIGTERM → 超时 SIGKILL；Windows taskkill /T /F（MCP 同纪律） */
async function terminateChild(child: ChildProcess, killAfterMs: number, spawnFn: typeof spawn = spawn): Promise<void> {
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      // spawnFn 可注入（2026-11-01 review H-1）：win32 分支不经过 child.kill，
      // 此前测试按 POSIX 断言 killCalls 在 Windows 上必失败，等于 taskkill 路径零覆盖
      const killer = spawnFn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      killer.once("exit", () => resolve());
      killer.once("error", () => resolve());
    });
    return;
  }
  let exited = false;
  child.once("exit", () => {
    exited = true;
  });
  try {
    child.kill("SIGTERM");
  } catch (err) {
    logger.warn({ err: err }, "[sidecar-autostart] SIGTERM 发送失败（进程可能已退出）");
    return;
  }
  const deadline = Date.now() + killAfterMs;
  while (!exited && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 20));
  }
  if (!exited) {
    logger.warn(`[sidecar-autostart] SIGTERM ${killAfterMs}ms 未退出，升级 SIGKILL`);
    try {
      child.kill("SIGKILL");
    } catch (err) {
      logger.warn({ err: err }, "[sidecar-autostart] SIGKILL 发送失败（进程可能已退出）");
    }
  }
}

/**
 * 等在途自启收尾（K21）：带上限、永不 reject。超时只记 warn——晚到的 spawn
 * 仍会在 spawn 前看到 shuttingDown 放弃，退出不被拖住。
 */
function waitForInFlightStart(waitMs: number): Promise<void> {
  const inFlight = inFlightStart;
  if (!inFlight) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      logger.warn(`[sidecar-autostart] 在途自启 ${waitMs}ms 内未结束，继续关停（晚到启动由关停标志兜底放弃）`);
      resolve();
    }, waitMs);
    if (typeof timer === "object" && "unref" in timer) timer.unref();
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    inFlight.then(done, done);
  });
}

/**
 * 关停（engine shutdown 链调用；K21 起与在途自启同步）：先置关停标志让晚到的
 * spawn 主动放弃，再等正在进行的自启收尾（上限 `waitStartMs`，超时不阻断退出），
 * 最后两段式终止本进程 spawn 的 sidecar；全程不抛（浮空 promise 禁令——内部
 * 异常一律 warn 吞掉，不阻断退出）。
 */
export async function stopSidecar(opts?: {
  killAfterMs?: number;
  spawnFn?: typeof spawn;
  /** 等在途自启的上限（K21；测试可注入小值，生产缺省 5s） */
  waitStartMs?: number;
}): Promise<void> {
  shuttingDown = true;
  await waitForInFlightStart(opts?.waitStartMs ?? STOP_WAIT_START_MS);
  const child = spawnedChild;
  spawnedChild = undefined;
  if (!child) return;
  try {
    await terminateChild(child, opts?.killAfterMs ?? SIGKILL_AFTER_MS, opts?.spawnFn);
  } catch (err) {
    logger.warn({ err: err }, "[sidecar-autostart] 关停 sidecar 异常（不阻断退出）");
  }
}

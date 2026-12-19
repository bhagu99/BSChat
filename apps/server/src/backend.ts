// Supervises one llama-server process: the model that is loaded right now.
// Only one model is resident at a time; asking for another one stops the
// current process first. A budget check runs before every load.
import { spawn, type ChildProcess } from "node:child_process";
import type { Config } from "./config.ts";
import { checkBudget } from "./budget.ts";
import type { Model, Registry } from "./registry.ts";
import { systemInfo } from "./sysinfo.ts";

export interface Backend {
  /** Makes sure the model is loaded and returns the base URL that serves it. */
  ensure(modelId: string): Promise<string>;
  active(): string | null;
  stop(): Promise<void>;
}

export class BackendError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Longer than h3-guard's kill_grace_s as set in scripts/phone/llama-guarded. */
const STOP_GRACE_MS = 20000;

export class LlamaBackend implements Backend {
  private child: ChildProcess | null = null;
  private model: Model | null = null;
  private loading: Promise<string> | null = null;
  private readonly config: Config;
  private readonly registry: Registry;

  constructor(config: Config, registry: Registry) {
    this.config = config;
    this.registry = registry;
  }

  active(): string | null {
    return this.model?.id ?? null;
  }

  private get baseUrl(): string {
    return `http://127.0.0.1:${this.config.llamaPort}`;
  }

  async ensure(modelId: string): Promise<string> {
    if (this.model?.id === modelId && this.child && this.child.exitCode === null) return this.baseUrl;
    // One load at a time: a second request waits for the first, then re-checks.
    while (this.loading) await this.loading.catch(() => undefined);
    if (this.model?.id === modelId && this.child && this.child.exitCode === null) return this.baseUrl;
    this.loading = this.load(modelId);
    try {
      return await this.loading;
    } finally {
      this.loading = null;
    }
  }

  private async load(modelId: string): Promise<string> {
    const model = this.registry.get(modelId);
    if (!model) throw new BackendError(404, `unknown model "${modelId}"`);
    if (model.runtime !== "llama.cpp") throw new BackendError(400, `model "${modelId}" does not run on llama.cpp`);
    if (!this.registry.isInstalled(model)) throw new BackendError(409, `model "${modelId}" is not installed`);

    const info = systemInfo();
    if (info.mem_available_bytes !== null) {
      const reclaim = this.model?.size_bytes ?? 0;
      const budget = checkBudget(model, {
        availableBytes: info.mem_available_bytes,
        reclaimableBytes: reclaim,
        reserveBytes: this.config.reserveBytes,
        overheadBytes: this.config.overheadBytes,
      });
      if (!budget.ok) throw new BackendError(507, budget.reason);
    }

    await this.stop();
    const file = this.registry.filePath(model)!;
    const args = [
      "-m", file,
      "--host", "127.0.0.1",
      "--port", String(this.config.llamaPort),
      "-t", String(this.config.threads),
      "-c", String(this.config.contextTokens),
      "-ngl", String(this.config.gpuLayers),
    ];
    const child = spawn(this.config.llamaServerBin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderrTail = "";
    child.stderr!.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
    });
    const failed = new Promise<never>((_, reject) => {
      child.once("error", (e) => reject(new BackendError(500, `cannot start ${this.config.llamaServerBin}: ${e.message}`)));
      child.once("exit", (code) => reject(new BackendError(500, `llama-server exited with code ${code} while loading ${modelId}: ${stderrTail.trim().split("\n").slice(-3).join(" | ")}`)));
    });
    failed.catch(() => undefined);
    this.child = child;
    this.model = model;
    try {
      await Promise.race([this.waitHealthy(), failed]);
    } catch (e) {
      await this.stop();
      throw e;
    }
    return this.baseUrl;
  }

  /** llama-server answers /health with 200 once the model is loaded. */
  private async waitHealthy(): Promise<void> {
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) return;
      } catch {
        /* not listening yet */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new BackendError(504, "llama-server did not become ready in 10 minutes");
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.model = null;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.kill("SIGTERM");
    // The child may be a supervisor (h3-guard) that needs time to stop the model
    // process itself. Killing it earlier than its own grace period would leave
    // that process running with nobody watching its temperature.
    const timer = setTimeout(() => child.kill("SIGKILL"), STOP_GRACE_MS);
    await gone;
    clearTimeout(timer);
  }
}

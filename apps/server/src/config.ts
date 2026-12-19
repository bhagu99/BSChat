// Runtime configuration, from environment variables only. Defaults are the
// safe ones: listen on localhost, no LAN access, one model in memory.
import fs from "node:fs";
import path from "node:path";

export interface Config {
  host: string;
  port: number;
  apiKey: string | null;
  /** Second listener on 127.0.0.1 without the key, for the device's own screen. */
  localListener: boolean;
  guardStatusPath: string | null;
  registryPath: string;
  modelsDir: string;
  dbPath: string;
  llamaServerBin: string;
  llamaPort: number;
  threads: number;
  contextTokens: number;
  gpuLayers: number;
  /** RAM that must stay free after a model is loaded, in bytes. */
  reserveBytes: number;
  /** Added to a model's file size when no measured peak is known, in bytes. */
  overheadBytes: number;
  /** Folder with the built chat interface (apps/web/out), or null. */
  webDir: string | null;
  /** One extra origin allowed to call the API from a browser (development). */
  corsOrigin: string | null;
  /** Model used for general requests in "auto" mode; null = first installed general model. */
  defaultModel: string | null;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  return n;
}

function defaultWebDir(root: string): string | null {
  const dir = path.join(root, "apps", "web", "out");
  return fs.existsSync(path.join(dir, "index.html")) ? dir : null;
}

export function loadConfig(root: string): Config {
  const host = process.env.BSCHAT_HOST ?? "127.0.0.1";
  const apiKey = process.env.BSCHAT_API_KEY || null;
  const local = host === "127.0.0.1" || host === "::1" || host === "localhost";
  if (!local && !apiKey) {
    throw new Error("BSCHAT_HOST is not localhost: set BSCHAT_API_KEY before opening the server to the network");
  }
  const dataDir = process.env.BSCHAT_DATA_DIR ?? path.join(root, "data");
  return {
    host,
    port: int("BSCHAT_PORT", 8787),
    apiKey,
    guardStatusPath: process.env.BSCHAT_GUARD_STATUS || null,
    localListener: !local && host !== "0.0.0.0" && host !== "::" && process.env.BSCHAT_LOCAL_LISTENER !== "0",
    registryPath: process.env.BSCHAT_REGISTRY ?? path.join(root, "models", "registry.json"),
    modelsDir: process.env.BSCHAT_MODELS_DIR ?? path.join(dataDir, "models"),
    dbPath: process.env.BSCHAT_DB ?? path.join(dataDir, "bschat.sqlite"),
    llamaServerBin: process.env.BSCHAT_LLAMA_SERVER ?? "llama-server",
    llamaPort: int("BSCHAT_LLAMA_PORT", 8788),
    threads: int("BSCHAT_THREADS", 4),
    contextTokens: int("BSCHAT_CONTEXT", 4096),
    gpuLayers: int("BSCHAT_GPU_LAYERS", 0),
    reserveBytes: int("BSCHAT_RESERVE_MB", 1024) * 1024 * 1024,
    overheadBytes: int("BSCHAT_OVERHEAD_MB", 512) * 1024 * 1024,
    webDir: process.env.BSCHAT_WEB_DIR ?? defaultWebDir(root),
    corsOrigin: process.env.BSCHAT_CORS_ORIGIN || null,
    defaultModel: process.env.BSCHAT_DEFAULT_MODEL || null,
  };
}

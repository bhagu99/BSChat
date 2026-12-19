// Model registry: what BSChat knows about each model, and how sure it is.
import fs from "node:fs";
import path from "node:path";

export type ModelStatus = "measured" | "pinned" | "candidate";

export interface Model {
  id: string;
  name: string;
  category: string;
  runtime: string;
  status: ModelStatus;
  format?: string;
  quantization?: string;
  url?: string;
  file?: string;
  size_bytes?: number;
  sha256?: string;
  license?: string;
  note?: string;
  experimental?: boolean;
  /** Set on models seen to answer well in languages other than English; lower is preferred. */
  multilingual?: number;
  /** Preference order for languages the small models get wrong (measured: Gujarati typed in Latin letters). */
  multilingual_wide?: number;
  /** Peak resident memory seen on the phone, when measured. */
  measured_peak_rss_bytes?: number;
}

const STATUSES = new Set(["measured", "pinned", "candidate"]);
const SHA256 = /^[0-9a-f]{64}$/;
const PINNED_URL = /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\/[^/?#]+$/;

/** Returns every problem found; an empty list means the registry is valid. */
export function validateRegistry(doc: unknown): string[] {
  const errors: string[] = [];
  if (typeof doc !== "object" || doc === null) return ["registry is not an object"];
  const d = doc as Record<string, unknown>;
  if (d.schema !== 1) errors.push("schema must be 1");
  if (!Array.isArray(d.models)) return [...errors, "models must be an array"];
  const seen = new Set<string>();
  for (const [i, raw] of d.models.entries()) {
    const m = raw as Record<string, unknown>;
    const where = typeof m?.id === "string" ? m.id : `models[${i}]`;
    for (const key of ["id", "name", "category", "runtime", "status"]) {
      if (typeof m?.[key] !== "string" || m[key] === "") errors.push(`${where}: ${key} is required`);
    }
    if (typeof m?.id === "string") {
      if (!/^[a-z0-9][a-z0-9.-]*$/.test(m.id)) errors.push(`${where}: id has characters outside a-z 0-9 . -`);
      if (seen.has(m.id)) errors.push(`${where}: duplicate id`);
      seen.add(m.id);
    }
    if (typeof m?.status === "string" && !STATUSES.has(m.status)) errors.push(`${where}: unknown status "${m.status}"`);
    // Anything that can be downloaded and run must be pinned exactly.
    if (m?.status === "measured" || m?.status === "pinned") {
      if (typeof m.url !== "string" || !PINNED_URL.test(m.url)) errors.push(`${where}: url must point at a fixed 40-hex revision`);
      if (typeof m.sha256 !== "string" || !SHA256.test(m.sha256)) errors.push(`${where}: sha256 must be 64 lowercase hex digits`);
      if (!Number.isInteger(m.size_bytes) || (m.size_bytes as number) <= 0) errors.push(`${where}: size_bytes must be a positive integer`);
      if (typeof m.license !== "string" || m.license === "") errors.push(`${where}: license is required`);
      if (typeof m.file !== "string" || m.file !== path.basename(m.file) || m.file.startsWith(".")) {
        errors.push(`${where}: file must be a plain file name`);
      }
    }
  }
  return errors;
}

export class Registry {
  readonly models: Model[];
  private readonly modelsDir: string;

  constructor(models: Model[], modelsDir: string) {
    this.models = models;
    this.modelsDir = modelsDir;
  }

  static load(registryPath: string, modelsDir: string): Registry {
    const doc = JSON.parse(fs.readFileSync(registryPath, "utf8"));
    const errors = validateRegistry(doc);
    if (errors.length) throw new Error(`invalid model registry ${registryPath}:\n  ${errors.join("\n  ")}`);
    return new Registry(doc.models as Model[], modelsDir);
  }

  get(id: string): Model | undefined {
    return this.models.find((m) => m.id === id);
  }

  /** Absolute path of the model's file, or null for a model with no file. */
  filePath(model: Model): string | null {
    return model.file ? path.join(this.modelsDir, model.file) : null;
  }

  /** Installed means: the file is there and has the registry's size. The
   *  checksum is verified at download or import time, not on every listing. */
  isInstalled(model: Model): boolean {
    const p = this.filePath(model);
    if (!p || model.status === "candidate") return false;
    try {
      return fs.statSync(p).size === model.size_bytes;
    } catch {
      return false;
    }
  }

  installedChatModels(): Model[] {
    return this.models.filter((m) => m.runtime === "llama.cpp" && this.isInstalled(m));
  }
}

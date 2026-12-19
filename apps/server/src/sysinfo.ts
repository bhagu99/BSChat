// System readings from /proc and /sys. Every field is null where the
// platform does not provide it (for example on a development PC).
import fs from "node:fs";
import path from "node:path";

function read(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8").trim();
  } catch {
    return null;
  }
}

export function parseMeminfo(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of text.split("\n")) {
    const m = /^(\w+):\s+(\d+)(?:\s+kB)?$/.exec(line.trim());
    if (m) out[m[1]] = Number(m[2]) * 1024;
  }
  return out;
}

export interface SystemInfo {
  mem_total_bytes: number | null;
  mem_available_bytes: number | null;
  swap_total_bytes: number | null;
  swap_free_bytes: number | null;
  max_temp_c: number | null;
  max_temp_zone: string | null;
  battery_percent: number | null;
  battery_status: string | null;
  /** True when a charger or USB host is connected, whatever the battery is doing. */
  external_power: boolean | null;
}

export function systemInfo(root = "/"): SystemInfo {
  const mi = read(path.join(root, "proc/meminfo"));
  const mem = mi ? parseMeminfo(mi) : {};
  let maxTemp: number | null = null;
  let maxZone: string | null = null;
  const thermal = path.join(root, "sys/class/thermal");
  let zones: string[] = [];
  try {
    zones = fs.readdirSync(thermal).filter((z) => z.startsWith("thermal_zone"));
  } catch {
    /* no thermal zones here */
  }
  for (const z of zones) {
    const t = Number(read(path.join(thermal, z, "temp")));
    // Zones report millidegrees; ignore unplugged sensors and nonsense.
    if (!Number.isFinite(t) || t < 1000 || t > 150000) continue;
    if (maxTemp === null || t / 1000 > maxTemp) {
      maxTemp = t / 1000;
      maxZone = read(path.join(thermal, z, "type"));
    }
  }
  let batteryPercent: number | null = null;
  let batteryStatus: string | null = null;
  let externalPower: boolean | null = null;
  const ps = path.join(root, "sys/class/power_supply");
  try {
    for (const s of fs.readdirSync(ps)) {
      if (read(path.join(ps, s, "type")) !== "Battery") {
        const online = read(path.join(ps, s, "online"));
        if (online !== null) externalPower = externalPower === true || online === "1";
        continue;
      }
      if (batteryStatus !== null) continue;
      const cap = Number(read(path.join(ps, s, "capacity")));
      if (Number.isFinite(cap)) batteryPercent = cap;
      batteryStatus = read(path.join(ps, s, "status"));
    }
  } catch {
    /* no power supplies here */
  }
  return {
    mem_total_bytes: mem.MemTotal ?? null,
    mem_available_bytes: mem.MemAvailable ?? null,
    swap_total_bytes: mem.SwapTotal ?? null,
    swap_free_bytes: mem.SwapFree ?? null,
    max_temp_c: maxTemp,
    max_temp_zone: maxZone,
    battery_percent: batteryPercent,
    battery_status: batteryStatus,
    external_power: externalPower,
  };
}

export interface InferenceState {
  /** "paused" while the thermal guard holds the model process, otherwise "running". */
  inference_state: "running" | "paused" | null;
  inference_pause_reason: string | null;
}

/** Reads the status file h3-guard writes for the model process (h3-guard -S). */
export function inferenceState(statusPath: string | null, now = Date.now()): InferenceState {
  const none: InferenceState = { inference_state: null, inference_pause_reason: null };
  if (!statusPath) return none;
  try {
    // The guard rewrites the file every few seconds; an old one is from an earlier run.
    if (now - fs.statSync(statusPath).mtimeMs > 30000) return none;
    const doc = JSON.parse(fs.readFileSync(statusPath, "utf8")) as { state?: unknown; reason?: unknown };
    if (doc.state === "paused") return { inference_state: "paused", inference_pause_reason: typeof doc.reason === "string" && doc.reason ? doc.reason : null };
    if (doc.state === "running") return { inference_state: "running", inference_pause_reason: null };
  } catch {
    /* no guard here, or the file is being rewritten */
  }
  return none;
}

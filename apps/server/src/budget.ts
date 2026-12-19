// Memory budget: decide before loading whether a model fits in RAM.
// The figures are deliberately simple and stated as estimates. A model's
// measured peak, once known, replaces the estimate.
import type { Model } from "./registry.ts";

export interface BudgetInput {
  /** MemAvailable from /proc/meminfo, in bytes. */
  availableBytes: number;
  /** Memory the currently loaded model would give back if unloaded. */
  reclaimableBytes: number;
  reserveBytes: number;
  overheadBytes: number;
}

export interface BudgetResult {
  ok: boolean;
  requiredBytes: number;
  usableBytes: number;
  basis: "measured" | "estimate";
  reason: string;
}

export function requiredBytes(model: Model, overheadBytes: number): { bytes: number; basis: "measured" | "estimate" } {
  if (model.measured_peak_rss_bytes && model.measured_peak_rss_bytes > 0) {
    return { bytes: model.measured_peak_rss_bytes, basis: "measured" };
  }
  if (!model.size_bytes) throw new Error(`model ${model.id} has no size_bytes, cannot budget it`);
  return { bytes: model.size_bytes + overheadBytes, basis: "estimate" };
}

export function checkBudget(model: Model, input: BudgetInput): BudgetResult {
  const need = requiredBytes(model, input.overheadBytes);
  const usable = Math.max(0, input.availableBytes + input.reclaimableBytes - input.reserveBytes);
  const ok = need.bytes <= usable;
  const mib = (b: number) => `${Math.round(b / 1048576)} MiB`;
  return {
    ok,
    requiredBytes: need.bytes,
    usableBytes: usable,
    basis: need.basis,
    reason: ok
      ? `${model.id} needs about ${mib(need.bytes)} (${need.basis}); ${mib(usable)} usable`
      : `${model.id} needs about ${mib(need.bytes)} (${need.basis}) but only ${mib(usable)} is usable after keeping ${mib(input.reserveBytes)} free`,
  };
}

import test from "node:test";
import assert from "node:assert/strict";
import { checkBudget } from "../src/budget.ts";
import { parseMeminfo } from "../src/sysinfo.ts";

const GiB = 1024 ** 3;
const model = { id: "m", name: "M", category: "general", runtime: "llama.cpp", status: "pinned" as const, size_bytes: 2 * GiB };
const limits = { reserveBytes: 1 * GiB, overheadBytes: 0.5 * GiB, reclaimableBytes: 0 };

test("a model fits when file size plus overhead is within available minus reserve", () => {
  const r = checkBudget(model, { ...limits, availableBytes: 4 * GiB });
  assert.equal(r.ok, true);
  assert.equal(r.requiredBytes, 2.5 * GiB);
  assert.equal(r.basis, "estimate");
});

test("a model is refused when it would eat into the reserve", () => {
  const r = checkBudget(model, { ...limits, availableBytes: 3 * GiB });
  assert.equal(r.ok, false);
  assert.match(r.reason, /only 2048 MiB is usable/);
});

test("memory of the model being replaced counts as available", () => {
  const r = checkBudget(model, { ...limits, availableBytes: 3 * GiB, reclaimableBytes: 1 * GiB });
  assert.equal(r.ok, true);
});

test("a measured peak replaces the estimate", () => {
  const r = checkBudget({ ...model, measured_peak_rss_bytes: 3 * GiB }, { ...limits, availableBytes: 4.5 * GiB });
  assert.equal(r.basis, "measured");
  assert.equal(r.requiredBytes, 3 * GiB);
  assert.equal(r.ok, true);
});

test("meminfo is parsed to bytes", () => {
  const m = parseMeminfo("MemTotal:        9758220 kB\nMemAvailable:    9287120 kB\nHugePages_Total:       0\n");
  assert.equal(m.MemTotal, 9758220 * 1024);
  assert.equal(m.MemAvailable, 9287120 * 1024);
  assert.equal(m.HugePages_Total, 0);
});

test("the guard's status file tells whether the model process is paused", async () => {
  const { inferenceState } = await import("../src/sysinfo.ts");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bschat-guard-")), "status.json");
  assert.equal(inferenceState(null).inference_state, null);
  assert.equal(inferenceState(file).inference_state, null, "no file yet");
  fs.writeFileSync(file, JSON.stringify({ state: "paused", reason: "thermal pause threshold" }));
  assert.deepEqual(inferenceState(file), { inference_state: "paused", inference_pause_reason: "thermal pause threshold" });
  fs.writeFileSync(file, JSON.stringify({ state: "running", reason: "" }));
  assert.equal(inferenceState(file).inference_state, "running");
  assert.equal(inferenceState(file, Date.now() + 60000).inference_state, null, "a stale file is ignored");
});

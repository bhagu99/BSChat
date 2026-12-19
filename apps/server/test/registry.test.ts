import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Registry, validateRegistry } from "../src/registry.ts";

const repoRegistry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../models/registry.json");

const pinned = {
  id: "m1", name: "M1", category: "general", runtime: "llama.cpp", status: "pinned",
  url: "https://huggingface.co/org/repo/resolve/" + "a".repeat(40) + "/m1.gguf",
  file: "m1.gguf", size_bytes: 5, sha256: "b".repeat(64), license: "Apache-2.0",
};

test("the repository's registry is valid", () => {
  const doc = JSON.parse(fs.readFileSync(repoRegistry, "utf8"));
  assert.deepEqual(validateRegistry(doc), []);
});

test("a pinned model needs a fixed revision, checksum, size, licence and plain file name", () => {
  const bad = { ...pinned, url: "https://huggingface.co/org/repo/resolve/main/m1.gguf", sha256: "xyz", size_bytes: 0, license: "", file: "../m1.gguf" };
  const errors = validateRegistry({ schema: 1, models: [bad] });
  assert.equal(errors.length, 5);
});

test("candidates need no download details; duplicate ids and unknown statuses are rejected", () => {
  const c = { id: "c1", name: "C", category: "x", runtime: "unverified", status: "candidate" };
  assert.deepEqual(validateRegistry({ schema: 1, models: [c] }), []);
  assert.equal(validateRegistry({ schema: 1, models: [c, c] }).length, 1);
  assert.equal(validateRegistry({ schema: 1, models: [{ ...c, status: "ready" }] }).length, 1);
});

test("installed means the file exists with the registry's size", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bschat-reg-"));
  const reg = new Registry([pinned as never], dir);
  assert.equal(reg.isInstalled(reg.get("m1")!), false);
  fs.writeFileSync(path.join(dir, "m1.gguf"), "1234");
  assert.equal(reg.isInstalled(reg.get("m1")!), false, "wrong size");
  fs.writeFileSync(path.join(dir, "m1.gguf"), "12345");
  assert.equal(reg.isInstalled(reg.get("m1")!), true);
  assert.deepEqual(reg.installedChatModels().map((m) => m.id), ["m1"]);
  fs.rmSync(dir, { recursive: true });
});

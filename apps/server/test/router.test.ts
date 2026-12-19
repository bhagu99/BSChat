import test from "node:test";
import assert from "node:assert/strict";
import { classify, route } from "../src/router.ts";
import { Registry } from "../src/registry.ts";

const cases: [string, string][] = [
  ["Write a function that reverses a string", "coding"],
  ["Why does this fail?\n```py\nprint(x)\n```", "coding"],
  ["My Python script throws a traceback on import numpy", "coding"],
  ["How do I do a git rebase onto main?", "coding"],
  ["Solve the equation 3x + 5 = 20", "math"],
  ["What is 17 * 23?", "math"],
  ["Find the derivative of x^3", "math"],
  ["Think through this step by step: should we buy or rent?", "reasoning"],
  ["Compare electric cars with petrol cars", "reasoning"],
  ["Tell me a story about a lighthouse", "general"],
  ["What is the capital of France?", "general"],
  ["I was born in 1990 and live in Surat", "general"],
];

test("rules classify typical requests", () => {
  for (const [text, want] of cases) assert.equal(classify(text).category, want, text);
});

function registry(ids: [string, string][]): Registry {
  const r = new Registry(ids.map(([id, category]) => ({ id, name: id, category, runtime: "llama.cpp", status: "pinned" as const })), "/nonexistent");
  r.isInstalled = () => true;
  return r;
}

test("the category's model is used when installed, otherwise the general one", () => {
  const both = registry([["gen", "general"], ["coder", "coding"]]);
  assert.deepEqual(route("fix this bug in my function", both), { model: "coder", category: "coding", reason: "asks to work on code", fallback: false });
  assert.equal(route("Tell me a story", both)!.model, "gen");
  const onlyGeneral = registry([["small", "routing"], ["gen", "general"], ["gen2", "general"]]);
  const r = route("Solve the equation 2x = 4", onlyGeneral)!;
  assert.equal(r.model, "gen");
  assert.equal(r.category, "math");
  assert.equal(r.fallback, true);
});

test("a configured default model wins for general requests; no model means no route", () => {
  const reg = registry([["gen", "general"], ["gen2", "general"]]);
  assert.equal(route("hello", reg, "gen2")!.model, "gen2");
  assert.equal(route("hello", reg, "missing")!.model, "gen");
  assert.equal(route("hello", registry([])), null);
});

test("messages in other languages go to a model that handles them", async () => {
  const { needsMultilingual } = await import("../src/router.ts");
  assert.equal(needsMultilingual("भारत की राजधानी क्या है?"), true);
  assert.equal(needsMultilingual("mujhe chai banane ka tarika batao"), true);
  assert.equal(needsMultilingual("Привет, как дела?"), true);
  assert.equal(needsMultilingual("What is the capital of India?"), false);
  assert.equal(needsMultilingual("Tell me about the Taj Mahal in Agra"), false);
  const reg = new Registry(
    [
      { id: "tiny", name: "Tiny", category: "general", runtime: "llama.cpp", status: "pinned" },
      { id: "multi-b", name: "B", category: "general", runtime: "llama.cpp", status: "pinned", multilingual: 2 },
      { id: "multi-a", name: "A", category: "general", runtime: "llama.cpp", status: "pinned", multilingual: 1 },
    ],
    "/nonexistent",
  );
  reg.isInstalled = () => true;
  assert.equal(route("भारत की राजधानी क्या है?", reg)!.model, "multi-a");
  assert.equal(route("What is the capital of India?", reg)!.model, "tiny");
});

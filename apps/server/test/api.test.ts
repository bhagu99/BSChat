// End-to-end tests of the HTTP API against a stand-in for llama-server.
// No model runs here: these check BSChat's own behaviour (routing, storage,
// streaming pass-through, auth), not inference.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { BackendError, type Backend } from "../src/backend.ts";
import { Store } from "../src/db.ts";
import { Registry } from "../src/registry.ts";
import { createApp, SseTextCollector } from "../src/server.ts";

function listen(server: http.Server): Promise<string> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
}

/** Answers like llama-server: echoes how many messages it was given. */
function fakeUpstream(seen: unknown[]): http.Server {
  return http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      seen.push(body);
      const words = ["got", ` ${body.messages.length}`, " messages"];
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const w of words) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`);
        res.end("data: [DONE]\n\n");
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: words.join("") } }] }));
      }
    });
  });
}

async function setup(apiKey: string | null = null, webDir: string | null = null) {
  const seen: unknown[] = [];
  const upstream = fakeUpstream(seen);
  const upstreamUrl = await listen(upstream);
  const store = new Store(":memory:");
  const registry = new Registry([{ id: "m1", name: "M1", category: "general", runtime: "llama.cpp", status: "pinned" }], "/nonexistent");
  registry.isInstalled = () => true;
  let active: string | null = null;
  const backend: Backend = {
    async ensure(id) {
      if (id !== "m1") throw new BackendError(404, `unknown model "${id}"`);
      active = id;
      return upstreamUrl;
    },
    active: () => active,
    async stop() {},
  };
  const app = createApp({ registry, store, backend, apiKey, webDir });
  const url = await listen(app);
  const close = () => {
    app.close();
    upstream.close();
    store.close();
  };
  return { url, seen, store, close };
}

const json = (body: unknown, extra: Record<string, string> = {}) => ({ method: "POST", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(body) });

test("plain chat completion is passed through", async () => {
  const t = await setup();
  const r = await fetch(`${t.url}/v1/chat/completions`, json({ model: "m1", messages: [{ role: "user", content: "hi" }] }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).choices[0].message.content, "got 1 messages");
  t.close();
});

test("a stored conversation sends its history and saves both sides, also when streaming", async () => {
  const t = await setup();
  const conv = await (await fetch(`${t.url}/api/conversations`, json({ title: "Test" }))).json();
  const ask = (content: string, stream: boolean) =>
    fetch(`${t.url}/v1/chat/completions`, json({ model: "m1", stream, conversation_id: conv.id, messages: [{ role: "user", content }] }));

  const first = await ask("one", true);
  assert.equal(first.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const collector = new SseTextCollector();
  collector.push(await first.text());
  assert.equal(collector.text, "got 1 messages");

  await (await ask("two", false)).text();
  assert.equal((t.seen[1] as { messages: unknown[] }).messages.length, 3, "history of two plus the new message");

  const full = await (await fetch(`${t.url}/api/conversations/${conv.id}`)).json();
  assert.deepEqual(full.messages.map((m: { role: string; content: string }) => [m.role, m.content]), [
    ["user", "one"], ["assistant", "got 1 messages"], ["user", "two"], ["assistant", "got 3 messages"],
  ]);
  assert.equal(full.messages[1].model, "m1");
  t.close();
});

test("conversations can be renamed, pinned, searched and deleted", async () => {
  const t = await setup();
  const a = await (await fetch(`${t.url}/api/conversations`, json({ title: "Alpha" }))).json();
  const b = await (await fetch(`${t.url}/api/conversations`, json({ title: "Beta" }))).json();
  t.store.addMessage(a.id, "user", "where is the lighthouse");
  const patch = (id: string, body: unknown) => fetch(`${t.url}/api/conversations/${id}`, { ...json(body), method: "PATCH" });
  assert.equal((await (await patch(a.id, { title: "Renamed", pinned: true })).json()).title, "Renamed");
  assert.equal((await patch(a.id, { pinned: "yes" })).status, 400);
  const list = (await (await fetch(`${t.url}/api/conversations`)).json()).conversations;
  assert.deepEqual(list.map((c: { id: string }) => c.id), [a.id, b.id], "pinned first");
  const found = (await (await fetch(`${t.url}/api/conversations?q=lighthouse`)).json()).conversations;
  assert.deepEqual(found.map((c: { id: string }) => c.id), [a.id]);
  assert.equal((await fetch(`${t.url}/api/conversations/${a.id}`, { method: "DELETE" })).status, 204);
  assert.equal((await fetch(`${t.url}/api/conversations/${a.id}`)).status, 404);
  assert.equal(t.store.listMessages(a.id).length, 0, "messages go with their conversation");
  t.close();
});

test("model auto routes by rule, reports the choice and stores the real model", async () => {
  const t = await setup();
  const conv = await (await fetch(`${t.url}/api/conversations`, json({}))).json();
  const r = await fetch(`${t.url}/v1/chat/completions`, json({ model: "auto", conversation_id: conv.id, messages: [{ role: "user", content: "Solve the equation 2x = 4" }] }));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-bschat-model"), "m1");
  assert.match(r.headers.get("x-bschat-route") ?? "", /^math; .*using the general one$/);
  await r.text();
  assert.equal((t.seen[0] as { model: string }).model, "m1", "the model server never sees 'auto'");
  assert.equal(t.store.listMessages(conv.id)[1].model, "m1");
  t.close();
});

test("truncate drops a message and everything after it", async () => {
  const t = await setup();
  const conv = await (await fetch(`${t.url}/api/conversations`, json({}))).json();
  t.store.addMessage(conv.id, "user", "a");
  const second = t.store.addMessage(conv.id, "assistant", "b");
  t.store.addMessage(conv.id, "user", "c");
  const r = await fetch(`${t.url}/api/conversations/${conv.id}/truncate`, json({ from_message_id: second.id }));
  assert.deepEqual(await r.json(), { removed: 2 });
  assert.deepEqual(t.store.listMessages(conv.id).map((m) => m.content), ["a"]);
  assert.equal((await fetch(`${t.url}/api/conversations/${conv.id}/truncate`, json({ from_message_id: second.id }))).status, 404);
  t.close();
});

test("the built interface is served, and URLs cannot escape its folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bschat-web-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<h1>ui</h1>");
  fs.writeFileSync(path.join(dir, "..", "bschat-secret.txt"), "secret");
  const t = await setup("key", dir);
  const home = await fetch(`${t.url}/`);
  assert.equal(home.status, 200);
  assert.equal(await home.text(), "<h1>ui</h1>");
  for (const evil of ["/../bschat-secret.txt", "/..%2fbschat-secret.txt", "/%2e%2e/bschat-secret.txt", "/..%5cbschat-secret.txt"]) {
    const r = await new Promise<number>((resolve) => http.get(`${t.url}${evil}`, { headers: { authorization: "Bearer key" } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }));
    assert.equal(r, 404, evil);
  }
  assert.equal((await fetch(`${t.url}/api/models`)).status, 401, "the API still needs the key");
  t.close();
  fs.rmSync(path.join(dir, "..", "bschat-secret.txt"));
  fs.rmSync(dir, { recursive: true });
});

test("bad requests are refused with clear errors", async () => {
  const t = await setup();
  const post = (body: unknown) => fetch(`${t.url}/v1/chat/completions`, json(body));
  assert.equal((await post({ messages: [{ role: "user", content: "x" }] })).status, 400);
  assert.equal((await post({ model: "m1", messages: [] })).status, 400);
  assert.equal((await post({ model: "m1", messages: [{ role: "tool", content: "x" }] })).status, 400);
  assert.equal((await post({ model: "nope", messages: [{ role: "user", content: "x" }] })).status, 404);
  assert.equal((await post({ model: "m1", conversation_id: "00000000-0000-0000-0000-000000000000", messages: [{ role: "user", content: "x" }] })).status, 404);
  assert.equal((await fetch(`${t.url}/v1/chat/completions`, { method: "POST", body: "{not json" })).status, 400);
  assert.equal((await fetch(`${t.url}/nothing`)).status, 404);
  t.close();
});

test("with an API key set, every route but /healthz needs it", async () => {
  const t = await setup("secret-key");
  assert.equal((await fetch(`${t.url}/healthz`)).status, 200);
  assert.equal((await fetch(`${t.url}/v1/models`)).status, 401);
  assert.equal((await fetch(`${t.url}/v1/models`, { headers: { authorization: "Bearer wrong-key!" } })).status, 401);
  assert.equal((await fetch(`${t.url}/v1/models`, { headers: { authorization: "Bearer secret-key" } })).status, 200);
  t.close();
});

test("reasoning before the answer is off unless the request asks for it", async () => {
  const t = await setup();
  try {
    const ask = (extra: object) =>
      fetch(`${t.url}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "m1", messages: [{ role: "user", content: "hi" }], ...extra }) });
    await ask({});
    await ask({ thinking: true });
    await ask({ chat_template_kwargs: { enable_thinking: true, other: 1 } });
    const seen = t.seen as Record<string, unknown>[];
    assert.deepEqual(seen[0].chat_template_kwargs, { enable_thinking: false });
    assert.deepEqual(seen[1].chat_template_kwargs, { enable_thinking: true });
    assert.deepEqual(seen[2].chat_template_kwargs, { enable_thinking: true, other: 1 }, "a caller's own setting is left alone");
    assert.ok(seen.every((b) => !("thinking" in b)), "the BSChat field is not passed on");
  } finally {
    t.close();
  }
});

test("chat requests are answered one at a time", async () => {
  const t = await setup();
  try {
    const ask = () => fetch(`${t.url}/v1/chat/completions`, json({ model: "m1", stream: true, messages: [{ role: "user", content: "hi" }] })).then((r) => r.text());
    const answers = await Promise.all([ask(), ask(), ask()]);
    assert.equal(answers.length, 3);
    for (const a of answers) assert.match(a, /\[DONE\]/);
    // A request that fails must still pass the turn on.
    const bad = await fetch(`${t.url}/v1/chat/completions`, json({ model: "nope", messages: [{ role: "user", content: "hi" }] }));
    assert.equal(bad.status, 404);
    assert.match(await ask(), /\[DONE\]/);
  } finally {
    t.close();
  }
});

test("a message in Hindi or Gujarati makes the model answer in that language", async () => {
  const t = await setup();
  try {
    const ask = (messages: object[]) =>
      fetch(`${t.url}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "m1", messages }) });
    await ask([{ role: "user", content: "shopping kaise kare" }]);
    await ask([{ role: "user", content: "How do I shop online?" }]);
    await ask([{ role: "user", content: "shopping kaise kare" }, { role: "assistant", content: "…" }, { role: "user", content: "ok" }]);
    await ask([{ role: "system", content: "Answer in French." }, { role: "user", content: "shopping kaise kare" }]);
    await ask([{ role: "user", content: "ઓનલાઇન ખરીદી કેવી રીતે કરવી?" }]);
    const seen = (t.seen as { messages: { role: string; content: string }[] }[]).map((b) => b.messages[0]);
    assert.equal(seen[0].role, "system");
    assert.match(seen[0].content, /Reply only in Hindi, written in Devanagari script/);
    assert.equal(seen[1].role, "user", "English is left alone");
    assert.match(seen[2].content, /Hindi/, "a short follow-up keeps the language of the conversation");
    assert.equal(seen[3].content, "Answer in French.", "a caller's own system message is left alone");
    assert.match(seen[4].content, /Reply only in Gujarati, written in Gujarati script/);
  } finally {
    t.close();
  }
});

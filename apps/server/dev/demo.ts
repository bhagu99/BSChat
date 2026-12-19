// Interface development without a model: serves the built interface and the
// real API, but answers come from a canned stand-in, not from inference.
// Nothing shown by this script is evidence of model behaviour or speed.
//   node dev/demo.ts        then open http://127.0.0.1:8787
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { Backend } from "../src/backend.ts";
import { Store } from "../src/db.ts";
import { Registry } from "../src/registry.ts";
import { createApp } from "../src/server.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = [
  "This is a **stand-in answer** for interface work. No model is running.\n\n",
  "| Feature | Shown here |\n|---|---|\n| Table | yes |\n| Code | yes |\n| Formula | yes |\n\n",
  "```ts\nfunction add(a: number, b: number): number {\n  return a + b; // highlighted\n}\n```\n\n",
  "Inline math $e^{i\\pi} + 1 = 0$ and a block:\n\n$$\\int_0^1 x^2\\,dx = \\tfrac{1}{3}$$\n",
].join("");

const upstream = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", async () => {
    const body = JSON.parse(raw);
    const last = body.messages[body.messages.length - 1].content;
    const text = `You said: "${last}" (message ${body.messages.length} of this chat).\n\n${SAMPLE}`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const piece of text.match(/[\s\S]{1,6}/g) ?? []) {
      if (res.destroyed) return;
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, 25));
    }
    res.end("data: [DONE]\n\n");
  });
});

upstream.listen(0, "127.0.0.1", () => {
  const upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  const registry = new Registry([{ id: "stand-in", name: "Stand-in (no model)", category: "general", runtime: "llama.cpp", status: "pinned" }], here);
  registry.isInstalled = () => true;
  let active: string | null = null;
  const backend: Backend = {
    async ensure(id) {
      active = id;
      return upstreamUrl;
    },
    active: () => active,
    async stop() {},
  };
  const app = createApp({ registry, store: new Store(":memory:"), backend, apiKey: null, webDir: path.resolve(here, "../../web/out") });
  app.listen(8787, "127.0.0.1", () => console.log("BSChat interface demo (stand-in answers) on http://127.0.0.1:8787"));
});

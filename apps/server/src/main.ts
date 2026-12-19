// Entry point: `node src/main.ts` from apps/server.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LlamaBackend } from "./backend.ts";
import { loadConfig } from "./config.ts";
import { Store } from "./db.ts";
import { Registry } from "./registry.ts";
import { createApp } from "./server.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const config = loadConfig(root);
fs.mkdirSync(config.modelsDir, { recursive: true });
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

const registry = Registry.load(config.registryPath, config.modelsDir);
const store = new Store(config.dbPath);
const backend = new LlamaBackend(config, registry);
const deps = { registry, store, backend, guardStatusPath: config.guardStatusPath, webDir: config.webDir, corsOrigin: config.corsOrigin, defaultModel: config.defaultModel };
const app = createApp({ ...deps, apiKey: config.apiKey });
// When the server is opened to another address, the device's own screen still
// reaches it on localhost, without the key: same trust as the localhost default.
const local = config.localListener ? createApp({ ...deps, apiKey: null }) : null;
local?.listen(config.port, "127.0.0.1", () => console.log(`bschat-server also listening on http://127.0.0.1:${config.port} (this device only, no key)`));

app.listen(config.port, config.host, () => {
  console.log(`bschat-server listening on http://${config.host}:${config.port}`);
  console.log(config.webDir ? `chat interface served from ${config.webDir}` : "chat interface not built (apps/web/out missing): API only");
  console.log(`installed chat models: ${registry.installedChatModels().map((m) => m.id).join(", ") || "none"}`);
});

async function shutdown(): Promise<void> {
  app.close();
  local?.close();
  await backend.stop();
  store.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

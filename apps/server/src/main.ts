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
const app = createApp({ registry, store, backend, apiKey: config.apiKey, webDir: config.webDir, corsOrigin: config.corsOrigin, defaultModel: config.defaultModel });

app.listen(config.port, config.host, () => {
  console.log(`bschat-server listening on http://${config.host}:${config.port}`);
  console.log(config.webDir ? `chat interface served from ${config.webDir}` : "chat interface not built (apps/web/out missing): API only");
  console.log(`installed chat models: ${registry.installedChatModels().map((m) => m.id).join(", ") || "none"}`);
});

async function shutdown(): Promise<void> {
  app.close();
  await backend.stop();
  store.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

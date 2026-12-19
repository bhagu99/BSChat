// HTTP API: OpenAI-compatible chat on /v1, BSChat's own resources on /api.
import fs from "node:fs";
import path from "node:path";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { BackendError, type Backend } from "./backend.ts";
import type { Store, Message } from "./db.ts";
import type { Registry } from "./registry.ts";
import { detectLanguage, languageInstruction } from "./language.ts";
import { route } from "./router.ts";
import { inferenceState, systemInfo } from "./sysinfo.ts";

export interface AppDeps {
  registry: Registry;
  store: Store;
  backend: Backend;
  apiKey: string | null;
  /** Status file of the thermal guard around the model process, if there is one. */
  guardStatusPath?: string | null;
  webDir?: string | null;
  corsOrigin?: string | null;
  /** Preferred model for general requests in "auto" mode. */
  defaultModel?: string | null;
}

const MAX_BODY = 4 * 1024 * 1024;
const CHAT_ROLES = new Set(["system", "user", "assistant"]);

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

function sendError(res: ServerResponse, status: number, message: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  send(res, status, { error: { message, type: status >= 500 ? "server_error" : "invalid_request_error" } });
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "request body too large");
    chunks.push(chunk as Buffer);
  }
  let doc: unknown;
  try {
    doc = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "request body is not valid JSON");
  }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) throw new HttpError(400, "request body must be a JSON object");
  return doc as Record<string, unknown>;
}

function authorized(req: IncomingMessage, apiKey: string | null): boolean {
  if (!apiKey) return true;
  const header = req.headers.authorization ?? "";
  const given = Buffer.from(header.startsWith("Bearer ") ? header.slice(7) : "");
  const want = Buffer.from(apiKey);
  return given.length === want.length && timingSafeEqual(given, want);
}

const turns = new WeakMap<object, Promise<void>>();

/** Resolves when every earlier chat request on this backend has finished; call the result to pass the turn on. */
function takeTurn(backend: object): Promise<() => void> {
  const earlier = turns.get(backend) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => (release = resolve));
  turns.set(backend, earlier.then(() => mine));
  return earlier.then(() => release);
}

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function parseMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, "messages must be a non-empty array");
  return raw.map((m, i) => {
    const role = (m as Record<string, unknown>)?.role;
    const content = (m as Record<string, unknown>)?.content;
    if (typeof role !== "string" || !CHAT_ROLES.has(role)) throw new HttpError(400, `messages[${i}].role must be system, user or assistant`);
    if (typeof content !== "string") throw new HttpError(400, `messages[${i}].content must be a string`);
    return { role: role as ChatMessage["role"], content };
  });
}

/** Pulls the assistant's text out of a stream of OpenAI-style SSE bytes. */
export class SseTextCollector {
  private pending = "";
  text = "";
  push(chunk: string): void {
    this.pending += chunk;
    let nl: number;
    while ((nl = this.pending.indexOf("\n")) >= 0) {
      const line = this.pending.slice(0, nl).trim();
      this.pending = this.pending.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
        if (typeof delta === "string") this.text += delta;
      } catch {
        /* a partial or non-JSON event: nothing to collect */
      }
    }
  }
}

async function chatCompletions(req: IncomingMessage, res: ServerResponse, deps: AppDeps): Promise<void> {
  const body = await readJson(req);
  if (typeof body.model !== "string" || !body.model) throw new HttpError(400, "model is required");
  const stream = body.stream === true;
  const conversationId = body.conversation_id;
  delete body.conversation_id;

  let messages: ChatMessage[];
  let newUserMessage: ChatMessage | null = null;
  if (conversationId !== undefined) {
    // Stored conversation: the client sends only the new user message; the
    // history comes from the database, so switching models keeps the context.
    if (typeof conversationId !== "string" || !deps.store.getConversation(conversationId)) throw new HttpError(404, "conversation not found");
    const incoming = parseMessages(body.messages);
    newUserMessage = incoming[incoming.length - 1];
    if (incoming.length !== 1 || newUserMessage.role !== "user") {
      throw new HttpError(400, "with conversation_id, messages must hold exactly one user message");
    }
    const history = deps.store.listMessages(conversationId).map((m: Message) => ({ role: m.role, content: m.content }));
    messages = [...history, newUserMessage];
  } else {
    messages = parseMessages(body.messages);
  }

  // "auto": pick the model from the newest user message, by fixed rules.
  let routeNote: string | null = null;
  if (body.model === "auto") {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const r = route(lastUser?.content ?? "", deps.registry, deps.defaultModel ?? null);
    if (!r) throw new HttpError(409, "no chat model is installed");
    body.model = r.model;
    routeNote = `${r.category}; ${r.reason}${r.fallback ? "; no model of that kind installed, using the general one" : ""}`;
  }
  // Answer in the user's language. A short message that shows no language of its
  // own ("ok", "aur?") keeps the language of the two user messages before it; a
  // longer one in plain English switches back.
  if (!messages.some((m) => m.role === "system")) {
    const users = [...messages].reverse().filter((m) => m.role === "user");
    let lang = users[0] ? detectLanguage(users[0].content) : null;
    if (!lang && users[0] && users[0].content.trim().split(/\s+/).length <= 3) lang = users.slice(1, 3).map((m) => detectLanguage(m.content)).find((l) => l !== null) ?? null;
    if (lang) messages = [{ role: "system", content: languageInstruction(lang) }, ...messages];
  }
  const model = body.model as string;
  const routeHeaders: Record<string, string> = { "x-bschat-model": model, ...(routeNote ? { "x-bschat-route": routeNote } : {}) };

  // One answer at a time: a second request waits its turn instead of switching
  // the model under the answer that is being written.
  const release = await takeTurn(deps.backend);
  try {
  const base = await deps.backend.ensure(model);
  if (newUserMessage) deps.store.addMessage(conversationId as string, "user", newUserMessage.content);

  // Stop generating when the client goes away (the Stop button).
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });

  // "thinking" is a BSChat field: models that can reason before answering
  // (Qwen3) do so only when asked, because on a phone it multiplies the wait.
  const thinking = body.thinking === true;
  delete body.thinking;
  if (body.chat_template_kwargs === undefined) body.chat_template_kwargs = { enable_thinking: thinking };

  const upstream = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, messages, stream }),
    signal: abort.signal,
  });

  if (!stream || !upstream.ok || !upstream.body) {
    const text = await upstream.text();
    if (upstream.ok && conversationId) {
      try {
        const content = JSON.parse(text)?.choices?.[0]?.message?.content;
        if (typeof content === "string" && content) deps.store.addMessage(conversationId as string, "assistant", content, model);
      } catch {
        /* upstream sent something unexpected; pass it through unchanged */
      }
    }
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json", ...routeHeaders });
    res.end(text);
    return;
  }

  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", connection: "keep-alive", "x-accel-buffering": "no", ...routeHeaders });
  const collector = new SseTextCollector();
  const decoder = new TextDecoder();
  try {
    for await (const chunk of upstream.body) {
      collector.push(decoder.decode(chunk, { stream: true }));
      res.write(chunk);
    }
  } catch {
    /* aborted by the client or the model process died; keep what arrived */
  } finally {
    // A stopped answer is still saved, so the conversation shows what was read.
    if (conversationId && collector.text) deps.store.addMessage(conversationId as string, "assistant", collector.text, model);
    res.end();
  }
  } finally {
    release();
  }
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json",
};

/** Serves a file of the built interface. Returns false when there is none. */
function serveStatic(webDir: string, urlPath: string, res: ServerResponse): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return false;
  }
  if (rel.includes("\0")) return false;
  const root = path.resolve(webDir);
  let file = path.resolve(root, "." + path.posix.normalize("/" + rel));
  // Never leave the interface folder, whatever the URL says.
  if (file !== root && !file.startsWith(root + path.sep)) return false;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    const data = fs.readFileSync(file);
    const hashed = urlPath.startsWith("/_next/static/");
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": data.length,
      "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createApp(deps: AppDeps): http.Server {
  return http.createServer((req, res) => {
    handle(req, res, deps).catch((e: unknown) => {
      if (e instanceof HttpError || e instanceof BackendError) sendError(res, e.status, e.message);
      else if ((e as Error)?.name === "AbortError") res.end();
      else sendError(res, 500, (e as Error)?.message ?? "internal error");
    });
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, deps: AppDeps): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const p = url.pathname;
  const method = req.method ?? "GET";

  if (deps.corsOrigin && req.headers.origin === deps.corsOrigin) {
    res.setHeader("access-control-allow-origin", deps.corsOrigin);
    res.setHeader("vary", "origin");
    res.setHeader("access-control-expose-headers", "x-bschat-model, x-bschat-route");
    if (method === "OPTIONS") {
      res.writeHead(204, { "access-control-allow-methods": "GET, POST, PATCH, DELETE", "access-control-allow-headers": "content-type, authorization", "access-control-max-age": "600" });
      res.end();
      return;
    }
  }
  if (p === "/healthz" && method === "GET") return send(res, 200, { ok: true });
  // The interface itself holds no data, so it is served without the key.
  if (deps.webDir && method === "GET" && !p.startsWith("/v1/") && !p.startsWith("/api/") && serveStatic(deps.webDir, p, res)) return;
  if (!authorized(req, deps.apiKey)) throw new HttpError(401, "missing or wrong API key");

  if (p === "/v1/models" && method === "GET") {
    const data = deps.registry.installedChatModels().map((m) => ({ id: m.id, object: "model", owned_by: "bschat", created: 0 }));
    if (data.length) data.unshift({ id: "auto", object: "model", owned_by: "bschat", created: 0 });
    return send(res, 200, { object: "list", data });
  }
  if (p === "/v1/chat/completions" && method === "POST") return chatCompletions(req, res, deps);

  if (p === "/api/models" && method === "GET") {
    const models = deps.registry.models.map((m) => ({ ...m, installed: deps.registry.isInstalled(m), active: deps.backend.active() === m.id }));
    return send(res, 200, { models });
  }
  if (p === "/api/system" && method === "GET") return send(res, 200, { ...systemInfo(), ...inferenceState(deps.guardStatusPath ?? null), active_model: deps.backend.active() });

  if (p === "/api/conversations" && method === "GET") {
    return send(res, 200, { conversations: deps.store.listConversations(url.searchParams.get("q") ?? undefined) });
  }
  if (p === "/api/conversations" && method === "POST") {
    const body = await readJson(req);
    if (body.title !== undefined && (typeof body.title !== "string" || body.title.length > 200)) throw new HttpError(400, "title must be a string of at most 200 characters");
    return send(res, 201, deps.store.createConversation(body.title as string | undefined));
  }
  const cut = /^\/api\/conversations\/([0-9a-f-]{36})\/truncate$/.exec(p);
  if (cut && method === "POST") {
    // Used by "regenerate" and "edit message": drop a message and all after it.
    const body = await readJson(req);
    if (typeof body.from_message_id !== "string") throw new HttpError(400, "from_message_id is required");
    const removed = deps.store.truncateFrom(cut[1], body.from_message_id);
    if (removed === null) throw new HttpError(404, "message not found in this conversation");
    return send(res, 200, { removed });
  }
  const one = /^\/api\/conversations\/([0-9a-f-]{36})$/.exec(p);
  if (one) {
    const id = one[1];
    if (method === "GET") {
      const c = deps.store.getConversation(id);
      if (!c) throw new HttpError(404, "conversation not found");
      return send(res, 200, { ...c, messages: deps.store.listMessages(id) });
    }
    if (method === "PATCH") {
      const body = await readJson(req);
      const patch: { title?: string; pinned?: boolean } = {};
      if (body.title !== undefined) {
        if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 200) throw new HttpError(400, "title must be 1 to 200 characters");
        patch.title = body.title.trim();
      }
      if (body.pinned !== undefined) {
        if (typeof body.pinned !== "boolean") throw new HttpError(400, "pinned must be true or false");
        patch.pinned = body.pinned;
      }
      const c = deps.store.updateConversation(id, patch);
      if (!c) throw new HttpError(404, "conversation not found");
      return send(res, 200, c);
    }
    if (method === "DELETE") {
      if (!deps.store.deleteConversation(id)) throw new HttpError(404, "conversation not found");
      res.writeHead(204);
      res.end();
      return;
    }
  }
  throw new HttpError(404, `no route for ${method} ${p}`);
}

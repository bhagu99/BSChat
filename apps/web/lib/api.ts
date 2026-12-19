// Client for the BSChat server. Same origin in production; in development
// set NEXT_PUBLIC_API_BASE to the server's address.
const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

export interface Conversation {
  id: string;
  title: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
}

export interface Message {
  id: string;
  role: "system" | "user" | "assistant";
  content: string;
  model: string | null;
}

export interface ModelInfo {
  id: string;
  name: string;
  category: string;
  runtime: string;
  status: string;
  installed: boolean;
  active: boolean;
  size_bytes?: number;
}

/** Thrown when the server wants an API key (it is open to the network). */
export class NeedsKeyError extends Error {
  constructor() {
    super("This BSChat server needs its API key.");
    this.name = "NeedsKeyError";
  }
}

const KEY_STORE = "bschat-api-key";
export const getApiKey = (): string => (typeof localStorage === "undefined" ? "" : (localStorage.getItem(KEY_STORE) ?? ""));
export const setApiKey = (key: string): void => localStorage.setItem(KEY_STORE, key.trim());

function withKey(init: RequestInit = {}): RequestInit {
  const key = getApiKey();
  return key ? { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${key}` } } : init;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, withKey(init));
  if (res.status === 401) throw new NeedsKeyError();
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      message = (await res.json())?.error?.message ?? message;
    } catch {
      /* not JSON: keep the status line */
    }
    throw new Error(message);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const post = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export interface SystemInfo {
  battery_percent: number | null;
  battery_status: string | null;
  external_power: boolean | null;
  max_temp_c: number | null;
  inference_state: "running" | "paused" | null;
}

export const api = {
  system: () => request<SystemInfo>("/api/system"),
  models: () => request<{ models: ModelInfo[] }>("/api/models").then((r) => r.models),
  conversations: (q?: string) => request<{ conversations: Conversation[] }>(`/api/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => r.conversations),
  conversation: (id: string) => request<Conversation & { messages: Message[] }>(`/api/conversations/${id}`),
  create: (title?: string) => request<Conversation>("/api/conversations", post(title ? { title } : {})),
  update: (id: string, patch: { title?: string; pinned?: boolean }) => request<Conversation>(`/api/conversations/${id}`, post(patch, "PATCH")),
  remove: (id: string) => request<void>(`/api/conversations/${id}`, { method: "DELETE" }),
  truncate: (id: string, fromMessageId: string) => request<{ removed: number }>(`/api/conversations/${id}/truncate`, post({ from_message_id: fromMessageId })),
};

export interface ChatRequest {
  model: string;
  messages: { role: string; content: string }[];
  conversationId?: string;
  /** Let the model reason before answering: better on hard questions, much slower. */
  thinking?: boolean;
  signal: AbortSignal;
  onText: (delta: string) => void;
  /** Called once with the model that answers (relevant for "auto"). */
  onModel?: (model: string, route: string | null) => void;
}

/** Streams one answer. Resolves when the stream ends or is aborted. */
export async function streamChat({ model, messages, conversationId, thinking, signal, onText, onModel }: ChatRequest): Promise<void> {
  const res = await fetch(BASE + "/v1/chat/completions", {
    ...withKey(post({ model, messages, stream: true, thinking: thinking === true, ...(conversationId ? { conversation_id: conversationId } : {}) })),
    signal,
  });
  if (res.status === 401) throw new NeedsKeyError();
  if (!res.ok || !res.body) {
    let message = `${res.status} ${res.statusText}`;
    try {
      message = (await res.json())?.error?.message ?? message;
    } catch {
      /* keep the status line */
    }
    throw new Error(message);
  }
  const answering = res.headers.get("x-bschat-model");
  if (answering) onModel?.(answering, res.headers.get("x-bschat-route"));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let reasoningOpen = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, nl).trim();
      pending = pending.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const d = JSON.parse(data)?.choices?.[0]?.delta;
        // Reasoning arrives in its own field; show it as the folded "thinking"
        // part of the answer, so a reasoning model is not a silent wait.
        const reasoning = d?.reasoning_content;
        if (typeof reasoning === "string" && reasoning) {
          onText(reasoningOpen ? reasoning : "<think>" + reasoning);
          reasoningOpen = true;
        }
        const delta = d?.content;
        if (typeof delta === "string" && delta) {
          onText(reasoningOpen ? "</think>" + delta : delta);
          reasoningOpen = false;
        }
      } catch {
        /* partial event */
      }
    }
  }
}

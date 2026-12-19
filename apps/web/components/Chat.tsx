"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, NeedsKeyError, setApiKey, streamChat, type Conversation, type Message, type ModelInfo } from "@/lib/api";
import Markdown, { CopyButton } from "./Markdown";
import Battery from "./Battery";
import { IconClose, IconEdit, IconGhost, IconMenu, IconMoon, IconPin, IconPlus, IconRetry, IconSearch, IconSend, IconStop, IconSun, IconTrash } from "./Icons";

type Shown = Pick<Message, "role" | "content" | "model"> & { id?: string; route?: string | null };

const iconButton = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-rail hover:text-ink disabled:opacity-40";

// The theme lives on <html class="dark">; components read it from there.
function subscribeTheme(onChange: () => void) {
  window.addEventListener("bschat-theme", onChange);
  return () => window.removeEventListener("bschat-theme", onChange);
}
const isDark = () => document.documentElement.classList.contains("dark");

const SUGGESTIONS = ["Explain how a rainbow forms", "Write a Python function that reverses a string", "Give me three ideas for dinner", "What is 15% of 240?"];

/** Model groups in the selector, in display order. */
const CATEGORIES: [string, string][] = [
  ["routing", "Fast"],
  ["general", "General"],
  ["advanced", "Advanced"],
  ["coding", "Coding"],
  ["reasoning", "Reasoning"],
  ["math", "Maths"],
];

export default function Chat() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelId, setModelId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [query, setQuery] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [messages, setMessages] = useState<Shown[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [thinking, setThinking] = useState(false);
  // While an answer is being written, ask whether the device has paused the model to cool down.
  const [cooling, setCooling] = useState<number | true | null>(null);
  useEffect(() => {
    if (!streaming) return;
    const check = () => api.system().then((s) => setCooling(s.inference_state === "paused" ? (s.max_temp_c ?? true) : null)).catch(() => {});
    const timer = setInterval(check, 4000);
    return () => {
      clearInterval(timer);
      setCooling(null);
    };
  }, [streaming]);
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const [needsKey, setNeedsKey] = useState(false);
  const [keyText, setKeyText] = useState("");
  const [reload, setReload] = useState(0);
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const installed = models.filter((m) => m.installed && m.runtime === "llama.cpp");

  /** Shows an error, or the key form when the server asks for its key. */
  const fail = useCallback((e: unknown) => {
    if (e instanceof NeedsKeyError) setNeedsKey(true);
    else setError((e as Error).message);
  }, []);

  const refreshList = useCallback(async (q: string) => {
    try {
      setConversations(await api.conversations(q || undefined));
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  useEffect(() => {
    api
      .models()
      .then((list) => {
        setModels(list);
        const usable = list.filter((m) => m.installed && m.runtime === "llama.cpp");
        const saved = localStorage.getItem("bschat-model");
        if (usable.length) setModelId(saved === "auto" || usable.some((m) => m.id === saved) ? saved! : "auto");
      })
      .catch((e: Error) => (e instanceof NeedsKeyError ? setNeedsKey(true) : setError(`Cannot reach the BSChat server: ${e.message}`)));
  }, [reload]);

  useEffect(() => {
    const t = setTimeout(() => refreshList(query), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [query, refreshList, reload]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  function toggleTheme() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("bschat-theme", next ? "dark" : "light");
    window.dispatchEvent(new Event("bschat-theme"));
  }

  function chooseModel(id: string) {
    setModelId(id);
    localStorage.setItem("bschat-model", id);
  }

  function newChat(temp: boolean) {
    abortRef.current?.abort();
    setCurrentId(null);
    setTemporary(temp);
    setMessages([]);
    setError(null);
    setEditing(null);
    setSidebar(false);
    inputRef.current?.focus();
  }

  async function open(id: string) {
    abortRef.current?.abort();
    setError(null);
    setEditing(null);
    setSidebar(false);
    try {
      const c = await api.conversation(id);
      setCurrentId(id);
      setTemporary(false);
      setMessages(c.messages);
    } catch (e) {
      fail(e);
    }
  }

  /** Sends `text` after the messages in `history` and streams the answer. */
  async function run(text: string, history: Shown[], conversationId: string | null) {
    if (!modelId) {
      setError("No model is installed. Copy a model file from the registry into the models folder.");
      return;
    }
    setError(null);
    setStreaming(true);
    const user: Shown = { role: "user", content: text, model: null };
    setMessages([...history, user, { role: "assistant", content: "", model: modelId === "auto" ? null : modelId }]);
    const abort = new AbortController();
    abortRef.current = abort;
    let id = conversationId;
    try {
      if (!temporary && !id) {
        id = (await api.create(text.replace(/\s+/g, " ").trim().slice(0, 60) || "New chat")).id;
        setCurrentId(id);
      }
      await streamChat({
        model: modelId,
        thinking,
        conversationId: temporary ? undefined : id!,
        // A stored conversation keeps its history on the server.
        messages: temporary ? [...history, user].map(({ role, content }) => ({ role, content })) : [{ role: "user", content: text }],
        signal: abort.signal,
        onModel: (answering, route) =>
          setMessages((prev) => [...prev.slice(0, -1), { ...prev[prev.length - 1], model: answering, route }]),
        onText: (delta) =>
          setMessages((prev) => {
            const last = prev[prev.length - 1];
            return [...prev.slice(0, -1), { ...last, content: last.content + delta }];
          }),
      });
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail(e);
    } finally {
      setStreaming(false);
      abortRef.current = null;
      if (!temporary && id) {
        // Reload to pick up the stored message ids (needed for edit and regenerate).
        try {
          const c = await api.conversation(id);
          setMessages((prev) => (c.messages.length >= prev.length - 1 ? c.messages : prev));
        } catch {
          /* keep what is on screen */
        }
        refreshList(query);
      }
    }
  }

  function send() {
    const text = draft.trim();
    if (!text || streaming) return;
    setDraft("");
    run(text, messages, currentId);
  }

  /** Re-asks from the user message at `index`, optionally with new text. */
  async function redo(index: number, text: string) {
    if (streaming) return;
    const target = messages[index];
    setEditing(null);
    try {
      if (!temporary && currentId && target.id) await api.truncate(currentId, target.id);
      await run(text, messages.slice(0, index), currentId);
    } catch (e) {
      fail(e);
    }
  }

  function regenerate() {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") return redo(i, messages[i].content);
    }
  }

  async function rename(id: string) {
    const title = renameText.trim();
    setRenaming(null);
    if (!title) return;
    try {
      await api.update(id, { title });
      refreshList(query);
    } catch (e) {
      fail(e);
    }
  }

  async function togglePin(c: Conversation) {
    try {
      await api.update(c.id, { pinned: !c.pinned });
      refreshList(query);
    } catch (e) {
      fail(e);
    }
  }

  async function remove(c: Conversation) {
    setDeleting(null);
    try {
      await api.remove(c.id);
      if (c.id === currentId) newChat(false);
      refreshList(query);
    } catch (e) {
      fail(e);
    }
  }

  const current = conversations.find((c) => c.id === currentId);
  const lastIsAnswer = messages.length > 0 && messages[messages.length - 1].role === "assistant";

  if (needsKey) {
    return (
      <form
        className="mx-auto flex h-dvh max-w-sm flex-col justify-center gap-3 px-4"
        onSubmit={(e) => {
          e.preventDefault();
          setApiKey(keyText);
          setKeyText("");
          setNeedsKey(false);
          setError(null);
          setReload((n) => n + 1);
        }}
      >
        <h1 className="text-xl font-semibold">BSChat API key</h1>
        <p className="text-sm text-muted">This server is open to the network, so it asks for the key it was started with. The key is kept in this browser only.</p>
        <label className="text-sm font-medium" htmlFor="apikey">API key</label>
        <input id="apikey" type="password" autoComplete="off" autoFocus value={keyText} onChange={(e) => setKeyText(e.target.value)} className="h-10 rounded-lg border border-line bg-panel px-3" />
        <button type="submit" disabled={!keyText.trim()} className="h-10 rounded-lg bg-accent font-medium text-accent-ink disabled:opacity-40">Continue</button>
      </form>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      {sidebar && <button aria-label="Close menu" className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setSidebar(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] flex-col border-r border-line bg-rail transition-transform md:static md:translate-x-0 ${sidebar ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex items-center gap-2 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={28} height={28} className="rounded-md" />
          <span className="flex-1 text-lg font-semibold">BSChat</span>
          <button className={`${iconButton} md:hidden`} aria-label="Close menu" onClick={() => setSidebar(false)}>
            <IconClose />
          </button>
        </div>
        <div className="flex gap-2 px-3">
          <button className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-accent font-medium text-accent-ink hover:opacity-90" onClick={() => newChat(false)}>
            <IconPlus /> New chat
          </button>
          <button className="flex h-10 w-10 items-center justify-center rounded-lg border border-line text-muted hover:bg-panel hover:text-ink" aria-label="New temporary chat (not saved)" title="Temporary chat (not saved)" onClick={() => newChat(true)}>
            <IconGhost />
          </button>
        </div>
        <label className="mx-3 mt-3 flex items-center gap-2 rounded-lg border border-line bg-panel px-2 text-muted focus-within:border-accent">
          <IconSearch />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" aria-label="Search chats" className="h-9 w-full bg-transparent text-sm text-ink outline-none focus-visible:outline-none placeholder:text-muted" />
        </label>
        <nav className="mt-2 flex-1 overflow-y-auto px-2 pb-2" aria-label="Conversations">
          {conversations.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted">{query ? "No chats match." : "No saved chats yet."}</p>}
          <ul className="flex flex-col gap-0.5">
            {conversations.map((c) => (
              <li key={c.id} className={`group flex items-center rounded-lg ${c.id === currentId ? "bg-panel" : "hover:bg-panel/60"}`}>
                {renaming === c.id ? (
                  <input
                    autoFocus
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    onBlur={() => rename(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") rename(c.id);
                      if (e.key === "Escape") setRenaming(null);
                    }}
                    aria-label="Chat title"
                    maxLength={200}
                    className="m-1 h-8 w-full rounded-md border border-accent bg-panel px-2 text-sm outline-none"
                  />
                ) : (
                  <>
                    <button className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-2 text-left text-sm" onClick={() => open(c.id)}>
                      {c.pinned && <span className="text-accent"><IconPin filled /></span>}
                      <span className="truncate">{c.title}</span>
                    </button>
                    <span className="flex opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                      <button className={`${iconButton} h-8 w-8`} aria-label={c.pinned ? "Unpin chat" : "Pin chat"} onClick={() => togglePin(c)}><IconPin filled={c.pinned} /></button>
                      <button className={`${iconButton} h-8 w-8`} aria-label="Rename chat" onClick={() => { setRenaming(c.id); setRenameText(c.title); }}><IconEdit /></button>
                      <button className={`${iconButton} h-8 w-8 hover:text-danger`} aria-label="Delete chat" onClick={() => setDeleting(c)}><IconTrash /></button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-2 border-t border-line px-3 py-2 text-xs text-muted">
          <p className="flex-1">Runs on this device. Nothing leaves it.</p>
          <button className={iconButton} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>{dark ? <IconSun /> : <IconMoon />}</button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-2 py-2">
          <button className={`${iconButton} md:hidden`} aria-label="Open menu" onClick={() => setSidebar(true)}><IconMenu /></button>
          <h1 className="hidden min-w-0 flex-1 truncate px-1 text-base font-medium md:block">{temporary ? "Temporary chat" : (current?.title ?? "New chat")}</h1>
          <label className="sr-only" htmlFor="model">Model</label>
          <select id="model" value={modelId} onChange={(e) => chooseModel(e.target.value)} disabled={streaming || installed.length === 0} className="h-10 min-w-0 flex-1 rounded-full border border-line bg-panel px-3 text-sm font-medium md:max-w-xs md:flex-none">
            {installed.length === 0 && <option value="">No model installed</option>}
            {installed.length > 0 && <option value="auto">Auto</option>}
            {CATEGORIES.filter(([key]) => installed.some((m) => m.category === key)).map(([key, label]) => (
              <optgroup key={key} label={label}>
                {installed.filter((m) => m.category === key).map((m) => (
                  <option key={m.id} value={m.id}>{m.name}{m.active ? " (loaded)" : ""}</option>
                ))}
              </optgroup>
            ))}
            {installed.filter((m) => !CATEGORIES.some(([key]) => key === m.category)).map((m) => (
              <option key={m.id} value={m.id}>{m.name}{m.active ? " (loaded)" : ""}</option>
            ))}
          </select>
          <Battery />
          <button className={`${iconButton} md:hidden`} aria-label="New chat" onClick={() => newChat(false)}><IconPlus /></button>
          <button className={`${iconButton} max-md:hidden`} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>{dark ? <IconSun /> : <IconMoon />}</button>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-5 px-3 py-5">
            {messages.length === 0 && (
              <div className="py-10 text-center">
                <p className="text-2xl font-semibold">What can I help with?</p>
                <p className="mt-2 text-sm text-muted">{temporary ? "This chat is not saved and is forgotten when you leave it." : "Answers are generated on this device and may take a moment to start."}</p>
                <div className="-mx-3 mt-6 flex gap-2 overflow-x-auto px-3 pb-1 md:mx-0 md:flex-wrap md:justify-center md:px-0">
                  {SUGGESTIONS.map((text) => (
                    <button key={text} type="button" className="shrink-0 whitespace-nowrap rounded-full border border-line bg-panel px-3.5 py-2 text-sm hover:border-accent" onClick={() => { setDraft(text); inputRef.current?.focus(); }}>{text}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={m.id ?? `u${i}`} className="group flex flex-col items-end gap-1">
                  {editing === i ? (
                    <div className="w-full rounded-2xl border border-accent bg-panel p-2">
                      <textarea autoFocus value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} aria-label="Edit message" className="w-full resize-y bg-transparent p-1 outline-none" />
                      <div className="flex justify-end gap-2">
                        <button className="h-9 rounded-md px-3 text-sm text-muted hover:bg-rail" onClick={() => setEditing(null)}>Cancel</button>
                        <button className="h-9 rounded-md bg-accent px-3 text-sm font-medium text-accent-ink disabled:opacity-40" disabled={!editText.trim()} onClick={() => redo(i, editText.trim())}>Send</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex max-w-full items-end justify-end gap-0.5">
                      <button className={`${iconButton} h-8 w-8 opacity-60 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100`} aria-label="Edit message" disabled={streaming} onClick={() => { setEditing(i); setEditText(m.content); }}><IconEdit /></button>
                      <div className="min-w-0 max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-user px-4 py-2.5 [overflow-wrap:anywhere]">{m.content}</div>
                    </div>
                  )}
                </div>
              ) : (
                <div key={m.id ?? `a${i}`} className="flex flex-col items-start gap-1">
                  <div className="max-w-full rounded-2xl rounded-bl-md border border-line bg-panel px-4 py-3">
                    {m.content ? <Markdown text={m.content} /> : <p className="cursor text-muted">{streaming ? "Getting the model ready" : "(no answer)"}</p>}
                  </div>
                  {!(streaming && i === messages.length - 1) && m.content && (
                    <div className="flex items-center gap-0.5 pl-1 text-xs text-muted">
                      <CopyButton text={m.content} label="Copy answer" />
                      {i === messages.length - 1 && <button className={`${iconButton} h-8 w-8`} aria-label="Regenerate answer" title="Regenerate" onClick={regenerate}><IconRetry /></button>}
                      {m.model && <span className="ml-1 font-mono" title={m.route ?? undefined}>{m.model}{m.route ? ` · ${m.route.split(";")[0]}` : ""}</span>}
                    </div>
                  )}
                </div>
              ),
            )}
            {streaming && cooling !== null && (
              <div role="status" className="rounded-lg border border-line bg-rail px-3 py-2 text-sm text-muted">
                Paused to cool down{typeof cooling === "number" ? ` (${Math.round(cooling)} °C)` : ""}. The answer continues by itself when the phone is cooler.
              </div>
            )}
            {error && (
              <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                {error}
                {!streaming && lastIsAnswer && <button className="ml-2 underline" onClick={regenerate}>Try again</button>}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        <form className="border-t border-line bg-bg px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <div className="mx-auto flex max-w-3xl flex-col gap-1 rounded-3xl border border-line bg-panel px-3 pb-2 pt-2 shadow-sm focus-within:border-accent">
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={1}
              placeholder="Message BSChat"
              aria-label="Message"
              className="max-h-40 min-h-10 w-full resize-none bg-transparent px-1 py-2 outline-none placeholder:text-muted [field-sizing:content]"
            />
            <div className="flex items-center gap-2">
              <button type="button" aria-pressed={thinking} title="Think before answering: better on hard questions, much slower" onClick={() => setThinking((v) => !v)} className={`h-9 shrink-0 rounded-full border px-3.5 text-sm ${thinking ? "border-accent bg-accent text-accent-ink" : "border-line text-muted"}`}>{thinking ? "Thinking on" : "Think"}</button>
              <span className="flex-1" />
              {streaming ? (
                <button type="button" aria-label="Stop generating" className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-bg" onClick={() => abortRef.current?.abort()}><IconStop /></button>
              ) : (
                <button type="submit" aria-label="Send message" disabled={!draft.trim()} className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink disabled:opacity-40"><IconSend /></button>
              )}
            </div>
          </div>
        </form>
      </main>

      {deleting && (
        // Drawn inside the page: a browser dialog opens as its own window, which does not fit a phone screen.
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDeleting(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-title" className="w-full max-w-sm rounded-2xl border border-line bg-panel p-4 shadow-lg" onClick={(e) => e.stopPropagation()}>
            <h2 id="delete-title" className="text-base font-medium">Delete this chat?</h2>
            <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">&ldquo;{deleting.title}&rdquo; will be removed. This cannot be undone.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button autoFocus className="h-10 rounded-md px-4 text-sm hover:bg-rail" onClick={() => setDeleting(null)}>Cancel</button>
              <button className="h-10 rounded-md bg-danger px-4 text-sm font-medium text-white" onClick={() => remove(deleting)}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

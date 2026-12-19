// Conversation store on SQLite (node:sqlite, built into Node).
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export interface Conversation {
  id: string;
  title: string;
  pinned: boolean;
  created_at: number;
  updated_at: number;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "system" | "user" | "assistant";
  content: string;
  model: string | null;
  created_at: number;
}

const ROLES = new Set(["system", "user", "assistant"]);

export class Store {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        model TEXT,
        created_at INTEGER NOT NULL,
        seq INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages(conversation_id, seq);
    `);
  }

  close(): void {
    this.db.close();
  }

  private row(r: Record<string, unknown>): Conversation {
    return {
      id: String(r.id),
      title: String(r.title),
      pinned: r.pinned === 1,
      created_at: Number(r.created_at),
      updated_at: Number(r.updated_at),
    };
  }

  createConversation(title = "New chat"): Conversation {
    const now = Date.now();
    const id = randomUUID();
    this.db.prepare("INSERT INTO conversations (id, title, pinned, created_at, updated_at) VALUES (?, ?, 0, ?, ?)").run(id, title, now, now);
    return { id, title, pinned: false, created_at: now, updated_at: now };
  }

  getConversation(id: string): Conversation | null {
    const r = this.db.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return r ? this.row(r) : null;
  }

  /** Pinned first, then most recently used. `query` matches titles and message text. */
  listConversations(query?: string): Conversation[] {
    const order = "ORDER BY pinned DESC, updated_at DESC";
    if (query && query.trim()) {
      const like = `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`;
      const rows = this.db
        .prepare(
          `SELECT DISTINCT c.* FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
           WHERE c.title LIKE ? ESCAPE '\\' OR m.content LIKE ? ESCAPE '\\' ${order}`,
        )
        .all(like, like) as Record<string, unknown>[];
      return rows.map((r) => this.row(r));
    }
    return (this.db.prepare(`SELECT * FROM conversations ${order}`).all() as Record<string, unknown>[]).map((r) => this.row(r));
  }

  updateConversation(id: string, patch: { title?: string; pinned?: boolean }): Conversation | null {
    const current = this.getConversation(id);
    if (!current) return null;
    const title = patch.title !== undefined ? patch.title : current.title;
    const pinned = patch.pinned !== undefined ? patch.pinned : current.pinned;
    this.db.prepare("UPDATE conversations SET title = ?, pinned = ? WHERE id = ?").run(title, pinned ? 1 : 0, id);
    return { ...current, title, pinned };
  }

  deleteConversation(id: string): boolean {
    return this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id).changes > 0;
  }

  addMessage(conversationId: string, role: Message["role"], content: string, model: string | null = null): Message {
    if (!ROLES.has(role)) throw new Error(`unknown role "${role}"`);
    const now = Date.now();
    const id = randomUUID();
    const next = this.db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM messages WHERE conversation_id = ?").get(conversationId) as { n: number };
    this.db
      .prepare("INSERT INTO messages (id, conversation_id, role, content, model, created_at, seq) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, conversationId, role, content, model, now, next.n);
    this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now, conversationId);
    return { id, conversation_id: conversationId, role, content, model, created_at: now };
  }

  /** Deletes the given message and every later one. Returns how many went. */
  truncateFrom(conversationId: string, messageId: string): number | null {
    const row = this.db.prepare("SELECT seq FROM messages WHERE id = ? AND conversation_id = ?").get(messageId, conversationId) as { seq: number } | undefined;
    if (!row) return null;
    return Number(this.db.prepare("DELETE FROM messages WHERE conversation_id = ? AND seq >= ?").run(conversationId, row.seq).changes);
  }

  listMessages(conversationId: string): Message[] {
    return this.db
      .prepare("SELECT id, conversation_id, role, content, model, created_at FROM messages WHERE conversation_id = ? ORDER BY seq")
      .all(conversationId) as unknown as Message[];
  }
}

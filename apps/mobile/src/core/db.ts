export type Row = Record<string, unknown>;
export type Arg = string | number | null;
/** The small part of SQLite the app uses. Tests supply Node's SQLite; the app supplies SQLCipher. */
export interface Db {
  run(sql: string, ...a: Arg[]): Promise<number>;
  all<T>(sql: string, ...a: Arg[]): Promise<T[]>;
  get<T>(sql: string, ...a: Arg[]): Promise<T | null>;
  tx<T>(fn: () => Promise<T>): Promise<T>;
}

const MIGRATIONS = [
  `CREATE TABLE chats (peer TEXT PRIMARY KEY, username TEXT NOT NULL, state TEXT NOT NULL, ttl INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0, reset_at INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE messages (id TEXT PRIMARY KEY, peer TEXT NOT NULL REFERENCES chats ON DELETE CASCADE, mine INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL,
     state TEXT NOT NULL, reply_to TEXT, ttl INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, read INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX messages_chat ON messages (peer, at);
   CREATE INDEX messages_expiry ON messages (expires_at) WHERE expires_at IS NOT NULL;
   CREATE TABLE reactions (target TEXT NOT NULL REFERENCES messages ON DELETE CASCADE, mine INTEGER NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (target, mine));
   CREATE TABLE attachments (msg_id TEXT PRIMARY KEY, peer TEXT NOT NULL, kind TEXT NOT NULL, media_id TEXT, key TEXT NOT NULL, sha256 TEXT NOT NULL, cipher_size INTEGER NOT NULL, size INTEGER NOT NULL,
     mime TEXT NOT NULL, name TEXT, width INTEGER, height INTEGER, duration_ms INTEGER, thumb TEXT, file TEXT, state TEXT NOT NULL, parts TEXT NOT NULL DEFAULT '[]', acked INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE jobs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, peer TEXT NOT NULL REFERENCES chats ON DELETE CASCADE, content TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued', at INTEGER NOT NULL, resent INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX jobs_state ON jobs (state, seq);
   CREATE TABLE file_trash (file TEXT PRIMARY KEY);
   CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);`,
  `ALTER TABLE attachments ADD COLUMN wave TEXT;`,
  `ALTER TABLE chats ADD COLUMN nick TEXT;`,
  // When the contact last changed state (request, accepted): places a chat without messages in the list.
  `ALTER TABLE chats ADD COLUMN since INTEGER NOT NULL DEFAULT 0;`,
];
export async function migrate(db: Db, exec: (sql: string) => Promise<void>): Promise<void> {
  const v = (await db.get<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? 0;
  for (let i = v; i < MIGRATIONS.length; i++) await db.tx(async () => { await exec(MIGRATIONS[i]!); await exec(`PRAGMA user_version = ${i + 1}`); });
}

/** nick is a name this phone's owner chose. It is never sent anywhere. */
export type Chat = { peer: string; username: string; nick: string | null; state: 'accepted' | 'incoming' | 'outgoing' | 'blocked' | 'removed'; ttl: number; paused: number; reset_at: number; since: number };
export const nameOf = (c: { nick?: string | null; username: string }) => c.nick || c.username;
export type MsgState = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'expired' | 'received';
export type Msg = { id: string; peer: string; mine: number; kind: 'msg' | 'deleted' | 'unreadable' | 'key_changed' | 'timer' | 'call' | 'renamed'; text: string; at: number; state: MsgState; reply_to: string | null; ttl: number; expires_at: number | null; read: number };
/** What a call line in the chat says; stored as JSON in its text. `missed` also covers calls nobody has answered yet. */
export type CallInfo = { video: boolean; end: 'missed' | 'unanswered' | 'declined' | 'busy' | 'failed' | 'done'; sec: number };
export const callInfo = (text: string): CallInfo => { try { const c = JSON.parse(text) as CallInfo; return { video: !!c.video, end: c.end, sec: Number(c.sec) || 0 }; } catch { return { video: false, end: 'missed', sec: 0 }; } };
export type AttState = 'queued' | 'uploading' | 'done' | 'remote' | 'failed' | 'tampered' | 'gone' | 'cleared';
export type Att = { msg_id: string; peer: string; kind: 'photo' | 'video' | 'document' | 'voice'; media_id: string | null; key: string; sha256: string; cipher_size: number; size: number; mime: string; name: string | null; width: number | null; height: number | null; duration_ms: number | null; thumb: string | null; wave: string | null; file: string | null; state: AttState; parts: string; acked: number };

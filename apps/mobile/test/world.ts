// NOTE: the crypto and server here are simple stand-ins, used only to test the app's own logic.
// Real encryption is tested by modules/secure-core (Android) and apps/server/test (libsignal).
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Contact, Envelope, SendMessage } from '@sotto/protocol';
import { type Api, HttpError, OfflineError } from '../src/core/api.ts';
import { type Arg, type Db, migrate } from '../src/core/db.ts';
import { type CallSignal, type Crypto, Engine } from '../src/core/engine.ts';

export const coded = (code: string) => Object.assign(new Error(code), { code });
export async function openDb(): Promise<Db> {
  const s = new DatabaseSync(':memory:'); s.exec('PRAGMA foreign_keys = ON');
  let chain: Promise<unknown> = Promise.resolve();
  const db: Db = {
    run: async (q, ...a) => Number(s.prepare(q).run(...(a as Arg[])).changes),
    all: async <T>(q: string, ...a: Arg[]) => s.prepare(q).all(...a).map((r) => ({ ...r })) as T[],
    get: async <T>(q: string, ...a: Arg[]) => { const r = s.prepare(q).get(...a); return r ? ({ ...r } as T) : null; },
    tx: <T>(fn: () => Promise<T>) => { const p = chain.then(async () => { s.exec('BEGIN'); try { const r = await fn(); s.exec('COMMIT'); return r; } catch (e) { s.exec('ROLLBACK'); throw e; } }); chain = p.catch(() => {}); return p; },
  };
  await migrate(db, async (q) => { s.exec(q); });
  return db;
}
export class Server {
  online = true; queue = new Map<string, Envelope[]>(); device = new Map<string, string>(); sentBodies: string[] = [];
  media = new Map<string, { size: number; data: Map<number, string>; ready: boolean; to: string }>();
  /** The server's clock, when a test needs it to differ from the phones'. */
  clock: number | undefined;
  failParts = 0; loseSendReply = 0; allowed = true;
}
export class Phone {
  db!: Db; engine!: Engine; sessions = new Set<string>(); outbox = new Map<string, { type: 2; ciphertext: string; toDevice: string }>(); inbox = new Map<string, string>(); seen = new Set<string>();
  changedKey = new Set<string>(); encryptError: string | null = null; decryptFails = 0; disk = new Map<string, string>(); free = 1e12; now = 1_800_000_000_000; uploads: number[] = []; contacts: Contact[] = []; crash: string | null = null;
  id: string; s: Server;
  constructor(id: string, s: Server) { this.id = id; this.s = s; s.queue.set(id, []); s.device.set(id, randomUUID()); }
  onCall: (s: CallSignal) => void = () => {};
  private die(at: string) { if (this.crash === at) { this.crash = null; throw new Error('crash:' + at); } }
  async open(): Promise<this> { this.db ??= await openDb(); this.engine = new Engine({ onCall: (x) => this.onCall(x), db: this.db, api: this.api(), crypto: this.crypto(), files: { uri: (n) => n, remove: async (n) => { this.disk.delete(n); }, freeBytes: () => this.free, size: (n) => this.disk.get(n)?.length ?? -1 }, uuid: randomUUID, now: () => this.now, changed: () => {} }); return this; }
  private api(): Api {
    const s = this.s; const net = () => { if (!s.online) throw new OfflineError(); };
    return {
      contacts: async () => { net(); return this.contacts; },
      bundle: async (p) => { net(); return { accountId: p, deviceId: s.device.get(p)! } as never; },
      keyCount: async () => ({ ec: 100, kyber: 100 }), putKeys: async () => {},
      send: async (m: SendMessage) => {
        net(); if (!s.allowed) throw new HttpError(403, 'not_allowed'); if (m.toDevice !== s.device.get(m.to)) throw new HttpError(409, 'stale_device');
        s.sentBodies.push(m.ciphertext); const q = s.queue.get(m.to)!;
        if (!q.some((e) => e.clientMsgId === m.clientMsgId)) q.push({ id: randomUUID(), clientMsgId: m.clientMsgId, from: this.id, fromDevice: s.device.get(this.id)!, type: m.type, ciphertext: m.ciphertext, at: this.now });
        if (s.loseSendReply-- > 0) throw new OfflineError();
      },
      messages: async () => { net(); return { messages: s.queue.get(this.id)!.slice(0, 50), more: s.queue.get(this.id)!.length > 50, now: s.clock }; },
      ack: async (ids) => { this.die('before-ack'); net(); s.queue.set(this.id, s.queue.get(this.id)!.filter((e) => !ids.includes(e.id))); },
      createMedia: async (size, to) => { net(); const id = randomUUID(); s.media.set(id, { size, data: new Map(), ready: false, to }); return { id, partBytes: 0, parts: 0 }; },
      partUrl: async (id, n) => { net(); return `${id}/${n}`; },
      completeMedia: async (id) => { net(); const m = s.media.get(id); if (!m) throw new HttpError(404, 'not_found'); m.ready = true; },
      mediaUrl: async (id) => { net(); if (!s.media.get(id)?.ready) throw new HttpError(404, 'not_found'); return id; },
      ackMedia: async (id) => { net(); s.media.delete(id); },
    };
  }
  private crypto(): Crypto {
    const s = this.s;
    return {
      startSession: async (b) => { if (this.changedKey.has(b.accountId)) throw coded('ERR_IDENTITY_CHANGED'); this.sessions.add(b.accountId); },
      encrypt: async (p, id, text) => { if (this.encryptError) throw coded(this.encryptError); if (this.changedKey.has(p)) throw coded('ERR_IDENTITY_CHANGED'); if (!this.sessions.has(p)) throw coded('ERR_NO_SESSION');
        const o = this.outbox.get(p + id) ?? { type: 2 as const, ciphertext: Buffer.from('ENC' + randomUUID() + text).toString('base64'), toDevice: s.device.get(p)! }; this.outbox.set(p + id, o); return o; },
      sent: async (p, id) => { this.die('before-sent'); this.outbox.delete(p + id); },
      forgetDevice: async (p) => { this.sessions.delete(p); for (const k of this.outbox.keys()) if (k.startsWith(p)) this.outbox.delete(k); },
      decrypt: async (env, _p, _d, _t, c) => { if (this.inbox.has(env)) return { status: 'ok', text: this.inbox.get(env)! }; if (this.seen.has(c)) return { status: 'duplicate' }; if (this.decryptFails-- > 0) return { status: 'failed' };
        this.seen.add(c); const text = Buffer.from(c, 'base64').toString().slice(39); this.inbox.set(env, text); this.die('after-decrypt'); return { status: 'ok', text }; },
      received: async (env) => { this.die('before-received'); this.inbox.delete(env); },
      peer: async (p) => ({ known: true, verified: false, changed: this.changedKey.has(p) }), acceptIdentity: async (p) => { this.changedKey.delete(p); },
      generateKeys: async () => ({}) as never, keysAgeMs: async () => 0, verifyFile: async (f, sha) => Buffer.from(this.disk.get(f)!).toString('base64').slice(0, 44) === sha,
      uploadPart: async (f, off, len, url) => { if (!s.online || s.failParts-- > 0) throw coded('ERR_NETWORK'); const [id, n] = url.split('/') as [string, string]; this.uploads.push(Number(n)); s.media.get(id)!.data.set(Number(n), this.disk.get(f)!.slice(off, off + len)); return 'e' + n; },
      download: async (id, dst) => { if (!s.online) throw coded('ERR_NETWORK'); this.disk.set(dst, [...s.media.get(id)!.data.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('')); },
    };
  }
  async sync() { await this.engine.sync(); await this.engine.transfers(); }
  msgs(kind = 'msg') { return this.db.all<{ id: string; text: string; state: string; mine: number }>('SELECT id, text, state, mine FROM messages WHERE kind = ? ORDER BY at, rowid', kind); }
  att() { return this.db.get<{ state: string; file: string | null; acked: number }>('SELECT state, file, acked FROM attachments'); }
}
export async function pair(): Promise<{ s: Server; a: Phone; b: Phone }> {
  const s = new Server(); const a = await new Phone(randomUUID(), s).open(), b = await new Phone(randomUUID(), s).open();
  a.contacts = [{ id: b.id, username: 'bob', state: 'accepted' }]; b.contacts = [{ id: a.id, username: 'alice', state: 'accepted' }];
  await a.sync(); await b.sync(); return { s, a, b };
}
export const file = (body: string) => ({ kind: 'photo' as const, key: 'A'.repeat(43) + '=', sha256: Buffer.from(body).toString('base64').slice(0, 44), cipher_size: body.length, size: body.length, mime: 'image/jpeg', name: null, width: 10, height: 10, duration_ms: null, thumb: null, wave: null, file: 'x.enc' });

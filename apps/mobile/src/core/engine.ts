import { type Attachment, type CallContent, type Content, type Envelope, LIMITS, content as contentSchema, sealed } from '@sotto/protocol';
import type { SecureCore } from '../../modules/secure-core/src/index.ts';
import { type Api, HttpError, OfflineError } from './api.ts';
import type { Att, CallInfo, Chat, Db, Msg } from './db.ts';

export type Crypto = Pick<SecureCore, 'startSession' | 'encrypt' | 'sent' | 'forgetDevice' | 'decrypt' | 'received' | 'peer' | 'acceptIdentity' | 'generateKeys' | 'keysAgeMs' | 'verifyFile' | 'uploadPart' | 'download'>;
/** Files are named relative to the media folder, because absolute app paths can change between installs. */
export interface Files { uri(name: string): string; remove(name: string): Promise<void>; freeBytes(): number; size(name: string): number }
export type Deps = { db: Db; api: Api; crypto: Crypto; files: Files; uuid: () => string; now: () => number; changed: (peer?: string) => void; /** Something arrived that the person should be told about. */ onNews?: (what: 'message' | 'request') => void; onCall?: (s: CallSignal) => void };
/** fresh: the offer is recent enough to ring for. */
export type CallSignal = { peer: string; c: CallContent; fresh: boolean };

const code = (e: unknown) => (e as { code?: string } | null)?.code;
const DAY = 86_400_000;
const RING_AGE = 40_000;
/** Not worth waking the other phone for. */
const QUIET: Content['t'][] = ['receipt', 'reaction', 'timer'];
const HEADROOM = 50 * 1024 * 1024;

export class Engine {
  private d: Deps;
  private running: Promise<void> | null = null;
  private again = false;
  private transferring: Promise<void> | null = null;
  constructor(d: Deps) { this.d = d; }

  // ---- What the screens call ----
  async sendText(peer: string, text: string, replyTo?: string): Promise<string> {
    const { db, uuid, now } = this.d; const id = uuid();
    await db.tx(async () => {
      const ttl = await this.ttl(peer);
      await this.addMine(peer, id, text, ttl, replyTo);
      await this.enqueue(peer, id, { t: 'msg', text, ...(replyTo ? { replyTo } : {}), ...(ttl ? { ttl } : {}) }, now());
    });
    this.d.changed(peer);
    return id;
  }
  /** The file is already encrypted on disk. The message goes out once the upload finishes. */
  async sendFile(peer: string, a: Omit<Att, 'msg_id' | 'peer' | 'media_id' | 'state' | 'parts' | 'acked'>, text = '', replyTo?: string): Promise<string> {
    const { db, uuid } = this.d; const id = uuid();
    await db.tx(async () => {
      await this.addMine(peer, id, text, await this.ttl(peer), replyTo);
      await db.run(`INSERT INTO attachments (msg_id, peer, kind, key, sha256, cipher_size, size, mime, name, width, height, duration_ms, thumb, wave, file, state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'queued')`,
        id, peer, a.kind, a.key, a.sha256, a.cipher_size, a.size, a.mime, a.name, a.width, a.height, a.duration_ms, a.thumb, a.wave, a.file);
    });
    this.d.changed(peer);
    return id;
  }
  async react(peer: string, target: string, emoji: string): Promise<void> {
    const { db, uuid, now } = this.d;
    await db.tx(async () => { await this.setReaction(target, 1, emoji); await this.enqueue(peer, uuid(), { t: 'reaction', target, emoji }, now()); });
    this.d.changed(peer);
  }
  async setNick(peer: string, name: string): Promise<void> { await this.d.db.run('UPDATE chats SET nick = ? WHERE peer = ?', name.trim().slice(0, 40) || null, peer); this.d.changed(peer); }
  async setTimer(peer: string, ttl: number): Promise<void> {
    const { db, uuid, now } = this.d;
    await db.tx(async () => { await db.run('UPDATE chats SET ttl = ? WHERE peer = ?', ttl, peer); await this.info(peer, 'timer', String(ttl), 1); await this.enqueue(peer, uuid(), { t: 'timer', ttl }, now()); });
    this.d.changed(peer);
  }
  async deleteForMe(id: string): Promise<void> {
    const m = await this.d.db.get<Msg>('SELECT * FROM messages WHERE id = ?', id);
    if (!m) return;
    await this.d.db.tx(async () => { await this.dropFile(id); await this.d.db.run('DELETE FROM jobs WHERE id = ?', id); await this.d.db.run('DELETE FROM messages WHERE id = ?', id); });
    await this.emptyTrash(); this.d.changed(m.peer);
  }
  async deleteForEveryone(id: string): Promise<void> {
    const { db, uuid, now } = this.d;
    const m = await db.get<Msg>('SELECT * FROM messages WHERE id = ? AND mine = 1', id);
    if (!m) return;
    await db.tx(async () => { await this.tombstone(id); await this.enqueue(m.peer, uuid(), { t: 'delete', target: id }, now()); });
    await this.emptyTrash(); this.d.changed(m.peer);
  }
  async markRead(peer: string): Promise<void> {
    const { db, uuid, now } = this.d;
    const rows = await db.all<{ id: string }>("SELECT id FROM messages WHERE peer = ? AND mine = 0 AND read = 0", peer);
    if (!rows.length) return;
    await db.tx(async () => {
      await db.run('UPDATE messages SET read = 1, expires_at = CASE WHEN ttl > 0 THEN ? + ttl * 1000 ELSE expires_at END WHERE peer = ? AND mine = 0 AND read = 0', now(), peer);
      for (let i = 0; i < rows.length; i += 200) await this.enqueue(peer, uuid(), { t: 'receipt', kind: 'read', ids: rows.slice(i, i + 200).map((r) => r.id) }, now());
    });
    this.d.changed(peer);
  }
  async retry(id: string): Promise<void> {
    await this.d.db.run("UPDATE messages SET state = 'queued' WHERE id = ? AND state = 'failed'", id);
    await this.d.db.run("UPDATE jobs SET state = 'queued' WHERE id = ? AND state = 'failed'", id);
    await this.d.db.run("UPDATE attachments SET state = CASE WHEN file IS NULL THEN 'remote' ELSE 'queued' END WHERE msg_id = ? AND state = 'failed'", id);
    this.d.changed();
  }
  /** The user has seen the key-change warning and wants to continue. */
  async acceptKey(peer: string, shownDigits: string): Promise<void> {
    await this.d.crypto.acceptIdentity(peer, shownDigits);
    await this.d.db.run('UPDATE chats SET paused = 0 WHERE peer = ?', peer);
    this.d.changed(peer);
  }
  async clearChat(peer: string): Promise<void> {
    await this.d.db.tx(async () => {
      await this.d.db.run('INSERT OR IGNORE INTO file_trash SELECT file FROM attachments WHERE peer = ? AND file IS NOT NULL', peer);
      await this.d.db.run('DELETE FROM attachments WHERE peer = ?', peer);
      await this.d.db.run('DELETE FROM messages WHERE peer = ?', peer); await this.d.db.run('DELETE FROM jobs WHERE peer = ?', peer);
    });
    await this.emptyTrash(); this.d.changed(peer);
  }
  /** Removes files from this phone but keeps the messages. Files still being sent are left alone. */
  async clearMedia(peer: string): Promise<void> {
    await this.d.db.tx(async () => {
      await this.d.db.run("INSERT OR IGNORE INTO file_trash SELECT file FROM attachments WHERE peer = ? AND file IS NOT NULL AND state = 'done'", peer);
      await this.d.db.run("UPDATE attachments SET state = 'cleared', file = NULL WHERE peer = ? AND state = 'done'", peer);
    });
    await this.emptyTrash(); this.d.changed(peer);
  }
  usage() { return this.d.db.all<{ peer: string; username: string; bytes: number; files: number }>(`SELECT c.peer, c.username, coalesce(sum(a.cipher_size), 0) bytes, count(a.msg_id) files FROM chats c JOIN attachments a ON a.peer = c.peer AND a.file IS NOT NULL GROUP BY c.peer ORDER BY bytes DESC`); }

  // ---- Calls. The call's id is also the id of its line in the chat and of the message that offers it. ----
  async placeCall(peer: string, id: string, video: boolean, sdp: string): Promise<void> {
    const { db, now } = this.d;
    await db.tx(async () => { await this.addCall(peer, id, 1, { video, end: 'unanswered', sec: 0 }, now()); await this.enqueue(peer, id, { t: 'call-offer', call: id, video, sdp }, now()); });
    this.d.changed(peer);
  }
  async answerCall(peer: string, id: string, sdp: string): Promise<void> { await this.enqueue(peer, this.d.uuid(), { t: 'call-answer', call: id, sdp }, this.d.now()); }
  async updateCall(peer: string, id: string, kind: 'offer' | 'answer', n: number, sdp: string): Promise<void> { await this.enqueue(peer, this.d.uuid(), { t: 'call-update', call: id, kind, n, sdp }, this.d.now()); }
  /** During a call. The chat is not redrawn: it shows the call as running anyway. */
  async noteCall(peer: string, id: string, log: CallInfo): Promise<void> { await this.d.db.run("UPDATE messages SET text = ?, read = 1 WHERE id = ? AND peer = ? AND kind = 'call'", JSON.stringify(log), id, peer); }
  /** why is null when they ended it. Connection details are removed: they contain network addresses. */
  async endCall(peer: string, id: string, why: Extract<CallContent, { t: 'call-end' }>['why'] | null, log: CallInfo): Promise<void> {
    const { db, uuid, now } = this.d;
    await db.tx(async () => {
      await db.run("UPDATE messages SET text = ?, read = CASE WHEN ? = 'missed' THEN read ELSE 1 END WHERE id = ? AND peer = ? AND kind = 'call'", JSON.stringify(log), log.end, id, peer);
      await this.dropCallJobs(id);
      // Also when the offer seems unsent: the server may have it although its reply was lost, and then their phone is ringing.
      if (why) await this.enqueue(peer, uuid(), { t: 'call-end', call: id, why }, now());
    });
    this.d.changed(peer);
  }
  async forgetCall(id: string): Promise<void> {
    await this.d.db.tx(async () => { await this.dropCallJobs(id); await this.d.db.run("DELETE FROM messages WHERE id = ? AND kind = 'call'", id); }); this.d.changed();
  }
  async callSent(id: string): Promise<boolean> { return (await this.d.db.get<{ state: string }>('SELECT state FROM jobs WHERE id = ?', id))?.state === 'done'; }

  // ---- Sync. One run at a time; a request during a run causes another run. ----
  sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try { do { this.again = false; await this.sendFirst(); const news = this.d.api.messages(); news.catch(() => {}); await this.contacts(); await this.receive(news); await this.send(); } while (this.again); } finally { this.running = null; }
      this.transfers().catch(() => {});
    })();
    return this.running;
  }
  /** How many messages and files can still go out. What waits for a decision or an acceptance does not count. */
  async unsent(): Promise<number> {
    return (await this.d.db.get<{ n: number }>(`SELECT (SELECT count(*) FROM jobs j JOIN chats c ON c.peer = j.peer WHERE j.state = 'queued' AND c.paused = 0 AND c.state = 'accepted')
      + (SELECT count(*) FROM attachments WHERE state IN ('queued','uploading')) AS n`))?.n ?? 0;
  }
  /** Resolves when no sync is running, whether it worked or not. */
  async idle(): Promise<void> { await this.running?.catch(() => {}); }
  /** What was just written goes out before anything is fetched. A server that refuses it must not keep us from receiving. */
  private async sendFirst(): Promise<void> { try { await this.send(); } catch (e) { if (!(e instanceof HttpError || (e instanceof OfflineError && e.answered))) throw e; } }
  private async contacts(): Promise<void> {
    const { db, api } = this.d; const list = await api.contacts();
    await db.tx(async () => {
      for (const c of list) {
        // A new name must not pass unnoticed, or someone could take the name of another person you know.
        if (c.state === 'incoming' && (await db.get<Chat>('SELECT * FROM chats WHERE peer = ?', c.id))?.state !== 'incoming') this.d.onNews?.('request');
        const old = await db.get<Chat>("SELECT * FROM chats WHERE peer = ? AND state = 'accepted'", c.id);
        if (old && old.username !== c.username) await this.info(c.id, 'renamed', JSON.stringify([old.username, c.username]), 0);
        await db.run('INSERT INTO chats (peer, username, state, since) VALUES (?,?,?,?) ON CONFLICT (peer) DO UPDATE SET username = excluded.username, since = CASE WHEN state <> excluded.state THEN excluded.since ELSE since END, state = excluded.state', c.id, c.username, c.state, this.d.now());
      }
      const ids = JSON.stringify(list.map((c) => c.id));
      await db.run("UPDATE chats SET state = 'removed' WHERE peer NOT IN (SELECT value FROM json_each(?))", ids);
      await db.run("DELETE FROM chats WHERE state = 'removed' AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.peer = chats.peer)");
    });
    this.d.changed();
  }
  /** [first] was asked for together with the contacts, to save a round trip. */
  private async receive(first?: ReturnType<Api['messages']>): Promise<void> {
    const { api, crypto } = this.d;
    for (;;) {
      const { messages, more, now: clock } = await (first ?? api.messages()); first = undefined;
      if (!messages.length) return;
      const done: string[] = [], calls: CallSignal[] = [];
      // Someone may have accepted us and written after our last contact refresh. Look again before treating them as a stranger.
      for (const e of messages) if ((await this.d.db.get<Chat>('SELECT * FROM chats WHERE peer = ?', e.from))?.state !== 'accepted') { await this.contacts(); break; }
      for (const e of messages) { const s = await this.incoming(e, clock ?? this.d.now()); if (s) calls.push(s); done.push(e.id); }
      // A call that was already given up must not ring.
      for (const s of calls) if (s.c.t !== 'call-offer' || !calls.some((x) => x.c.t === 'call-end' && x.c.call === s.c.call && x.peer === s.peer)) this.d.onCall?.(s);
      await api.ack(done);
      // Only now may the crash-safe copy go. If we stop before this, the envelope is simply processed again.
      for (const id of done) await crypto.received(id);
      if (!more) return;
    }
  }
  private async incoming(e: Envelope, clock: number): Promise<CallSignal | void> {
    const { db, crypto, now } = this.d;
    const chat = await db.get<Chat>('SELECT * FROM chats WHERE peer = ?', e.from);
    if (chat?.state !== 'accepted') return;
    const r = await crypto.decrypt(e.id, e.from, e.fromDevice, e.type, e.ciphertext);
    if (r.status === 'duplicate') return;
    if (r.status === 'failed') return this.unreadable(chat, e);
    if (!chat.paused && (await crypto.peer(e.from)).changed) await db.tx(() => this.pause(e.from));
    let parsed;
    try { parsed = sealed.safeParse(JSON.parse(r.text)); } catch { return; }
    // A contact's app may be hostile: anything malformed is dropped. The id inside the encryption is the one that counts;
    // the server's copy of it is only a hint for resend requests, so a mismatch must not lose the message.
    if (!parsed.success) return;
    const { id, c } = parsed.data; const at = Math.min(parsed.data.at, now());
    const news = await db.tx(() => this.apply(e.from, id, at, c));
    await this.emptyTrash();
    this.d.changed(e.from);
    // Age by the server's clock alone. An old offer can't be sent again: it is deleted when the call ends.
    // After a key change nothing rings until the person has seen the warning.
    if (news && !(await db.get<Chat>('SELECT * FROM chats WHERE peer = ?', e.from))?.paused) return { peer: e.from, c: news, fresh: clock - e.at < RING_AGE };
  }
  private async apply(peer: string, id: string, at: number, c: Content): Promise<CallContent | void> {
    const { db, uuid, now } = this.d;
    // A resend replaces our "could not decrypt" placeholder; any other repeated id is ignored.
    await db.run("DELETE FROM messages WHERE id = ? AND peer = ? AND kind = 'unreadable'", id, peer);
    switch (c.t) {
      case 'msg': {
        const n = await db.run(`INSERT OR IGNORE INTO messages (id, peer, mine, kind, text, at, state, reply_to, ttl) VALUES (?,?,0,'msg',?,?,'received',?,?)`, id, peer, c.text, at, c.replyTo ?? null, c.ttl ?? 0);
        if (n && c.attachment) await this.addRemote(peer, id, c.attachment);
        await this.enqueue(peer, uuid(), { t: 'receipt', kind: 'delivered', ids: [id] }, now());
        if (n) this.d.onNews?.('message');
        return;
      }
      case 'receipt':
        for (const x of c.ids) await db.run(`UPDATE messages SET state = ? WHERE id = ? AND peer = ? AND mine = 1 AND state IN (${c.kind === 'read' ? "'queued','sent','delivered','expired'" : "'queued','sent','expired'"})`, c.kind, x, peer);
        return;
      case 'reaction':
        if (await db.get("SELECT 1 x FROM messages WHERE id = ? AND peer = ? AND kind = 'msg'", c.target, peer)) await this.setReaction(c.target, 0, c.emoji);
        return;
      case 'delete':
        // People can only delete what they sent.
        if (await db.get('SELECT 1 x FROM messages WHERE id = ? AND peer = ? AND mine = 0', c.target, peer)) await this.tombstone(c.target);
        else await db.run("INSERT OR IGNORE INTO messages (id, peer, mine, kind, at, state, read) VALUES (?,?,0,'deleted',?,'received',1)", c.target, peer, at);
        return;
      case 'timer':
        await db.run('UPDATE chats SET ttl = ? WHERE peer = ?', c.ttl, peer); await this.info(peer, 'timer', String(c.ttl), 0);
        return;
      case 'call-offer':
        return c.call === id && (await this.addCall(peer, id, 0, { video: c.video, end: 'missed', sec: 0 }, at)) ? c : undefined;
      case 'call-answer': case 'call-update': return c;
      case 'call-end': return c;
      case 'resend':
        for (const x of c.ids) await db.run("UPDATE jobs SET state = 'queued', resent = resent + 1 WHERE id = ? AND peer = ? AND state = 'done' AND resent < 3", x, peer);
        return;
    }
  }
  /** Shows a placeholder, then asks for the message again over a fresh session. Limited so two broken apps cannot loop. */
  private async unreadable(chat: Chat, e: Envelope): Promise<void> {
    const { db, crypto, uuid, now } = this.d;
    const n = await db.run("INSERT OR IGNORE INTO messages (id, peer, mine, kind, at, state) VALUES (?,?,0,'unreadable',?,'received')", e.clientMsgId, chat.peer, Math.min(e.at, now()));
    if (!n) return;
    if (now() - chat.reset_at > 10 * 60_000) { await crypto.forgetDevice(chat.peer); await db.run('UPDATE chats SET reset_at = ? WHERE peer = ?', now(), chat.peer); }
    await this.enqueue(chat.peer, uuid(), { t: 'resend', ids: [e.clientMsgId] }, now());
    this.d.changed(chat.peer);
  }

  private async send(): Promise<void> {
    const { db, api, crypto } = this.d;
    const skip = new Set<string>();
    for (;;) {
      const jobs = await db.all<{ seq: number; id: string; peer: string; content: string; at: number }>("SELECT j.* FROM jobs j JOIN chats c ON c.peer = j.peer WHERE j.state = 'queued' AND c.paused = 0 AND c.state = 'accepted' ORDER BY j.seq LIMIT 50");
      const job = jobs.find((j) => !skip.has(j.peer));
      if (!job) return;
      try {
        await this.sendOne(job);
        await db.tx(async () => {
          await db.run("UPDATE jobs SET state = 'done' WHERE seq = ?", job.seq);
          await db.run("UPDATE messages SET state = 'sent' WHERE id = ? AND mine = 1 AND state = 'queued'", job.id);
        });
        await crypto.sent(job.peer, job.id);
      } catch (e) {
        if (e instanceof OfflineError || (e instanceof HttpError && (e.status === 429 || e.status === 401))) throw e;
        if (code(e) === 'ERR_IDENTITY_CHANGED') { await db.tx(() => this.pause(job.peer)); skip.add(job.peer); this.d.changed(job.peer); continue; }
        // Encryption or permission failure: the message stays here, marked as not sent. It never leaves unencrypted.
        await db.tx(async () => { await db.run("UPDATE jobs SET state = 'failed' WHERE seq = ?", job.seq); await db.run("UPDATE messages SET state = 'failed' WHERE id = ? AND mine = 1", job.id); });
      }
      this.d.changed(job.peer);
    }
  }
  private async sendOne(job: { id: string; peer: string; content: string; at: number }): Promise<void> {
    const { api, crypto } = this.d;
    const c = contentSchema.parse(JSON.parse(job.content));
    const text = JSON.stringify({ v: 1, id: job.id, at: job.at, c });
    for (let attempt = 0; ; attempt++) {
      let out;
      try { out = await crypto.encrypt(job.peer, job.id, text); } catch (e) {
        if (code(e) !== 'ERR_NO_SESSION' || attempt > 2) throw e;
        await crypto.startSession(await api.bundle(job.peer));
        continue;
      }
      try { await api.send({ clientMsgId: job.id, to: job.peer, toDevice: out.toDevice, type: out.type, ciphertext: out.ciphertext, ...(QUIET.includes(c.t) ? { urgent: false } : {}) }); return; } catch (e) {
        if (!(e instanceof HttpError && e.code === 'stale_device') || attempt > 2) throw e;
        await crypto.forgetDevice(job.peer); // they have a new phone; the next round fetches its keys and warns if the identity changed
      }
    }
  }

  // ---- Files ----
  transfers(): Promise<void> {
    this.transferring ??= (async () => {
      // One file that keeps failing must not hold up the others.
      let failed: unknown;
      const each = async (list: Att[], f: (a: Att) => Promise<void>) => { for (const a of list) try { await f(a); } catch (e) { if (code(e) !== 'ERR_NETWORK') throw e; failed ??= e; } };
      try {
        await each(await this.d.db.all<Att>("SELECT * FROM attachments WHERE state IN ('queued','uploading') ORDER BY rowid"), (a) => this.upload(a));
        await each(await this.d.db.all<Att>("SELECT * FROM attachments WHERE state = 'remote' ORDER BY rowid"), (a) => this.download(a));
        for (const a of await this.d.db.all<Att>("SELECT * FROM attachments WHERE state = 'done' AND acked = 0 AND media_id IS NOT NULL")) await this.ackFile(a);
        if (failed) throw failed;
      } finally { this.transferring = null; }
    })();
    return this.transferring;
  }
  private async upload(a: Att): Promise<void> {
    const { db, api, crypto, files, now } = this.d;
    try {
      let id = a.media_id; let parts = JSON.parse(a.parts) as { n: number; etag: string }[];
      if (!id) { id = (await api.createMedia(a.cipher_size, a.peer)).id; parts = []; await db.run("UPDATE attachments SET media_id = ?, state = 'uploading', parts = '[]' WHERE msg_id = ?", id, a.msg_id); }
      const total = Math.ceil(a.cipher_size / LIMITS.partBytes);
      // Finished parts are remembered, so an interrupted upload continues where it stopped.
      for (let n = 1; n <= total; n++) {
        if (parts.some((p) => p.n === n)) continue;
        const off = (n - 1) * LIMITS.partBytes;
        parts.push({ n, etag: await crypto.uploadPart(files.uri(a.file!), off, Math.min(LIMITS.partBytes, a.cipher_size - off), await api.partUrl(id, n)) });
        await db.run('UPDATE attachments SET parts = ? WHERE msg_id = ?', JSON.stringify(parts), a.msg_id);
        this.d.changed(a.peer);
      }
      await api.completeMedia(id, parts);
      const m = await db.get<Msg>("SELECT * FROM messages WHERE id = ? AND kind = 'msg'", a.msg_id);
      const at: Attachment = { mediaId: id, kind: a.kind, key: a.key, sha256: a.sha256, cipherSize: a.cipher_size, size: a.size, mime: a.mime, ...(a.name ? { name: a.name } : {}), ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}), ...(a.duration_ms ? { durationMs: a.duration_ms } : {}), ...(a.thumb ? { thumb: a.thumb } : {}), ...(a.wave ? { wave: a.wave } : {}) };
      await db.tx(async () => {
        await db.run("UPDATE attachments SET state = 'done', acked = 1 WHERE msg_id = ?", a.msg_id);
        if (m) await this.enqueue(a.peer, a.msg_id, { t: 'msg', text: m.text, attachment: at, ...(m.reply_to ? { replyTo: m.reply_to } : {}), ...(m.ttl ? { ttl: m.ttl } : {}) }, m.at);
      });
      this.d.changed(a.peer);
      this.sync().catch(() => {});
    } catch (e) {
      if (e instanceof HttpError && (e.status === 404 || e.status === 409) && a.media_id) { await db.run("UPDATE attachments SET media_id = NULL, parts = '[]', state = 'queued' WHERE msg_id = ?", a.msg_id); return; } // the upload expired on the server: start again
      if (e instanceof OfflineError || code(e) === 'ERR_NETWORK' || (e instanceof HttpError && [401, 429].includes(e.status))) throw e;
      await db.tx(async () => { await db.run("UPDATE attachments SET state = 'failed' WHERE msg_id = ?", a.msg_id); await db.run("UPDATE messages SET state = 'failed' WHERE id = ?", a.msg_id); });
      this.d.changed(a.peer);
    }
  }
  private async download(a: Att): Promise<void> {
    const { db, api, crypto, files } = this.d;
    const set = async (s: Att['state'], file: string | null = null) => { await db.run('UPDATE attachments SET state = ?, file = ? WHERE msg_id = ?', s, file, a.msg_id); this.d.changed(a.peer); };
    const name = `${a.msg_id}.enc`;
    if (files.freeBytes() < a.cipher_size + HEADROOM) return set('failed');
    try {
      await crypto.download(await api.mediaUrl(a.media_id!), files.uri(name), a.cipher_size);
      if (!(await crypto.verifyFile(files.uri(name), a.sha256))) { await files.remove(name); await set('tampered'); return; }
      await set('done', name);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return set('gone');
      if (code(e) === 'ERR_TAMPERED') return set('tampered');
      if (e instanceof OfflineError || code(e) === 'ERR_NETWORK' || (e instanceof HttpError && [401, 429].includes(e.status))) throw e;
      return set('failed');
    }
  }
  /** Runs only after the file is verified, saved and recorded: this is what lets the server delete its copy. */
  private async ackFile(a: Att): Promise<void> {
    if (this.d.files.size(a.file!) !== a.cipher_size) { await this.d.db.run("UPDATE attachments SET state = 'remote', file = NULL WHERE msg_id = ?", a.msg_id); return; }
    await this.d.api.ackMedia(a.media_id!);
    await this.d.db.run('UPDATE attachments SET acked = 1 WHERE msg_id = ?', a.msg_id);
  }

  // ---- Upkeep ----
  async sweep(): Promise<number | null> {
    const { db, now } = this.d;
    const due = await db.all<{ id: string; peer: string }>('SELECT id, peer FROM messages WHERE expires_at <= ?', now());
    if (due.length) await db.tx(async () => { for (const m of due) { await this.dropFile(m.id); await db.run('DELETE FROM jobs WHERE id = ?', m.id); await db.run('DELETE FROM messages WHERE id = ?', m.id); } });
    // The server drops undelivered messages after 30 days.
    await db.run("UPDATE messages SET state = 'expired' WHERE mine = 1 AND state = 'sent' AND at < ?", now() - LIMITS.retentionDays * DAY);
    await db.run("DELETE FROM jobs WHERE state = 'done' AND at < ?", now() - LIMITS.retentionDays * DAY);
    await this.emptyTrash();
    if (due.length) this.d.changed();
    return (await db.get<{ t: number | null }>('SELECT min(expires_at) t FROM messages'))?.t ?? null;
  }
  async replenishKeys(): Promise<void> {
    const n = await this.d.api.keyCount();
    if (Math.min(n.ec, n.kyber) >= LIMITS.prekeyLow && (await this.d.crypto.keysAgeMs()) < 7 * DAY) return;
    await this.d.api.putKeys(await this.d.crypto.generateKeys(LIMITS.prekeyBatch));
  }

  // ---- Helpers. Callers hold the transaction. ----
  private async ttl(peer: string) { return (await this.d.db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer))?.ttl ?? 0; }
  private async addMine(peer: string, id: string, text: string, ttl: number, replyTo?: string) {
    const t = this.d.now();
    await this.d.db.run("INSERT INTO messages (id, peer, mine, kind, text, at, state, reply_to, ttl, expires_at, read) VALUES (?,?,1,'msg',?,?,'queued',?,?,?,1)", id, peer, text, t, replyTo ?? null, ttl, ttl ? t + ttl * 1000 : null);
  }
  private enqueue(peer: string, id: string, c: Content, at: number) { return this.d.db.run('INSERT OR REPLACE INTO jobs (id, peer, content, at) VALUES (?,?,?,?)', id, peer, JSON.stringify(contentSchema.parse(c)), at); }
  private addRemote(peer: string, id: string, a: Attachment) {
    return this.d.db.run("INSERT OR IGNORE INTO attachments (msg_id, peer, kind, media_id, key, sha256, cipher_size, size, mime, name, width, height, duration_ms, thumb, wave, state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'remote')",
      id, peer, a.kind, a.mediaId, a.key, a.sha256, a.cipherSize, a.size, a.mime, a.name ?? null, a.width ?? null, a.height ?? null, a.durationMs ?? null, a.thumb ?? null, a.wave ?? null);
  }
  private async setReaction(target: string, mine: 0 | 1, emoji: string) {
    if (emoji) await this.d.db.run('INSERT OR REPLACE INTO reactions (target, mine, emoji) VALUES (?,?,?)', target, mine, emoji);
    else await this.d.db.run('DELETE FROM reactions WHERE target = ? AND mine = ?', target, mine);
  }
  private async addCall(peer: string, id: string, mine: 0 | 1, c: CallInfo, at: number) {
    const ttl = await this.ttl(peer);
    return this.d.db.run("INSERT OR IGNORE INTO messages (id, peer, mine, kind, text, at, state, ttl, expires_at, read) VALUES (?,?,?,'call',?,?,'received',?,?,?)", id, peer, mine, JSON.stringify(c), at, ttl, mine && ttl ? at + ttl * 1000 : null, mine);
  }
  private dropCallJobs(id: string) { return this.d.db.run("DELETE FROM jobs WHERE content LIKE '{\"t\":\"call-%' AND content LIKE ?", `%"call":"${id}"%`); }
  private info(peer: string, kind: Msg['kind'], text: string, mine: 0 | 1) { return this.d.db.run("INSERT INTO messages (id, peer, mine, kind, text, at, state, read) VALUES (?,?,?,?,?,?,'received',1)", this.d.uuid(), peer, mine, kind, text, this.d.now()); }
  private async pause(peer: string) { if (await this.d.db.run('UPDATE chats SET paused = 1 WHERE peer = ? AND paused = 0', peer)) await this.info(peer, 'key_changed', '', 0); }
  private async tombstone(id: string) {
    await this.dropFile(id); await this.d.db.run('DELETE FROM reactions WHERE target = ?', id); await this.d.db.run('DELETE FROM jobs WHERE id = ?', id);
    await this.d.db.run("UPDATE messages SET kind = 'deleted', text = '', reply_to = NULL, read = 1 WHERE id = ?", id);
  }
  /** File names go to a list first and are deleted after the commit, so a crash cannot strand a file. */
  private async dropFile(id: string) {
    await this.d.db.run('INSERT OR IGNORE INTO file_trash SELECT file FROM attachments WHERE msg_id = ? AND file IS NOT NULL', id);
    await this.d.db.run('DELETE FROM attachments WHERE msg_id = ?', id);
  }
  private async emptyTrash() {
    for (const { file } of await this.d.db.all<{ file: string }>('SELECT file FROM file_trash')) { await this.d.files.remove(file); await this.d.db.run('DELETE FROM file_trash WHERE file = ?', file); }
  }
}

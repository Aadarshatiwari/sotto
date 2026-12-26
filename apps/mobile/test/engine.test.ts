import { OfflineError } from '../src/core/api.ts';
import { randomUUID } from 'node:crypto';
import { LIMITS } from '@sotto/protocol';
import { expect, test } from 'vitest';
import { migrate } from '../src/core/db.ts';
import { file, pair, type Phone, type Server } from './world.ts';

const inject = (s: Server, from: Phone, to: Phone, body: object | string, clientMsgId = randomUUID() as string) =>
  s.queue.get(to.id)!.push({ id: randomUUID(), clientMsgId, from: from.id, fromDevice: s.device.get(from.id)!, type: 2, at: 1, ciphertext: Buffer.from('ENC' + randomUUID() + (typeof body === 'string' ? body : JSON.stringify(body))).toString('base64') });

test('sent, delivered and read states', async () => {
  const { a, b } = await pair();
  await a.engine.sendText(b.id, 'hi'); expect((await a.msgs())[0]!.state).toBe('queued');
  await a.sync(); expect((await a.msgs())[0]!.state).toBe('sent');
  await b.sync(); await a.sync(); expect((await a.msgs())[0]!.state).toBe('delivered');
  await b.engine.markRead(a.id); await b.sync(); await a.sync(); expect((await a.msgs())[0]!.state).toBe('read');
});
test('offline messages queue, then go out in order', async () => {
  const { s, a, b } = await pair(); s.online = false;
  for (const t of ['1', '2', '3']) await a.engine.sendText(b.id, t);
  await expect(a.sync()).rejects.toThrow(); expect((await a.msgs()).every((m) => m.state === 'queued')).toBe(true);
  s.online = true; await a.sync(); await b.sync(); expect((await b.msgs()).map((m) => m.text)).toEqual(['1', '2', '3']);
});
test('if encryption fails nothing is sent, and the message can be retried', async () => {
  const { s, a, b } = await pair(); a.encryptError = 'ERR_CRYPTO'; const before = s.sentBodies.length;
  const id = await a.engine.sendText(b.id, 'secret'); await a.sync();
  expect(s.sentBodies.length).toBe(before); expect((await a.msgs())[0]!.state).toBe('failed');
  a.encryptError = null; await a.engine.retry(id); await a.sync(); await b.sync(); expect((await b.msgs())[0]!.text).toBe('secret');
});
test.each(['after-decrypt', 'before-ack', 'before-received'])('receiving survives a crash %s: no loss, no duplicate', async (at) => {
  const { a, b } = await pair(); await a.engine.sendText(b.id, 'once'); await a.sync();
  b.crash = at; await expect(b.sync()).rejects.toThrow(/crash/);
  await b.open(); await b.sync(); await b.sync(); expect((await b.msgs()).map((m) => m.text)).toEqual(['once']);
});
test('sending survives a crash and a lost reply without duplicates', async () => {
  const { s, a, b } = await pair(); await a.engine.sendText(b.id, 'x'); s.loseSendReply = 1;
  await expect(a.sync()).rejects.toThrow(); expect((await a.msgs())[0]!.state).toBe('queued');
  await a.sync(); expect(new Set(s.sentBodies).size).toBe(1); // the retry is byte-identical
  a.crash = 'before-sent'; await a.engine.sendText(b.id, 'y'); await a.sync().catch(() => {}); await a.open(); await a.sync(); await b.sync();
  expect((await b.msgs()).map((m) => m.text)).toEqual(['x', 'y']);
});
test('a changed key pauses sending until accepted', async () => {
  const { s, a, b } = await pair(); await a.engine.sendText(b.id, '1'); await a.sync();
  s.device.set(b.id, randomUUID()); a.changedKey.add(b.id); await a.engine.sendText(b.id, '2'); await a.sync(); await a.sync();
  expect((await a.msgs()).map((m) => m.state)).toEqual(['sent', 'queued']); expect(await a.msgs('key_changed')).toHaveLength(1);
  await a.engine.acceptKey(b.id, ''); await a.sync(); expect((await a.msgs())[1]!.state).toBe('sent');
});
test('an unreadable message is requested again and replaced', async () => {
  const { a, b } = await pair(); await a.engine.sendText(b.id, 'garbled'); await a.sync();
  b.decryptFails = 1; await b.sync(); expect(await b.msgs('unreadable')).toHaveLength(1);
  await a.sync(); await b.sync(); expect(await b.msgs('unreadable')).toHaveLength(0); expect((await b.msgs())[0]!.text).toBe('garbled');
});
test('endless decryption failures do not loop', async () => {
  const { s, a, b } = await pair(); b.decryptFails = 1e9; await a.engine.sendText(b.id, 'z');
  for (let i = 0; i < 12; i++) { await a.sync(); await b.sync(); }
  expect(s.sentBodies.length).toBeLessThan(10);
});
test('hostile content is dropped without stopping the queue', async () => {
  const { s, a, b } = await pair(); const mine = await b.engine.sendText(a.id, 'mine'); await b.sync(); await a.sync(); const id = randomUUID();
  inject(s, a, b, 'not json'); inject(s, a, b, { v: 2, id, at: 1, c: { t: 'msg', text: 'unknown version' } }, id);
  inject(s, a, b, { v: 1, id, at: 1, c: { t: 'msg', text: 'x'.repeat(9000) } }, id); inject(s, a, b, { v: 1, id, at: 1, c: { t: 'delete', target: mine } }, id);
  inject(s, a, b, { v: 1, id: mine, at: 1, c: { t: 'msg', text: 'overwrite' } }, mine); inject(s, a, b, { v: 1, id, at: 9e15, c: { t: 'msg', text: 'from the future' } }, id);
  await b.sync();
  expect((await b.msgs()).map((m) => m.text).sort()).toEqual(['from the future', 'mine']);
  expect((await b.db.get<{ at: number }>('SELECT max(at) at FROM messages'))!.at).toBeLessThanOrEqual(b.now); expect(s.queue.get(b.id)).toHaveLength(0);
});
test('a wrong id from the server does not lose a message', async () => {
  const { s, a, b } = await pair(); const id = randomUUID(); inject(s, a, b, { v: 1, id, at: 1, c: { t: 'msg', text: 'kept' } }, randomUUID()); await b.sync();
  expect(await b.msgs()).toMatchObject([{ id, text: 'kept' }]);
});
test('messages from someone who is not a contact are ignored', async () => {
  const { s, a, b } = await pair(); await a.engine.sendText(b.id, 'hi'); await a.sync(); b.contacts = []; await b.sync();
  expect(await b.msgs()).toHaveLength(0); expect(s.queue.get(b.id)).toHaveLength(0);
});
test('reactions, delete for me and delete for everyone', async () => {
  const { a, b } = await pair(); const id = await a.engine.sendText(b.id, 'oops'); await a.sync(); await b.sync();
  await b.engine.react(a.id, id, '👍'); await b.sync(); await a.sync(); expect(await a.db.all('SELECT emoji, mine FROM reactions')).toEqual([{ emoji: '👍', mine: 0 }]);
  await a.engine.deleteForEveryone(id); await a.sync(); await b.sync(); expect(await b.msgs()).toHaveLength(0); expect((await b.msgs('deleted'))[0]!.text).toBe('');
  const keep = await a.engine.sendText(b.id, 'k'); await a.sync(); await b.sync(); await a.engine.deleteForMe(keep); expect(await a.msgs()).toHaveLength(0); expect(await b.msgs()).toHaveLength(1);
  expect(JSON.stringify(await a.db.all('SELECT * FROM jobs'))).not.toContain('oops');
});
test('disappearing messages go from both phones, counted from reading', async () => {
  const { a, b } = await pair(); await a.engine.setTimer(b.id, 60); await a.engine.sendText(b.id, 'poof'); await a.sync(); await b.sync();
  a.now += 61_000; b.now += 61_000; await a.engine.sweep(); await b.engine.sweep(); expect(await a.msgs()).toHaveLength(0); expect(await b.msgs()).toHaveLength(1);
  await b.engine.markRead(a.id); await b.engine.sweep(); expect(await b.msgs()).toHaveLength(1); b.now += 61_000; await b.engine.sweep(); expect(await b.msgs()).toHaveLength(0);
});
test('undelivered messages are marked after 30 days', async () => {
  const { a, b } = await pair(); await a.engine.sendText(b.id, 'late'); await a.sync(); a.now += 31 * 86_400_000; await a.engine.sweep(); expect((await a.msgs())[0]!.state).toBe('expired');
});
test('a photo is uploaded, fetched, verified, then removed from the server', async () => {
  const { s, a, b } = await pair(); a.disk.set('x.enc', 'cipherdata'); await a.engine.sendFile(b.id, file('cipherdata'), 'look');
  await a.sync(); await a.sync(); expect(s.media.size).toBe(1); await b.sync(); await b.engine.transfers();
  expect(await b.att()).toMatchObject({ state: 'done', acked: 1 }); expect([...b.disk.values()]).toEqual(['cipherdata']); expect(s.media.size).toBe(0);
  const id = (await b.msgs())[0]!.id; await a.engine.deleteForEveryone(id); await a.sync(); await b.sync(); expect(b.disk.size).toBe(0); expect(a.disk.size).toBe(0);
});
test('an older database is upgraded without losing messages, and a voice waveform arrives', async () => {
  const { a, b } = await pair(); await a.engine.sendText(b.id, 'old'); await a.db.run('ALTER TABLE attachments DROP COLUMN wave'); await a.db.run('ALTER TABLE chats DROP COLUMN nick'); await a.db.run('ALTER TABLE chats DROP COLUMN since'); await a.db.run('PRAGMA user_version = 1');
  await migrate(a.db, async (q) => { await a.db.run(q); }); expect((await a.msgs())[0]!.text).toBe('old');
  a.disk.set('x.enc', 'cipherdata'); await a.engine.sendFile(b.id, { ...file('cipherdata'), kind: 'voice', wave: '0599' }); await a.sync(); await a.sync(); await b.sync();
  expect((await b.db.get<{ wave: string }>('SELECT wave FROM attachments'))!.wave).toBe('0599');
});
test('a tampered file is discarded and not acknowledged', async () => {
  const { s, a, b } = await pair(); a.disk.set('x.enc', 'cipherdata'); await a.engine.sendFile(b.id, file('cipherdata')); await a.sync(); await a.sync();
  [...s.media.values()][0]!.data.set(1, 'cipherdatX'); await b.sync(); await b.engine.transfers();
  expect((await b.att())!.state).toBe('tampered'); expect(b.disk.size).toBe(0); expect(s.media.size).toBe(1);
});
test('an interrupted upload resumes at the missing part', async () => {
  const { s, a, b } = await pair(); const body = 'z'.repeat(LIMITS.partBytes * 2 + 5); a.disk.set('x.enc', body); await a.engine.sendFile(b.id, file(body));
  await a.engine.sync(); await a.engine.transfers().catch(() => {}); // may finish; force the interruption below on a second file
  a.uploads = []; a.disk.set('y.enc', body); await a.engine.sendFile(b.id, { ...file(body), file: 'y.enc' }); let n = 0;
  const real = (a.engine as any).d.crypto.uploadPart; (a.engine as any).d.crypto.uploadPart = async (...x: unknown[]) => { if (n++ === 1) throw Object.assign(new Error(), { code: 'ERR_NETWORK' }); return real(...x); };
  await expect(a.engine.transfers()).rejects.toThrow(); await a.engine.transfers(); expect(a.uploads).toEqual([1, 2, 3]); expect(s.media.size).toBe(2);
});
test('a contact who accepts and writes between our two requests loses nothing', async () => {
  const { a, b } = await pair(); b.contacts = [{ ...b.contacts[0]!, state: 'outgoing' }]; await b.sync();
  await a.engine.sendText(b.id, 'hello!'); await a.sync(); const api = (b.engine as any).d.api; const real = api.messages;
  api.messages = async () => { b.contacts = [{ ...b.contacts[0]!, state: 'accepted' }]; return real(); }; // accepted after the contact refresh
  await b.sync(); expect((await b.msgs()).map((m) => m.text)).toEqual(['hello!']);
});
test('one bad file does not block the others', async () => {
  const { a, b } = await pair(); for (const n of ['1', '2', '3']) { a.disk.set(n, 'data' + n); await a.engine.sendFile(b.id, { ...file('data' + n), file: n }); } await a.sync(); await a.sync();
  const c = (b.engine as any).d.crypto; const real = c.download; let n = 0; c.download = async (...x: unknown[]) => { n++; if (n === 1) throw Object.assign(new Error(), { code: 'ERR_NETWORK' }); if (n === 2) throw Object.assign(new Error(), { code: 'ERR_TAMPERED' }); return real(...x); };
  await b.engine.sync(); await b.engine.transfers().catch(() => {});
  expect((await b.db.all<{ state: string }>('SELECT state FROM attachments ORDER BY rowid')).map((x) => x.state)).toEqual(['remote', 'tampered', 'done']);
  await b.engine.transfers(); expect((await b.db.all<{ state: string }>('SELECT state FROM attachments ORDER BY rowid')).map((x) => x.state)).toEqual(['done', 'tampered', 'done']);
});
test('low storage stops a download without losing the file', async () => {
  const { s, a, b } = await pair(); a.disk.set('x.enc', 'cipherdata'); const id = await a.engine.sendFile(b.id, file('cipherdata')); await a.sync(); await a.sync();
  b.free = 1000; await b.sync(); await b.engine.transfers(); expect((await b.att())!.state).toBe('failed'); expect(s.media.size).toBe(1);
  b.free = 1e12; await b.engine.retry(id); await b.engine.transfers(); expect((await b.att())!.state).toBe('done');
});
test('clearing media frees space and keeps messages; usage is per chat', async () => {
  const { a, b } = await pair(); a.disk.set('x.enc', 'cipherdata'); await a.engine.sendFile(b.id, file('cipherdata'), 'cap'); await a.sync(); await a.sync();
  expect(await a.engine.usage()).toMatchObject([{ username: 'bob', bytes: 10, files: 1 }]); await a.engine.clearMedia(b.id); expect(a.disk.size).toBe(0); expect(await a.engine.usage()).toEqual([]); expect((await a.msgs())[0]!.text).toBe('cap');
});
test('losing permission to message someone marks the message as not sent', async () => {
  const { s, a, b } = await pair(); s.allowed = false; await a.engine.sendText(b.id, 'x'); await a.sync(); expect((await a.msgs())[0]!.state).toBe('failed');
});

test('a nickname survives a contact refresh, can be removed, and never leaves the phone', async () => {
  const { a, b, s } = await pair(); await a.engine.setNick(b.id, '  Bestie  '); await a.engine.sendText(b.id, 'x'); await a.engine.sync();
  const nick = async () => (await a.db.get<{ nick: string | null }>('SELECT nick FROM chats WHERE peer = ?', b.id))?.nick; expect(await nick()).toBe('Bestie');
  expect(s.sentBodies.length).toBeGreaterThan(0); expect(s.sentBodies.join()).not.toContain('Bestie'); await a.engine.setNick(b.id, ' '); expect(await nick()).toBe(null);
});
test('a chat remembers when the contact was added, not when it was last checked', async () => {
  const { a, b } = await pair(); const since = async () => (await a.db.get<{ since: number }>('SELECT since FROM chats WHERE peer = ?', b.id))?.since;
  a.contacts = [{ ...a.contacts[0]!, state: 'outgoing' }]; await a.sync(); a.now += 60_000; const accepted = a.now;
  a.contacts = [{ ...a.contacts[0]!, state: 'accepted' }]; await a.sync(); expect(await since()).toBe(accepted); a.now += 60_000; await a.sync(); expect(await since()).toBe(accepted);
});
test('when a contact changes their username the chat stays and says so once', async () => {
  const { a, b } = await pair(); await a.engine.sendText(b.id, 'hi'); await a.sync(); a.contacts = [{ ...a.contacts[0]!, username: 'prince' }]; await a.sync(); await a.sync();
  expect((await a.db.all<{ username: string }>('SELECT username FROM chats')).map((c) => c.username)).toEqual(['prince']);
  const m = await a.db.all<{ kind: string; text: string; read: number }>('SELECT kind, text, read FROM messages'); expect(m.map((x) => x.kind).sort()).toEqual(['msg', 'renamed']); expect(JSON.parse(m.find((x) => x.kind === 'renamed')!.text)).toEqual(['bob', 'prince']); expect(m.every((x) => x.read === 1)).toBe(true);
});
test('what was just written goes out before anything is fetched', async () => {
  const { a, b } = await pair(); const api = (a.engine as unknown as { d: { api: import('../src/core/api.ts').Api } }).d.api; const order: string[] = [];
  for (const k of ['contacts', 'messages', 'send'] as const) { const f = api[k] as (...x: never[]) => Promise<never>; (api as unknown as Record<string, unknown>)[k] = (...x: never[]) => { order.push(k); return f(...x); }; }
  await a.engine.sendText(b.id, 'quick'); await a.sync(); expect(order[0]).toBe('send'); await b.sync(); expect((await b.msgs())[0]!.text).toBe('quick');
});
test('a server that cannot take our message still delivers theirs', async () => {
  const { a, b } = await pair(); await b.engine.sendText(a.id, 'for you'); await b.sync(); await a.engine.sendText(b.id, 'stuck');
  const api = (a.engine as unknown as { d: { api: import('../src/core/api.ts').Api } }).d.api; api.send = async () => { throw new OfflineError('server', true); };
  await expect(a.sync()).rejects.toThrow(); expect((await a.msgs()).map((m) => [m.text, m.state])).toContainEqual(['stuck', 'queued']); expect((await a.msgs()).some((m) => m.text === 'for you')).toBe(true);
});
test('counts what can still go out, and nothing that waits for a decision', async () => {
  const { s, a, b } = await pair(); expect(await a.engine.unsent()).toBe(0); s.online = false; await a.engine.sendText(b.id, 'x'); a.disk.set('x.enc', 'cipherdata'); await a.engine.sendFile(b.id, file('cipherdata') as never);
  expect(await a.engine.unsent()).toBe(2); s.online = true; await a.sync(); await a.sync(); expect(await a.engine.unsent()).toBe(0);
  s.device.set(b.id, randomUUID()); a.changedKey.add(b.id); await a.engine.sendText(b.id, 'y'); await a.sync(); expect(await a.engine.unsent()).toBe(0);
});
test('tells the person about messages and requests once, and wakes nobody for receipts', async () => {
  const { a, b } = await pair(); const seen: string[] = []; (b.engine as unknown as { d: { onNews: (x: string) => void } }).d.onNews = (x) => seen.push(x);
  const api = (b.engine as unknown as { d: { api: import('../src/core/api.ts').Api } }).d.api; const send = api.send, urgent: unknown[] = []; api.send = (m) => { urgent.push(m.urgent); return send(m); };
  await a.engine.sendText(b.id, 'hi'); await a.sync(); await b.sync(); await b.sync(); expect(seen).toEqual(['message']); expect(urgent).toEqual([false]);
  await b.engine.sendText(a.id, 'yo'); await b.sync(); expect(urgent).toEqual([false, undefined]); await a.sync(); await b.sync(); expect(seen).toEqual(['message']);
  b.contacts = [...b.contacts, { id: randomUUID(), username: 'carl', state: 'incoming' }]; await b.sync(); await b.sync(); expect(seen).toEqual(['message', 'request']);
});

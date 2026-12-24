import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cleanup } from '../src/cleanup.ts';
import { befriend, Client, upload, world, type World } from './harness.ts';

let w: World, a: Client, b: Client, eve: Client;
beforeAll(async () => {
  w = await world();
  [a, b, eve] = await Promise.all(['alice', 'bobby', 'eve'].map((n) => new Client(w, n).signUp())) as [Client, Client, Client];
  await befriend(a, b); await befriend(a, eve);
});
afterAll(() => w.close());
const keyOf = async (id: string): Promise<string> => (await w.db.query('SELECT storage_key FROM media_objects WHERE id = $1', [id])).rows[0].storage_key;
const gone = (key: string) => expect(w.storage.size(key)).rejects.toThrow();

test('a multi-part file arrives intact, resumes with ranges, and is deleted after delivery', async () => {
  const data = randomBytes(9 * 1024 * 1024);
  const id = await upload(a, b.accountId, data); const key = await keyOf(id);
  const { url } = (await b.api('GET', `/v1/media/${id}/url`)).body;
  const first = Buffer.from(await (await fetch(url, { headers: { range: 'bytes=0-999999' } })).arrayBuffer());
  const r2 = await fetch(url, { headers: { range: 'bytes=1000000-' } });
  expect(r2.status).toBe(206);
  expect(Buffer.concat([first, Buffer.from(await r2.arrayBuffer())]).equals(data)).toBe(true);
  expect(await w.storage.size(key)).toBe(data.length);
  expect((await b.api('POST', `/v1/media/${id}/ack`)).status).toBe(204);
  await gone(key);
  expect((await b.api('GET', `/v1/media/${id}/url`)).status).toBe(404);
  expect((await fetch(url)).status).toBe(404); // an already issued link is dead too
});
test('other users cannot fetch, acknowledge, complete or delete a file', async () => {
  const id = await upload(a, b.accountId, randomBytes(500));
  expect((await eve.api('GET', `/v1/media/${id}/url`)).status).toBe(404);
  await eve.api('POST', `/v1/media/${id}/ack`);
  expect((await eve.api('DELETE', `/v1/media/${id}`)).status).toBe(404);
  expect((await eve.api('POST', `/v1/media/${id}/parts`, { parts: [1] })).status).toBe(404);
  expect((await b.api('GET', `/v1/media/${id}/url`)).status).toBe(200);
  expect((await eve.api('POST', '/v1/media', { size: 5, to: [b.accountId] })).status).toBe(403);
});
test('undelivered files are deleted at 30 days', async () => {
  const id = await upload(a, b.accountId, randomBytes(500)); const key = await keyOf(id);
  const days = (await w.db.query('SELECT extract(epoch FROM expires_at - created_at)/86400 d FROM media_objects WHERE id = $1', [id])).rows[0].d;
  expect(Number(days)).toBe(30);
  await cleanup(w.db, w.storage);
  expect(await w.storage.size(key)).toBe(500);
  await w.db.query("UPDATE media_objects SET expires_at = now() - interval '1 second' WHERE id = $1", [id]);
  expect((await b.api('GET', `/v1/media/${id}/url`)).status).toBe(404);
  await cleanup(w.db, w.storage);
  await gone(key);
});
test('abandoned uploads are cleaned up', async () => {
  const id = (await a.api('POST', '/v1/media', { size: 100, to: [b.accountId] })).body.id;
  await w.db.query("UPDATE media_objects SET created_at = now() - interval '25 hours' WHERE id = $1", [id]);
  await cleanup(w.db, w.storage);
  expect((await w.db.query('SELECT count(*)::int n FROM media_objects WHERE id = $1', [id])).rows[0].n).toBe(0);
  expect((await w.db.query('SELECT count(*)::int n FROM storage_deletions')).rows[0].n).toBe(0);
});
test('a failed storage deletion is kept and retried', async () => {
  const id = await upload(a, b.accountId, randomBytes(500)); const key = await keyOf(id);
  const real = w.storage.remove.bind(w.storage);
  w.storage.remove = async () => { throw new Error('storage down'); };
  await b.api('POST', `/v1/media/${id}/ack`);
  expect(await w.storage.size(key)).toBe(500);
  w.storage.remove = real;
  await cleanup(w.db, w.storage);
  await gone(key);
});
test('a file of the wrong size is refused and removed', async () => {
  const m = (await a.api('POST', '/v1/media', { size: 1000, to: [b.accountId] })).body; const key = await keyOf(m.id);
  const { urls } = (await a.api('POST', `/v1/media/${m.id}/parts`, { parts: [1] })).body;
  const r = await fetch(urls[0].url, { method: 'PUT', body: Buffer.alloc(2000) });
  expect((await a.api('POST', `/v1/media/${m.id}/complete`, { parts: [{ n: 1, etag: r.headers.get('etag') }] })).body.error).toBe('size_mismatch');
  await gone(key);
});
test("replacing the recipient's phone removes files it can no longer decrypt", async () => {
  const c = await new Client(w, 'carol').signUp(); await befriend(a, c);
  const key = await keyOf(await upload(a, c.accountId, randomBytes(500)));
  await new Client(w, 'carol').signUp();
  await cleanup(w.db, w.storage);
  await gone(key);
});

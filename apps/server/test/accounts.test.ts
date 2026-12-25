import { WebSocket } from 'ws';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { createPush, wakePayload } from '../src/push.ts';
import { befriend, call, Client, upload, world, type World } from './harness.ts';

let w: World;
beforeAll(async () => { w = await world(); });
afterAll(() => w.close());

test('wrong codes are limited to five tries, even in parallel, and codes work once', async () => {
  const email = 'codes@example.test';
  await call(w, 'POST', '/v1/auth/email/start', undefined, { email });
  const good = w.codes.get(email)!, bad = good === '000000' ? '000001' : '000000';
  const tries = await Promise.all(Array.from({ length: 10 }, () => call(w, 'POST', '/v1/auth/email/verify', undefined, { email, code: bad })));
  expect(tries.every((t) => t.status === 401)).toBe(true);
  expect((await call(w, 'POST', '/v1/auth/email/verify', undefined, { email, code: good })).status).toBe(401);
  // Repeated, because this once passed or failed depending on timing.
  for (let i = 0; i < 25; i++) {
    const email = `race${i}@example.test`;
    await call(w, 'POST', '/v1/auth/email/start', undefined, { email });
    const code = w.codes.get(email)!;
    const all = await Promise.all([1, 2, 3, 4].map(() => call(w, 'POST', '/v1/auth/email/verify', undefined, { email, code })));
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
  }
});
test('at most five codes an hour are sent to one address', async () => {
  const s = [];
  for (let i = 0; i < 6; i++) s.push((await call(w, 'POST', '/v1/auth/email/start', undefined, { email: 'many@example.test' })).status);
  expect(s).toEqual([204, 204, 204, 204, 204, 429]);
});
test('usernames are unique and validated', async () => {
  await new Client(w, 'taken').signUp();
  await expect(new Client(w, 'taken', 'other@example.test').signUp()).rejects.toThrow(/username_taken/);
  await expect(new Client(w, 'Bad Name', 'bad@example.test').signUp()).rejects.toThrow(/bad_request/);
});
test('every private route rejects missing, invalid and signed-out sessions', async () => {
  const routes: [string, string][] = [['GET', '/v1/messages'], ['POST', '/v1/messages'], ['GET', '/v1/contacts'], ['GET', '/v1/keys/count'], ['PUT', '/v1/keys'], ['POST', '/v1/media'], ['DELETE', '/v1/accounts/me'], ['GET', '/v1/users/taken'], ['POST', '/v1/reports'], ['PUT', '/v1/push-token']];
  const gus = await new Client(w, 'gusto').signUp();
  await gus.api('POST', '/v1/auth/logout');
  for (const [m, p] of routes) for (const s of [undefined, 'x'.repeat(43), gus.session]) expect((await call(w, m, p, s, m === 'GET' ? undefined : {})).status, `${m} ${p}`).toBe(401);
  const code = await new Promise((r) => { const ws = new WebSocket(w.url.replace('http', 'ws') + '/v1/ws'); ws.on('unexpected-response', (_q, res) => r(res.statusCode)); ws.on('error', () => {}); });
  expect(code).toBe(401);
});
test('sessions expire', async () => {
  const c = await new Client(w, 'henry').signUp();
  await w.db.query("UPDATE sessions SET last_used_at = now() - interval '31 days' WHERE device_id = $1", [c.deviceId]);
  expect((await c.api('GET', '/v1/contacts')).status).toBe(401);
});
test('signing in again on the same phone keeps the device, its waiting messages and its key count', async () => {
  const a = await new Client(w, 'again_a').signUp(), b = await new Client(w, 'again_b').signUp(100); await befriend(a, b); await a.send(b.accountId, 'waiting'); const dev = b.deviceId;
  for (let i = 1; i < 5; i++) await b.signUp(100, 1 + i * 1000);
  expect(b.deviceId).toBe(dev); expect((await b.api('GET', '/v1/keys/count')).body).toEqual({ ec: 100, kyber: 100 }); expect(await b.receive()).toEqual(['waiting']);
});
test('contact requests need approval', async () => {
  const [a, b] = await Promise.all([new Client(w, 'irene').signUp(), new Client(w, 'jonas').signUp()]);
  await a.api('POST', '/v1/contacts/requests', { username: 'jonas' });
  expect((await a.api('GET', '/v1/contacts')).body[0].state).toBe('outgoing');
  expect((await b.api('GET', '/v1/contacts')).body[0].state).toBe('incoming');
  expect((await a.api('GET', `/v1/keys/${b.accountId}`)).status).toBe(404);
  expect((await a.api('POST', `/v1/contacts/${b.accountId}/accept`)).status).toBe(404); // cannot approve your own request
  await b.api('POST', `/v1/contacts/${a.accountId}/accept`);
  expect((await a.api('GET', `/v1/keys/${b.accountId}`)).status).toBe(200);
});
test('deleting an account removes every trace', async () => {
  const [a, b] = await Promise.all([new Client(w, 'karla').signUp(), new Client(w, 'lukas').signUp()]);
  await befriend(a, b);
  await a.send(b.accountId, 'x'); await b.send(a.accountId, 'y');
  const media = await upload(a, b.accountId, Buffer.alloc(1000, 7));
  const key = (await w.db.query('SELECT storage_key FROM media_objects WHERE id = $1', [media])).rows[0].storage_key;
  await b.api('POST', '/v1/reports', { accountId: a.accountId, reason: 'spam' });
  expect((await a.api('DELETE', '/v1/accounts/me')).status).toBe(204);
  await expect(w.storage.size(key)).rejects.toThrow();
  const tables = (await w.db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((r) => r.table_name);
  for (const t of tables) {
    const { n } = (await w.db.query(`SELECT count(*)::int n FROM ${t} x WHERE x::text LIKE $1 OR x::text LIKE $2 OR x::text LIKE '%karla%'`, [`%${a.accountId}%`, `%${a.deviceId}%`])).rows[0];
    expect(n, t).toBe(0);
  }
  expect((await b.api('GET', '/v1/contacts')).body).toEqual([]);
});
test('no response may be cached', async () => {
  const c = await new Client(w, 'cache').signUp();
  for (const p of ['/health', '/v1/contacts', '/v1/users/cache', '/nope']) expect((await fetch(w.url + p, { headers: { authorization: `Bearer ${c.session}` } })).headers.get('cache-control'), p).toBe('no-store');
});
test('rate limits apply', async () => {
  const strict = await world({ scale: 1 });
  const s = [];
  for (let i = 0; i < 11; i++) s.push((await call(strict, 'POST', '/v1/auth/email/start', undefined, { email: `r${i}@example.test` })).status);
  await strict.close();
  expect(s.slice(0, 10).every((x) => x === 204)).toBe(true);
  expect(s[10]).toBe(429);
});
test('push payload carries only a wake signal', async () => {
  expect(wakePayload('T')).toEqual({ message: { token: 'T', data: { type: 'wake' }, android: { priority: 'HIGH', collapse_key: 'wake', ttl: '86400s' } } });
  expect(createPush('').enabled).toBe(false);
});
test('production refuses insecure settings and never echoes values', () => {
  const env = { NODE_ENV: 'production', DATABASE_URL: 'x', S3_ENDPOINT: 'http://s', S3_PUBLIC_ENDPOINT: 'http://s', S3_ACCESS_KEY: 'k', S3_SECRET_KEY: 's'.repeat(16), S3_BUCKET: 'bbb', SMTP_URL: 'x', EMAIL_PEPPER: 'p'.repeat(32) };
  expect(() => loadConfig(env)).toThrow(/https/);
  expect(() => loadConfig({ ...env, S3_PUBLIC_ENDPOINT: 'https://s' })).toThrow(/TRUST_PROXY/);
  expect(() => loadConfig({ ...env, S3_SECRET_KEY: 'hunter2' })).toThrow(/^(?!.*hunter2).*S3_SECRET_KEY/);
});
test('visitors through our own forwarder are limited one by one, and only with its secret', async () => {
  const s = await world({ scale: 1, config: { FRONT_SECRET: 'f'.repeat(40) } });
  const hit = async (secret: string, ip: string) => (await fetch(s.url + '/v1/auth/email/start', { method: 'POST', headers: { 'content-type': 'application/json', 'x-sotto-front': secret, 'x-sotto-client': ip }, body: JSON.stringify({ email: `v${Math.random().toString(36).slice(2)}@example.test` }) })).status;
  const many = async (secret: string, ip: (i: number) => string) => { let n = 0; for (let i = 0; i < 11; i++) if (await hit(secret, ip(i)) === 429) n++; return n; };
  expect(await many('f'.repeat(40), () => '203.0.113.5')).toBeGreaterThan(0);
  expect(await many('f'.repeat(40), (i) => `203.0.113.${20 + i}`)).toBe(0);
  expect(await many('x'.repeat(40), (i) => `203.0.113.${60 + i}`)).toBeGreaterThan(0); // a wrong secret cannot pretend to be many people
  await s.close();
});

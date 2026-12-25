import { afterAll, beforeAll, expect, test } from 'vitest';
import { Client, befriend, call, world, type World } from './harness.ts';

let w: World; let boss: Client, ana: Client;
beforeAll(async () => { w = await world(); boss = await new Client(w, 'boss').signUp(); ana = await new Client(w, 'ana').signUp(); await w.db.query("UPDATE accounts SET owner = true WHERE username = 'boss'"); });
afterAll(() => w.close());
const join = async (name: string, invite?: string) => {
  const c = new Client(w, name); await call(w, 'POST', '/v1/auth/email/start', undefined, { email: c.email });
  const v = await call(w, 'POST', '/v1/auth/email/verify', undefined, { email: c.email, code: w.codes.get(c.email) });
  const key = Buffer.from(c.identity.key.getPublicKey().serialize()).toString('base64');
  return { asked: v.body.invite, username: v.body.username, r: await call(w, 'POST', '/v1/accounts', undefined, { setupToken: v.body.setupToken, username: name, invite, registrationId: c.identity.reg, identityKey: key, keys: await c.keys(2) }) };
};
const exists = async (name: string) => (await w.db.query('SELECT 1 FROM accounts WHERE username = $1', [name])).rowCount === 1;

test('the owner sees who joined and when, and nothing else', async () => {
  const r = await boss.api('GET', '/v1/owner'); expect(r.status).toBe(200); expect(r.body).toMatchObject({ inviteOnly: false, code: null });
  expect(r.body.people.map((p: { username: string }) => p.username).sort()).toEqual(['ana', 'boss']);
  for (const p of r.body.people) { expect(Object.keys(p).sort()).toEqual(['id', 'joined', 'username']); expect(Math.abs(Date.now() - p.joined)).toBeLessThan(60_000); }
});
test('nobody else can look, change the door or remove people', async () => {
  for (const s of [ana.session, undefined]) for (const [m, p, b] of [['GET', '/v1/owner'], ['PUT', '/v1/owner/joining', { inviteOnly: true }], ['DELETE', `/v1/owner/people/${boss.accountId}`]] as const) expect((await call(w, m, p, s, b)).status).toBe(s ? 404 : 401);
  expect(await exists('boss')).toBe(true); expect((await boss.api('GET', '/v1/owner')).body.inviteOnly).toBe(false);
});
test('anyone can join until the owner asks for an invite code', async () => { const j = await join('early'); expect(j.asked).toBe(false); expect(j.r.status).toBe(200); });
test('with invites on, only the right code opens an account', async () => {
  const { code } = (await boss.api('PUT', '/v1/owner/joining', { inviteOnly: true })).body; expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
  for (const bad of [undefined, '', 'WRONGONE']) { const j = await join('stranger', bad); expect(j.asked).toBe(true); expect(j.r).toMatchObject({ status: 403, body: { error: 'invite_required' } }); }
  expect(await exists('stranger')).toBe(false);
  expect((await join('friend', ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `)).r.status).toBe(200);
  const back = await join('ana'); expect(back.asked).toBe(false); expect(back.r.status).toBe(200); ana.session = back.r.body.session; // someone who already has an account needs no code
  expect((await boss.api('PUT', '/v1/owner/joining', { inviteOnly: true })).body.code).toBe(code);
  const next = (await boss.api('PUT', '/v1/owner/joining', { inviteOnly: true, newCode: true })).body.code; expect(next).not.toBe(code); expect((await join('late', code)).r.status).toBe(403);
});
test('a removed person is signed out, gone from contacts, and the old code no longer works', async () => {
  const bad = await new Client(w, 'friend2', 'friend2@example.test'); const code = (await boss.api('GET', '/v1/owner')).body.code; const j = await join('friend2', code); Object.assign(bad, { accountId: j.r.body.accountId, session: j.r.body.session });
  await befriend(bad, ana); const r = await boss.api('DELETE', `/v1/owner/people/${bad.accountId}`); expect(r.status).toBe(200); expect(r.body.people.some((p: { username: string }) => p.username === 'friend2')).toBe(false);
  expect((await bad.api('GET', '/v1/contacts')).status).toBe(401); expect((await ana.api('GET', '/v1/contacts')).body).toEqual([]);
  expect(r.body.code).not.toBe(code); expect((await join('friend2', code)).r.status).toBe(403);
  expect((await boss.api('DELETE', `/v1/owner/people/${bad.accountId}`)).status).toBe(404); expect((await boss.api('DELETE', `/v1/owner/people/${boss.accountId}`)).status).toBe(400); expect(await exists('boss')).toBe(true);
});
test('the invite code and names stay out of the logs', async () => { const { code } = (await boss.api('GET', '/v1/owner')).body; const l = w.logs.join(''); for (const x of [code, 'friend2', 'stranger']) expect(l).not.toContain(x); });
test('a username can be changed: contacts see it, the owner mark stays, and a taken or bad name is refused', async () => {
  await befriend(boss, ana); const put = (c: Client, username: string) => c.api('PUT', '/v1/accounts/me/username', { username });
  expect((await put(boss, 'ana')).body).toEqual({ error: 'username_taken' }); for (const bad of ['Prince', 'x', 'a b', '']) expect((await put(boss, bad)).status).toBe(400);
  expect((await put(boss, 'prince')).status).toBe(204); expect((await put(boss, 'prince')).status).toBe(204);
  expect((await ana.api('GET', '/v1/contacts')).body).toMatchObject([{ id: boss.accountId, username: 'prince', state: 'accepted' }]);
  expect((await boss.api('GET', '/v1/owner')).body.people.map((p: { username: string }) => p.username)).toContain('prince'); expect((await ana.api('GET', '/v1/users/boss')).status).toBe(404);
  const both = await Promise.all([put(boss, 'same_name'), put(ana, 'same_name')]); expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
  expect((await call(w, 'PUT', '/v1/accounts/me/username', undefined, { username: 'nobody' })).status).toBe(401);
});

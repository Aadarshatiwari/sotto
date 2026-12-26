import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { befriend, Client, world, type World } from './harness.ts';

let w: World, alice: Client, bob: Client, eve: Client;
beforeAll(async () => {
  w = await world({ push: true });
  [alice, bob, eve] = await Promise.all(['alice', 'bobby', 'eve'].map((n) => new Client(w, n).signUp())) as [Client, Client, Client];
  await befriend(alice, bob);
});
afterAll(() => w.close());

test('two clients exchange messages both ways', async () => {
  await alice.send(bob.accountId, 'hello');
  expect(await bob.receive()).toEqual(['hello']);
  await bob.send(alice.accountId, 'hi back');
  expect(await alice.receive()).toEqual(['hi back']);
  expect(await bob.pull()).toEqual([]);
});
test('messages wait for an offline recipient and stay in order', async () => {
  for (const t of ['one', 'two', 'three']) await alice.send(bob.accountId, t);
  expect(await bob.receive()).toEqual(['one', 'two', 'three']);
});
test('out-of-order messages decrypt; replays are rejected', async () => {
  const ms: Awaited<ReturnType<Client['encrypt']>>[] = [];
  for (const t of ['a', 'b', 'c']) ms.push(await alice.encrypt(bob.accountId, t));
  const env = (m: (typeof ms)[number]) => ({ from: alice.accountId, fromDevice: alice.deviceId, type: m.type as 2 | 3, ciphertext: m.ciphertext });
  expect(await bob.decrypt(env(ms[2]!))).toBe('c');
  expect(await bob.decrypt(env(ms[0]!))).toBe('a');
  await expect(bob.decrypt(env(ms[2]!))).rejects.toThrow();
  expect(await bob.decrypt(env(ms[1]!))).toBe('b'); // a gap closes, and the replay did no damage
});
test('any flipped byte is rejected and the session survives', async () => {
  const m = await alice.encrypt(bob.accountId, 'intact');
  const raw = Buffer.from(m.ciphertext, 'base64');
  for (const i of [0, 1, 10, Math.floor(raw.length / 2), raw.length - 1]) {
    const bad = Buffer.from(raw); bad[i]! ^= 1;
    await expect(bob.decrypt({ from: alice.accountId, fromDevice: alice.deviceId, type: m.type as 2, ciphertext: bad.toString('base64') })).rejects.toThrow();
  }
  expect(await bob.decrypt({ from: alice.accountId, fromDevice: alice.deviceId, type: m.type as 2, ciphertext: m.ciphertext })).toBe('intact');
});
test('retrying a send does not duplicate it', async () => {
  const m = await alice.encrypt(bob.accountId, 'once');
  await alice.api('POST', '/v1/messages', m); await alice.api('POST', '/v1/messages', m);
  expect(await bob.receive()).toEqual(['once']);
});
test('a user cannot read, acknowledge or send into other conversations', async () => {
  await alice.send(bob.accountId, 'private');
  const [e] = await bob.pull();
  expect(await eve.pull()).toEqual([]);
  await eve.api('POST', '/v1/messages/ack', { ids: [e!.id] });
  expect(await bob.pull()).toHaveLength(1);
  expect((await eve.api('GET', `/v1/keys/${bob.accountId}`)).status).toBe(404);
  const forged = await eve.api('POST', '/v1/messages', { clientMsgId: randomUUID(), to: bob.accountId, toDevice: bob.deviceId, type: 2, ciphertext: 'AAAA' });
  expect(forged.status).toBe(403);
  await bob.receive();
});
test('plaintext fields are not accepted', async () => {
  const r = await alice.api('POST', '/v1/messages', { clientMsgId: randomUUID(), to: bob.accountId, toDevice: bob.deviceId, type: 1, text: 'plain' });
  expect(r.status).toBe(400);
});
test('each one-time prekey is handed out once, then the last-resort key is used', async () => {
  const carl = await new Client(w, 'carl').signUp(2); await befriend(alice, carl);
  const got = await Promise.all([1, 2, 3].map(() => alice.api('GET', `/v1/keys/${carl.accountId}`)));
  const ids = got.map((g) => g.body.preKey?.keyId).filter((x) => x !== undefined);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(2);
  expect(got.filter((g) => g.body.kyberPreKey.keyId > 100000)).toHaveLength(1);
  expect((await carl.api('PUT', '/v1/keys', await carl.keys(5, 50))).status).toBe(204);
  expect((await carl.api('GET', '/v1/keys/count')).body).toEqual({ ec: 5, kyber: 5 });
});
test('a new phone replaces the old one, and contacts see a different identity key', async () => {
  const dan = await new Client(w, 'danny').signUp(); await befriend(alice, dan);
  await alice.send(dan.accountId, 'before');
  await dan.receive();
  const stale = await alice.encrypt(dan.accountId, 'stale');
  const dan2 = await new Client(w, 'danny').signUp();
  expect(dan2.accountId).toBe(dan.accountId);
  expect((await dan.api('GET', '/v1/messages')).status).toBe(401);
  const r = await alice.api('POST', '/v1/messages', stale);
  expect([r.status, r.body.error]).toEqual([409, 'stale_device']);
  await expect(alice.start(dan.accountId)).rejects.toThrow(/untrusted identity/i);
});
test('blocking stops messages and key requests in both directions', async () => {
  const fay = await new Client(w, 'fayee').signUp(); await befriend(alice, fay);
  await fay.send(alice.accountId, 'hey');
  await alice.api('PUT', `/v1/blocks/${fay.accountId}`);
  expect(await alice.pull()).toEqual([]);
  expect((await fay.api('POST', '/v1/messages', await fay.encrypt(alice.accountId, 'x'))).status).toBe(403);
  expect((await fay.api('GET', '/v1/users/alice')).status).toBe(404);
  expect((await alice.api('POST', '/v1/reports', { accountId: fay.accountId, reason: 'spam' })).status).toBe(204);
});
test('the socket signals new mail, and push is used only when offline', async () => {
  await bob.api('PUT', '/v1/push-token', { token: 'bob-device-token' });
  w.pushes.length = 0;
  await alice.send(bob.accountId, 'offline'); await expect.poll(() => w.pushes).toEqual(['bob-device-token']);
  const ws = new WebSocket(w.url.replace('http', 'ws') + '/v1/ws', { headers: { authorization: `Bearer ${bob.session}` } });
  const got: string[] = []; ws.on('message', (m) => got.push(String(m)));
  await new Promise((r) => ws.once('open', r));
  await expect.poll(() => got.length).toBe(1);
  await alice.send(bob.accountId, 'online');
  await expect.poll(() => got.length).toBe(2);
  expect(got[1]).toBe('{"t":"sync","what":"messages"}');
  expect(w.pushes).toHaveLength(1);
  // This phone has an open socket but never fetches the message, like one that Android froze.
  await expect.poll(() => w.pushes.length, { timeout: 8000 }).toBe(2);
  await bob.receive(); await alice.send(bob.accountId, 'fetched'); await expect.poll(() => got.length).toBe(3); await bob.receive(); await new Promise((r) => setTimeout(r, 4500)); expect(w.pushes).toHaveLength(2);
  ws.close(); await new Promise((r) => setTimeout(r, 200));
  await alice.api('POST', '/v1/messages', { ...(await alice.encrypt(bob.accountId, 'a receipt')), urgent: false }); await new Promise((r) => setTimeout(r, 300)); expect(w.pushes).toHaveLength(2);
  await bob.receive();
}, 20_000);
test('expired messages are neither delivered nor kept', async () => {
  const { cleanup } = await import('../src/cleanup.ts');
  await alice.send(bob.accountId, 'too late');
  await w.db.query("UPDATE envelopes SET expires_at = now() - interval '1 second'");
  expect(await bob.pull()).toEqual([]);
  await cleanup(w.db, w.storage);
  expect((await w.db.query('SELECT count(*)::int n FROM envelopes')).rows[0].n).toBe(0);
});

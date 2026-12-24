import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { call, Client, world, type World } from './harness.ts';

let w: World, alice: Client;
beforeAll(async () => { w = await world(); alice = await new Client(w, 'alice').signUp(); });
afterAll(() => w.close());

test('relay access is only for signed-in phones, expires, and names nobody', async () => {
  expect((await call(w, 'GET', '/v1/calls/ice')).status).toBe(401);
  expect((await call(w, 'GET', '/v1/calls/ice', alice.session)).body).toEqual({ iceServers: [] }); // no relay configured
  w.config.TURN_URLS = 'turn:relay.test:3478?transport=udp, turns:relay.test:5349'; w.config.TURN_SECRET = 'x'.repeat(40);
  const one = (await call(w, 'GET', '/v1/calls/ice', alice.session)).body.iceServers[0], two = (await call(w, 'GET', '/v1/calls/ice', alice.session)).body.iceServers[0];
  expect(one.urls).toEqual(['turn:relay.test:3478?transport=udp', 'turns:relay.test:5349']);
  const [until, name] = one.username.split(':'); const left = Number(until) - Date.now() / 1000;
  expect(left).toBeGreaterThan(5 * 3600); expect(left).toBeLessThan(6 * 3600 + 5);
  expect(one.credential).toBe(createHmac('sha1', 'x'.repeat(40)).update(one.username).digest('base64'));
  expect(name).not.toBe(two.username.split(':')[1]); for (const id of [alice.accountId, alice.deviceId, 'alice']) expect(JSON.stringify(one)).not.toContain(id);
  expect(w.logs.join('')).not.toContain(one.credential);
});
test('a relay without a strong secret is refused at start', () => {
  expect(() => loadConfig({ DATABASE_URL: 'x', S3_ENDPOINT: 'http://a.test', S3_PUBLIC_ENDPOINT: 'http://a.test', S3_ACCESS_KEY: 'a', S3_SECRET_KEY: 'b'.repeat(16), S3_BUCKET: 'abc', SMTP_URL: 'x', EMAIL_PEPPER: 'c'.repeat(32), TURN_URLS: 'turn:a', TURN_SECRET: 'short' })).toThrow(/TURN_SECRET/);
});

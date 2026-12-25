import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { befriend, Client, upload, world, type World } from './harness.ts';

// The links name another host than the one that answers, as behind the forwarder.
const PUBLIC = 'http://files.example.test';
let w: World, a: Client, b: Client; const real = globalThis.fetch;
beforeAll(async () => {
  w = await world({ config: { FILES_THROUGH_SERVER: '1', S3_PUBLIC_ENDPOINT: PUBLIC } });
  globalThis.fetch = ((u: string, o?: RequestInit) => real(String(u).replace(PUBLIC, w.url), o)) as typeof fetch;
  a = await new Client(w, 'anna').signUp(); b = await new Client(w, 'ben').signUp(); await befriend(a, b);
});
afterAll(async () => { globalThis.fetch = real; await w.close(); });

test('a file in two parts passes through the server unchanged, continues after a break, and is gone after delivery', async () => {
  const data = randomBytes(8 * 1024 * 1024 + 12345), id = await upload(a, b.accountId, data);
  const { url } = (await b.api('GET', `/v1/media/${id}/url`)).body; expect(url.startsWith(PUBLIC)).toBe(true);
  const all = await fetch(url); expect(all.headers.get('content-length')).toBe(String(data.length)); expect(all.headers.get('cache-control')).toBe('no-store');
  expect(Buffer.from(await all.arrayBuffer()).equals(data)).toBe(true);
  const rest = await fetch(url, { headers: { range: 'bytes=8000000-' } }); expect(rest.status).toBe(206);
  expect(Buffer.from(await rest.arrayBuffer()).equals(data.subarray(8000000))).toBe(true);
  expect((await b.api('POST', `/v1/media/${id}/ack`)).status).toBe(204);
  expect((await fetch(url)).status).toBe(404);
  expect(w.logs.join('')).not.toContain('X-Amz');
});
test('without a valid link nothing can be read, listed or written', async () => {
  const id = await upload(a, b.accountId, randomBytes(1000)), { url } = (await b.api('GET', `/v1/media/${id}/url`)).body as { url: string };
  const bare = url.split('?')[0]!, code = async (u: string, method = 'GET', body?: string) => (await fetch(u, { method, ...(body ? { body } : {}) })).status;
  expect(await code(bare)).toBe(403);
  expect(await code(url.replace(/(X-Amz-Signature=)./, (_m, p: string) => p + (url.includes('X-Amz-Signature=0') ? '1' : '0')))).toBe(403);
  expect(await code(url, 'PUT', 'other')).toBe(403); // a link for reading does not allow writing
  expect(await code(bare.replace(/[^/]+$/, 'f'.repeat(48)) + '?' + url.split('?')[1])).toBe(403); // nor another file
  expect(await code(`${PUBLIC}/${w.config.S3_BUCKET}/?list-type=2&X-Amz-Signature=x`)).toBe(403);
  expect(await code(`${PUBLIC}/${w.config.S3_BUCKET}/..%2f..%2fx?X-Amz-Signature=x`)).toBe(403);
  expect(await code(url, 'DELETE')).toBe(404);
  expect(await code(url)).toBe(200);
});
test('off by default', async () => {
  const o = await world(); try { expect((await real(`${o.url}/${o.config.S3_BUCKET}/${'a'.repeat(48)}?X-Amz-Signature=x`)).status).toBe(404); } finally { await o.close(); }
});

import { randomBytes } from 'node:crypto';
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { afterAll, expect, test } from 'vitest';
import { befriend, Client, upload, world, type World } from './harness.ts';

let w: World;
afterAll(() => w.close());

/** All the ways a secret could plausibly appear in a dump. */
const forms = (b: Uint8Array) => { const x = Buffer.from(b); return [x.toString('hex'), x.toString('base64').replace(/=+$/, ''), x.toString('base64url'), x.toString('latin1')]; };

test('database, storage and logs contain no plaintext, private keys, emails or tokens', async () => {
  w = await world();
  const a = await new Client(w, 'alice', 'alice.secret@example.test').signUp(), b = await new Client(w, 'bobby').signUp();
  await befriend(a, b);
  const marker = 'MARKER-' + randomBytes(12).toString('hex');
  await a.send(b.accountId, marker); // left undelivered, so its ciphertext is in the database
  const cipher = randomBytes(3000); // stands in for a file encrypted on the device
  await upload(a, b.accountId, cipher);
  await a.api('POST', '/v1/messages', { nonsense: marker }); // rejected input must not be logged either
  await a.api('GET', `/v1/users/${marker.toLowerCase()}`);

  const tables = (await w.db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((r) => r.table_name);
  let dump = '';
  for (const t of tables) dump += JSON.stringify((await w.db.query(`SELECT x::text FROM ${t} x`)).rows);
  const s3 = new S3Client({ region: 'us-east-1', endpoint: w.config.S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: w.config.S3_ACCESS_KEY, secretAccessKey: w.config.S3_SECRET_KEY } });
  const objects = (await s3.send(new ListObjectsV2Command({ Bucket: w.config.S3_BUCKET }))).Contents ?? [];
  expect(objects).toHaveLength(1);
  let stored = '';
  for (const o of objects) stored += o.Key + Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket: w.config.S3_BUCKET, Key: o.Key! }))).Body!.transformToByteArray()).toString('latin1');
  const logs = w.logs.join('');
  expect(logs.length).toBeGreaterThan(500);

  // The scan itself must be able to find something, or passing means nothing.
  expect(dump).toContain(Buffer.from(a.identity.key.getPublicKey().serialize()).toString('hex'));
  expect(stored).toContain(cipher.toString('latin1'));

  const secrets = [Buffer.from(marker), Buffer.from('alice.secret'), Buffer.from(a.session), ...a.privateKeys(), ...b.privateKeys()];
  for (const [where, text] of Object.entries({ dump, stored, logs })) for (const s of secrets) for (const f of forms(s)) expect(text.includes(f), where).toBe(false);
  for (const id of [a.accountId, b.accountId, 'bobby']) expect(logs).not.toContain(id);
  expect(await b.receive()).toEqual([marker]); // and the message really was there
});

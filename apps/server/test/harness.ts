import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DeleteBucketCommand, DeleteObjectCommand, ListObjectVersionsCommand, S3Client } from '@aws-sdk/client-s3';
import * as S from '@signalapp/libsignal-client';
import type { PreKeyBundle, Envelope, KeyUpload } from '@sotto/protocol';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { createDb, migrate, type Db } from '../src/db.ts';
import type { Push } from '../src/push.ts';
import { Storage } from '../src/storage.ts';

const env = process.env.TEST_POSTGRES_PASSWORD
  ? { POSTGRES_PASSWORD: process.env.TEST_POSTGRES_PASSWORD, S3_ACCESS_KEY: process.env.TEST_S3_ACCESS_KEY!, S3_SECRET_KEY: process.env.TEST_S3_SECRET_KEY! }
  : Object.fromEntries(readFileSync(new URL('../../../infra/.env', import.meta.url), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) as Record<string, string>;

export type World = { app: FastifyInstance; db: Db; storage: Storage; config: Config; url: string; codes: Map<string, string>; logs: string[]; pushes: string[]; close(): Promise<void> };

/** A server with its own fresh database and bucket. */
export async function world(opts: { scale?: number; push?: boolean; config?: Record<string, string> } = {}): Promise<World> {
  const name = 'test_' + randomBytes(6).toString('hex');
  const base = `postgres://sotto:${env.POSTGRES_PASSWORD}@127.0.0.1:55432`;
  const admin = new pg.Client(`${base}/sotto`);
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: `${base}/${name}`, S3_ENDPOINT: 'http://127.0.0.1:58333', S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:58333',
    S3_ACCESS_KEY: env.S3_ACCESS_KEY, S3_SECRET_KEY: env.S3_SECRET_KEY, S3_BUCKET: name.replace('_', '-'), SMTP_URL: 'smtp://unused',
    EMAIL_PEPPER: randomBytes(32).toString('hex'), RATE_LIMIT_SCALE: String(opts.scale ?? 1000), ...opts.config,
  });
  const db = createDb(config.DATABASE_URL);
  await migrate(db);
  const storage = new Storage(config);
  await storage.init();
  const codes = new Map<string, string>(), logs: string[] = [], pushes: string[] = [];
  const push: Push = { enabled: !!opts.push, wake: async (t) => { pushes.push(t); return 'ok'; } };
  const app = await buildApp({ config, db, storage, push, mail: async (to, c) => { codes.set(to, c); }, logStream: { write: (s) => { logs.push(s); } } });
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  return { app, db, storage, config, url, codes, logs, pushes, async close() {
    await app.close(); await db.end();
    // Closing connections can outlive end() by a moment; wait for them instead of cutting them off.
    for (let i = 0; ; i++) {
      try { await admin.query(`DROP DATABASE ${name}`); break; } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 50)); }
    }
    await admin.end();
    // Each bucket reserves storage volumes, so test buckets must not pile up.
    const s3 = new S3Client({ region: 'us-east-1', endpoint: config.S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY } });
    const Bucket = config.S3_BUCKET;
    const left = await s3.send(new ListObjectVersionsCommand({ Bucket }));
    for (const o of [...(left.Versions ?? []), ...(left.DeleteMarkers ?? [])]) await s3.send(new DeleteObjectCommand({ Bucket, Key: o.Key!, VersionId: o.VersionId }));
    await s3.send(new DeleteBucketCommand({ Bucket }));
  } };
}

export type Res = { status: number; body: any };
export async function call(w: World, method: string, path: string, session?: string, body?: unknown): Promise<Res> {
  const r = await fetch(w.url + path, { method, headers: { ...(session ? { authorization: `Bearer ${session}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const un = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

class Sessions extends S.SessionStore {
  m = new Map<string, Uint8Array>();
  async saveSession(n: S.ProtocolAddress, r: S.SessionRecord) { this.m.set(n.toString(), r.serialize()); }
  async getSession(n: S.ProtocolAddress) { const r = this.m.get(n.toString()); return r ? S.SessionRecord.deserialize(r as never) : null; }
  async getExistingSessions(a: S.ProtocolAddress[]) { return (await Promise.all(a.map((x) => this.getSession(x)))).filter((x) => x !== null); }
}
class Identity extends S.IdentityKeyStore {
  key = S.PrivateKey.generate();
  reg = 1 + Math.floor(Math.random() * 16000);
  known = new Map<string, Uint8Array>();
  async getIdentityKey() { return this.key; }
  async getLocalRegistrationId() { return this.reg; }
  async saveIdentity(n: S.ProtocolAddress, k: S.PublicKey) {
    const old = this.known.get(n.toString()); this.known.set(n.toString(), k.serialize());
    return old && b64(old) !== b64(k.serialize()) ? S.IdentityChange.ReplacedExisting : S.IdentityChange.NewOrUnchanged;
  }
  async isTrustedIdentity(n: S.ProtocolAddress, k: S.PublicKey) { const o = this.known.get(n.toString()); return !o || b64(o) === b64(k.serialize()); }
  async getIdentity(n: S.ProtocolAddress) { const o = this.known.get(n.toString()); return o ? S.PublicKey.deserialize(o as never) : null; }
}
class Pre extends S.PreKeyStore {
  m = new Map<number, Uint8Array>();
  async savePreKey(i: number, r: S.PreKeyRecord) { this.m.set(i, r.serialize()); }
  async getPreKey(i: number) { const r = this.m.get(i); if (!r) throw new Error('no prekey'); return S.PreKeyRecord.deserialize(r as never); }
  async removePreKey(i: number) { this.m.delete(i); }
}
class Signed extends S.SignedPreKeyStore {
  m = new Map<number, Uint8Array>();
  async saveSignedPreKey(i: number, r: S.SignedPreKeyRecord) { this.m.set(i, r.serialize()); }
  async getSignedPreKey(i: number) { return S.SignedPreKeyRecord.deserialize(this.m.get(i)! as never); }
}
class Kyber extends S.KyberPreKeyStore {
  m = new Map<number, Uint8Array>();
  async saveKyberPreKey(i: number, r: S.KyberPreKeyRecord) { this.m.set(i, r.serialize()); }
  async getKyberPreKey(i: number) { return S.KyberPreKeyRecord.deserialize(this.m.get(i)! as never); }
  async markKyberPreKeyUsed() {}
}

/** Headless client running Signal's real protocol library. */
export class Client {
  sessions = new Sessions(); identity = new Identity(); pre = new Pre(); signed = new Signed(); kyber = new Kyber();
  accountId = ''; deviceId = ''; session = ''; peers = new Map<string, string>();
  w: World; name: string; email: string;
  constructor(w: World, name: string, email = `${name}@example.test`) { this.w = w; this.name = name; this.email = email; }
  /** What goes inside the encryption. The app also pads it; see `Vault.kt`. */
  pack = (text: string): Uint8Array => new TextEncoder().encode(text);
  /** Every private key this client has created, for the leak scan. */
  privateKeys(): Uint8Array[] {
    return [this.identity.key.serialize(), ...[...this.pre.m.values()].map((r) => S.PreKeyRecord.deserialize(r as never).privateKey().serialize())];
  }
  async keys(n = 10, base = 1): Promise<KeyUpload> {
    const ik = this.identity.key;
    const mkKyber = async (id: number) => {
      const p = S.KEMKeyPair.generate(); const sig = ik.sign(p.getPublicKey().serialize());
      await this.kyber.saveKyberPreKey(id, S.KyberPreKeyRecord.new(id, Date.now(), p, sig));
      return { keyId: id, publicKey: b64(p.getPublicKey().serialize()), signature: b64(sig) };
    };
    const sp = S.PrivateKey.generate(), sig = ik.sign(sp.getPublicKey().serialize());
    await this.signed.saveSignedPreKey(base, S.SignedPreKeyRecord.new(base, Date.now(), sp.getPublicKey(), sp, sig));
    const preKeys = [];
    for (let i = 0; i < n; i++) {
      const k = S.PrivateKey.generate(); await this.pre.savePreKey(base + i, S.PreKeyRecord.new(base + i, k.getPublicKey(), k));
      preKeys.push({ keyId: base + i, publicKey: b64(k.getPublicKey().serialize()) });
    }
    const kyberPreKeys = []; for (let i = 0; i < n; i++) kyberPreKeys.push(await mkKyber(base + i));
    return { signedPreKey: { keyId: base, publicKey: b64(sp.getPublicKey().serialize()), signature: b64(sig) }, lastResortKyber: await mkKyber(base + 100000), preKeys, kyberPreKeys };
  }
  async signUp(n = 10, base = 1): Promise<this> {
    await call(this.w, 'POST', '/v1/auth/email/start', undefined, { email: this.email });
    const v = await call(this.w, 'POST', '/v1/auth/email/verify', undefined, { email: this.email, code: this.w.codes.get(this.email) });
    const r = await call(this.w, 'POST', '/v1/accounts', undefined, { setupToken: v.body.setupToken, username: this.name, registrationId: this.identity.reg, identityKey: b64(this.identity.key.getPublicKey().serialize()), keys: await this.keys(n, base) });
    if (r.status !== 200) throw new Error('sign-up failed: ' + JSON.stringify(r));
    Object.assign(this, { accountId: r.body.accountId, deviceId: r.body.deviceId, session: r.body.session });
    return this;
  }
  api(method: string, path: string, body?: unknown) { return call(this.w, method, path, this.session, body); }
  private at(id: string) { return S.ProtocolAddress.new(id, 1); }
  async start(peer: string): Promise<void> {
    const r = await this.api('GET', `/v1/keys/${peer}`);
    if (r.status !== 200) throw new Error('no bundle ' + r.status);
    const b = r.body as PreKeyBundle;
    const pk = (s: string) => S.PublicKey.deserialize(un(s) as never);
    await S.processPreKeyBundle(S.PreKeyBundle.new(b.registrationId, 1, b.preKey?.keyId ?? null, b.preKey ? pk(b.preKey.publicKey) : null,
      b.signedPreKey.keyId, pk(b.signedPreKey.publicKey), un(b.signedPreKey.signature) as never, pk(b.identityKey),
      b.kyberPreKey.keyId, S.KEMPublicKey.deserialize(un(b.kyberPreKey.publicKey) as never), un(b.kyberPreKey.signature) as never),
      this.at(peer), this.at(this.accountId), this.sessions, this.identity);
    this.peers.set(peer, b.deviceId);
  }
  async encrypt(peer: string, text: string) {
    if (!this.peers.has(peer)) await this.start(peer);
    const c = await S.signalEncrypt(this.pack(text) as never, this.at(peer), this.at(this.accountId), this.sessions, this.identity);
    return { clientMsgId: randomUUID() as string, to: peer, toDevice: this.peers.get(peer)!, type: c.type(), ciphertext: b64(c.serialize()) };
  }
  async send(peer: string, text: string) { const m = await this.encrypt(peer, text); const r = await this.api('POST', '/v1/messages', m); if (r.status !== 200) throw new Error('send ' + r.status); return m; }
  async decrypt(e: Pick<Envelope, 'from' | 'type' | 'ciphertext' | 'fromDevice'>): Promise<string> {
    const raw = un(e.ciphertext) as never, a = this.at(e.from), me = this.at(this.accountId);
    const out = e.type === 3
      ? await S.signalDecryptPreKey(S.PreKeySignalMessage.deserialize(raw), a, me, this.sessions, this.identity, this.pre, this.signed, this.kyber)
      : await S.signalDecrypt(S.SignalMessage.deserialize(raw), a, me, this.sessions, this.identity);
    this.peers.set(e.from, e.fromDevice);
    return new TextDecoder().decode(out);
  }
  async pull(): Promise<Envelope[]> { return (await this.api('GET', '/v1/messages')).body.messages; }
  async receive(): Promise<string[]> {
    const out: string[] = [], es = await this.pull();
    for (const e of es) out.push(await this.decrypt(e));
    if (es.length) await this.api('POST', '/v1/messages/ack', { ids: es.map((e) => e.id) });
    return out;
  }
}
export async function befriend(a: Client, b: Client) {
  await a.api('POST', '/v1/contacts/requests', { username: b.name });
  const r = await b.api('POST', `/v1/contacts/${a.accountId}/accept`);
  if (r.status !== 204) throw new Error('befriend ' + r.status);
}
/** Uploads bytes the way the app does: create, presigned parts, complete. */
export async function upload(c: Client, to: string, data: Uint8Array): Promise<string> {
  const m = (await c.api('POST', '/v1/media', { size: data.length, to: [to] })).body;
  const { urls } = (await c.api('POST', `/v1/media/${m.id}/parts`, { parts: Array.from({ length: m.parts }, (_, i) => i + 1) })).body;
  const parts = [];
  for (const { n, url } of urls) {
    const r = await fetch(url, { method: 'PUT', body: data.subarray((n - 1) * m.partBytes, n * m.partBytes) as never });
    if (!r.ok) throw new Error('part ' + r.status + (await r.text()));
    parts.push({ n, etag: r.headers.get('etag')! });
  }
  const done = await c.api('POST', `/v1/media/${m.id}/complete`, { parts });
  if (done.status !== 204) throw new Error('complete ' + JSON.stringify(done));
  return m.id;
}

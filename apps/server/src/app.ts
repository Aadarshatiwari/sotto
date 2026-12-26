import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import * as P from '@sotto/protocol';
import Fastify, { LogController, type FastifyInstance, type FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import type { z } from 'zod';
import { drainStorage } from './cleanup.ts';
import type { Config } from './config.ts';
import { type Db, type Tx, tx } from './db.ts';
import { passFiles } from './files.ts';
import type { Push } from './push.ts';
import { relayAccess } from './relay.ts';
import type { Storage } from './storage.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) { super(code); this.status = status; this.code = code; }
}
type Auth = { deviceId: string; accountId: string; tokenHash: Buffer };
declare module 'fastify' { interface FastifyRequest { auth: Auth } }

export type Deps = {
  config: Config; db: Db; storage: Storage; push: Push;
  mail: (to: string, code: string) => Promise<void>;
  logStream?: { write(s: string): void };
};

const sha = (s: string) => createHash('sha256').update(s).digest();
const token = () => randomBytes(32).toString('base64url');
const buf = (s: string) => Buffer.from(s, 'base64');
/** Eight characters without look-alikes (about 40 bits); guesses are rate-limited and need a verified email address each. */
const inviteCode = () => Array.from({ length: 8 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join('');
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const MAX_PENDING_ENVELOPES = 5000;
/** How long a phone with an open socket has to fetch a message before it is woken by push. */
const UNANSWERED_MS = 4000;
const MAX_PENDING_MEDIA_BYTES = 2 * 1024 ** 3;

export async function buildApp(d: Deps): Promise<FastifyInstance> {
  const { db, storage, config } = d;
  const app = Fastify({
    bodyLimit: 1024 * 1024,
    trustProxy: config.TRUST_PROXY_HOPS || false,
    genReqId: () => randomUUID(),
    // Default request logging includes URLs and addresses, so it is replaced by the allowlist hook below.
    logController: new LogController({ disableRequestLogging: true }),
    logger: { level: 'info', base: null, ...(d.logStream ? { stream: d.logStream } : {}), serializers: { req: () => undefined, res: () => undefined, err: (e: Error) => ({ type: e.name }) as never } },
  } as Parameters<typeof Fastify>[0]) as unknown as FastifyInstance;

  app.addHook('onResponse', async (req, reply) => {
    app.log.info({ id: req.id, route: req.routeOptions.url ?? 'unknown', method: req.method, status: reply.statusCode, ms: Math.round(reply.elapsedTime) });
  });
  // Phones keep an unencrypted HTTP cache unless told not to.
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store'); });
  app.setErrorHandler((err, req, reply) => {
    const e = err as { status?: number; statusCode?: number; code?: string; name?: string };
    if (err instanceof ApiError) return reply.code(err.status).send({ error: err.code });
    if (e.statusCode === 429) return reply.code(429).send({ error: 'rate_limited' });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: 'bad_request' });
    app.log.error({ id: req.id, route: req.routeOptions.url, type: e.name, code: e.code });
    return reply.code(500).send({ error: 'internal' });
  });
  app.setNotFoundHandler((_q, reply) => reply.code(404).send({ error: 'not_found' }));

  // Visitors who come through our own forwarder (infra/home/front) share its address, so it names the real one and proves itself with a secret.
  const visitor = (r: FastifyRequest): string => {
    const s = r.headers['x-sotto-front'], ip = r.headers['x-sotto-client'];
    return config.FRONT_SECRET && typeof s === 'string' && typeof ip === 'string' && isIP(ip) && timingSafeEqual(sha(s), sha(config.FRONT_SECRET)) ? ip : r.ip;
  };
  await app.register(rateLimit, {
    global: true, max: 600 * config.RATE_LIMIT_SCALE, timeWindow: '1 minute',
    keyGenerator: (r: FastifyRequest) => (r.headers.authorization ? sha(r.headers.authorization).toString('hex') : visitor(r)),
  });
  await app.register(websocket, { options: { maxPayload: 1024 } });

  const limit = (max: number, timeWindow = '1 minute', byIp = false) => ({
    rateLimit: { max: Math.ceil(max * config.RATE_LIMIT_SCALE), timeWindow, ...(byIp ? { keyGenerator: visitor } : {}) },
  });
  const parse = <S extends z.ZodType>(s: S, v: unknown): z.infer<S> => {
    const r = s.safeParse(v);
    if (!r.success) throw new ApiError(400, 'bad_request');
    return r.data;
  };

  const sockets = new Map<string, WebSocket>(); let closing = false; app.addHook('onClose', async () => { closing = true; });
  const hint = (deviceId: string, what: P.WsHint['what']) => {
    const s = sockets.get(deviceId);
    if (s?.readyState !== 1) return false;
    s.send(JSON.stringify({ t: 'sync', what } satisfies P.WsHint));
    return true;
  };
  const deviceOf = async (accountId: string): Promise<{ id: string; push_token: string | null } | undefined> =>
    (await db.query('SELECT id, push_token FROM devices WHERE account_id = $1', [accountId])).rows[0];
  const notify = async (accountId: string, what: P.WsHint['what']) => {
    const dev = await deviceOf(accountId);
    if (dev && !hint(dev.id, what)) await wake(dev);
  };
  /** For something that can't wait. A phone that Android froze still has an open socket, but does not answer: then it is woken after all. */
  const deliver = async (accountId: string, clientMsgId: string) => {
    const dev = await deviceOf(accountId); if (!dev) return;
    if (!hint(dev.id, 'messages')) return wake(dev);
    if (!dev.push_token || !d.push.enabled) return;
    await new Promise<void>((r) => { setTimeout(r, UNANSWERED_MS).unref(); });
    if (closing) return;
    if ((await db.query('SELECT 1 FROM envelopes WHERE recipient_device = $1 AND client_msg_id = $2', [dev.id, clientMsgId])).rowCount) await wake(dev);
  };
  const wake = async (dev: { id: string; push_token: string | null }) => {
    if (!dev.push_token || !d.push.enabled) return;
    const r = await d.push.wake(dev.push_token).catch(() => 'failed' as const);
    if (r === 'gone') await db.query('UPDATE devices SET push_token = NULL WHERE id = $1 AND push_token = $2', [dev.id, dev.push_token]);
    if (r === 'failed') app.log.warn({ event: 'push_failed' });
  };
  const later = (p: Promise<unknown>) => { p.catch(() => app.log.error({ event: 'background_failed' })); };

  const authenticate = async (req: FastifyRequest) => {
    const m = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '');
    if (!m) throw new ApiError(401, 'unauthorized');
    const tokenHash = sha(m[1]!);
    const { rows } = await db.query(
      `UPDATE sessions s SET last_used_at = now() FROM devices d WHERE s.token_hash = $1 AND d.id = s.device_id
       AND s.last_used_at > now() - interval '30 days' AND s.created_at > now() - interval '90 days'
       RETURNING d.id, d.account_id`, [tokenHash]);
    if (!rows[0]) throw new ApiError(401, 'unauthorized');
    req.auth = { deviceId: rows[0].id, accountId: rows[0].account_id, tokenHash };
  };

  /** True only for an accepted contact where neither side has blocked the other. */
  const mayContact = async (a: string, b: string): Promise<boolean> =>
    (await db.query(
      `SELECT 1 FROM contacts WHERE state = 'accepted' AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))
       AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1))`, [a, b])).rowCount === 1;

  const storeKeys = async (c: Tx, deviceId: string, k: P.KeyUpload) => {
    // Old signed keys are no longer handed out; devices keep the private halves for delayed messages.
    await c.query("DELETE FROM prekeys WHERE device_id = $1 AND kind IN ('signed','kyber_last')", [deviceId]);
    const all = [
      { kind: 'signed', ...k.signedPreKey }, { kind: 'kyber_last', ...k.lastResortKyber },
      ...k.preKeys.map((x) => ({ kind: 'ec', signature: null, ...x })), ...k.kyberPreKeys.map((x) => ({ kind: 'kyber', ...x })),
    ];
    await c.query(
      `INSERT INTO prekeys (device_id, kind, key_id, public_key, signature)
       SELECT $1, * FROM unnest($2::text[], $3::int[], $4::bytea[], $5::bytea[]) ON CONFLICT DO NOTHING`,
      [deviceId, all.map((x) => x.kind), all.map((x) => x.keyId), all.map((x) => buf(x.publicKey)), all.map((x) => (x.signature ? buf(x.signature) : null))]);
    const { rows } = await c.query("SELECT kind, count(*)::int n FROM prekeys WHERE device_id = $1 AND kind IN ('ec','kyber') GROUP BY kind", [deviceId]);
    if (rows.some((r) => r.n > 400)) throw new ApiError(409, 'too_many_keys');
  };

  // The Android app itself, for people who are invited: a short address that leads to a short-lived link to the file.
  if (config.APP_FILE) app.get('/download', { config: limit(20, '1 hour', true) }, async (_req, reply) => reply.redirect(await storage.appUrl(config.APP_FILE)));
  if (config.FILES_THROUGH_SERVER === '1') passFiles(app, config, limit(300, '1 minute', true));
  // The website's worker answers only the plain address. Apps that share links add tracking text ("/?fbclid=..."), and those visits land here.
  app.get('/', async (req, reply) => {
    if (!Object.keys(req.query as object).length) throw new ApiError(404, 'not_found');
    return reply.redirect('/');
  });
  app.get('/health', async () => { await db.query('SELECT 1'); return { ok: true }; });

  // ---- Sign-in ----
  const emailHash = (email: string) => createHmac('sha256', config.EMAIL_PEPPER).update(email.trim().toLowerCase()).digest();
  const codeHash = (h: Buffer, code: string) => createHmac('sha256', config.EMAIL_PEPPER).update(h).update(code).digest();

  app.post('/v1/auth/email/start', { config: limit(10, '10 minutes', true) }, async (req, reply) => {
    const { email } = parse(P.emailStart, req.body);
    const h = emailHash(email);
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    // At most 5 codes an hour per address, enforced in the database so a restart does not reset it.
    const { rowCount } = await db.query(
      `INSERT INTO email_codes (email_hmac, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')
       ON CONFLICT (email_hmac) DO UPDATE SET code_hash = $2, attempts = 0, expires_at = now() + interval '10 minutes',
         sends = CASE WHEN email_codes.window_start < now() - interval '1 hour' THEN 1 ELSE email_codes.sends + 1 END,
         window_start = CASE WHEN email_codes.window_start < now() - interval '1 hour' THEN now() ELSE email_codes.window_start END
       WHERE email_codes.sends < 5 OR email_codes.window_start < now() - interval '1 hour'`, [h, codeHash(h, code)]);
    if (!rowCount) throw new ApiError(429, 'rate_limited');
    try { await d.mail(email, code); } catch { app.log.error({ event: 'mail_failed' }); throw new ApiError(503, 'mail_unavailable'); }
    return reply.code(204).send();
  });

  app.post('/v1/auth/email/verify', { config: limit(20, '10 minutes', true) }, async (req) => {
    const { email, code } = parse(P.emailVerify, req.body);
    const h = emailHash(email);
    // Counting the attempt first makes parallel guesses share the same budget of five.
    const { rows } = await db.query('UPDATE email_codes SET attempts = attempts + 1 WHERE email_hmac = $1 AND attempts < 5 AND expires_at > now() RETURNING code_hash', [h]);
    if (!rows[0] || !timingSafeEqual(rows[0].code_hash, codeHash(h, code))) throw new ApiError(401, 'invalid_code');
    const setupToken = token();
    await tx(db, async (c) => {
      // '-infinity', not now(): a parallel transaction may have an earlier now() and would still see the code as valid.
      const used = await c.query("UPDATE email_codes SET expires_at = '-infinity', attempts = 5 WHERE email_hmac = $1 AND code_hash = $2 AND expires_at > now()", [h, rows[0].code_hash]);
      if (!used.rowCount) throw new ApiError(401, 'invalid_code');
      await c.query("INSERT INTO setup_tokens VALUES ($1, $2, now() + interval '15 minutes')", [sha(setupToken), h]);
    });
    const acc = (await db.query('SELECT username FROM accounts WHERE email_hmac = $1', [h])).rows[0];
    const { invite_only: invite } = (await db.query('SELECT invite_only FROM joining')).rows[0];
    return { setupToken, username: acc?.username ?? null, invite: !acc && invite };
  });

  /** Creates the account, or moves an existing one to this device. The old device, its queue and sessions are removed. */
  app.post('/v1/accounts', { config: limit(10, '10 minutes', true) }, async (req) => {
    const b = parse(P.register, req.body);
    const session = token();
    let old: string | undefined;
    const out = await tx(db, async (c) => {
      const st = (await c.query('SELECT email_hmac FROM setup_tokens WHERE token_hash = $1 AND expires_at > now() FOR UPDATE', [sha(b.setupToken)])).rows[0];
      if (!st) throw new ApiError(401, 'setup_expired');
      let acc = (await c.query('SELECT id, username FROM accounts WHERE email_hmac = $1 FOR UPDATE', [st.email_hmac])).rows[0];
      if (!acc) {
        const door = (await c.query('SELECT invite_only, code FROM joining FOR SHARE')).rows[0];
        if (door.invite_only && (!door.code || !timingSafeEqual(sha(plain(b.invite ?? '')), sha(door.code)))) throw new ApiError(403, 'invite_required');
        if (!b.username) throw new ApiError(400, 'username_required');
        acc = (await c.query('INSERT INTO accounts (username, email_hmac) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, username', [b.username, st.email_hmac])).rows[0];
        if (!acc) throw new ApiError(409, 'username_taken');
      }
      const prev = (await c.query('SELECT id, identity_key FROM devices WHERE account_id = $1', [acc.id])).rows[0];
      let deviceId: string;
      if (prev && Buffer.compare(prev.identity_key, buf(b.identityKey)) === 0) {
        // Same installation signing in again: keep the queue.
        deviceId = prev.id;
        await c.query('DELETE FROM sessions WHERE device_id = $1', [deviceId]);
        // The upload below replaces these. Adding to them would reach the key limit after a few sign-ins.
        await c.query('DELETE FROM prekeys WHERE device_id = $1', [deviceId]);
      } else {
        if (prev) { old = prev.id; await c.query('DELETE FROM devices WHERE id = $1', [prev.id]); }
        deviceId = (await c.query('INSERT INTO devices (account_id, registration_id, identity_key) VALUES ($1, $2, $3) RETURNING id', [acc.id, b.registrationId, buf(b.identityKey)])).rows[0].id;
      }
      await storeKeys(c, deviceId, b.keys);
      await c.query('INSERT INTO sessions (token_hash, device_id) VALUES ($1, $2)', [sha(session), deviceId]);
      await c.query('DELETE FROM setup_tokens WHERE email_hmac = $1', [st.email_hmac]);
      return { accountId: acc.id as string, username: acc.username as string, deviceId, session };
    });
    if (old) { sockets.get(old)?.close(4001, 'signed_out'); later(drainStorage(db, storage)); }
    return out;
  });

  await app.register(async (a) => {
    a.addHook('preValidation', authenticate);

    a.post('/v1/auth/logout', async (req, reply) => {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [req.auth.tokenHash]);
      sockets.get(req.auth.deviceId)?.close(4001, 'signed_out');
      return reply.code(204).send();
    });
    a.put('/v1/accounts/me/username', { config: limit(5, '1 hour') }, async (req, reply) => {
      const { username } = parse(P.rename, req.body);
      const r = await db.query('UPDATE accounts SET username = $2 WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM accounts WHERE username = $2 AND id <> $1)', [req.auth.accountId, username])
        .catch((e: { code?: string }) => { if (e.code === '23505') return { rowCount: 0 }; throw e; });
      if (!r.rowCount) throw new ApiError(409, 'username_taken');
      const { rows } = await db.query('SELECT CASE WHEN requester_id = $1 THEN addressee_id ELSE requester_id END id FROM contacts WHERE $1 IN (requester_id, addressee_id)', [req.auth.accountId]);
      for (const f of rows) later(notify(f.id, 'contacts'));
      return reply.code(204).send();
    });
    a.delete('/v1/accounts/me', async (req, reply) => {
      await db.query('DELETE FROM accounts WHERE id = $1', [req.auth.accountId]);
      sockets.get(req.auth.deviceId)?.close(4001, 'signed_out');
      await drainStorage(db, storage);
      return reply.code(204).send();
    });

    // ---- For the owner of this server only. Everyone else gets the same answer as for a page that does not exist. ----
    const owner = async (req: FastifyRequest) => { if (!(await db.query('SELECT 1 FROM accounts WHERE id = $1 AND owner', [req.auth.accountId])).rowCount) throw new ApiError(404, 'not_found'); };
    const ownerView = async (): Promise<P.OwnerView> => {
      const door = (await db.query('SELECT invite_only, code FROM joining')).rows[0];
      const { rows } = await db.query('SELECT id, username, created_at FROM accounts ORDER BY created_at DESC, username');
      return { inviteOnly: door.invite_only, code: door.invite_only ? door.code : null, people: rows.map((r) => ({ id: r.id, username: r.username, joined: r.created_at.getTime() })) };
    };
    a.get('/v1/owner', { config: limit(60) }, async (req) => { await owner(req); return ownerView(); });
    a.put('/v1/owner/joining', { config: limit(30) }, async (req) => {
      await owner(req); const b = parse(P.joining, req.body);
      await db.query('UPDATE joining SET invite_only = $1, code = CASE WHEN $2 OR code IS NULL THEN $3 ELSE code END', [b.inviteOnly, !!b.newCode, inviteCode()]);
      return ownerView();
    });
    /** Removes someone's account. The invite code changes too, or they could come straight back with it. */
    a.delete('/v1/owner/people/:id', { config: limit(30) }, async (req) => {
      await owner(req); const { id } = parse(P.idParam, req.params);
      if (id === req.auth.accountId) throw new ApiError(400, 'bad_request');
      const dev = await deviceOf(id);
      const friends = (await db.query('SELECT CASE WHEN requester_id = $1 THEN addressee_id ELSE requester_id END id FROM contacts WHERE $1 IN (requester_id, addressee_id)', [id])).rows;
      await tx(db, async (c) => {
        if (!(await c.query('DELETE FROM accounts WHERE id = $1', [id])).rowCount) throw new ApiError(404, 'not_found');
        await c.query('UPDATE joining SET code = $1', [inviteCode()]);
      });
      if (dev) sockets.get(dev.id)?.close(4001, 'signed_out');
      for (const f of friends) later(notify(f.id, 'contacts'));
      later(drainStorage(db, storage));
      return ownerView();
    });
    a.put('/v1/push-token', async (req, reply) => {
      const { token: t } = parse(P.pushToken, req.body);
      await db.query('UPDATE devices SET push_token = $2 WHERE id = $1', [req.auth.deviceId, t]);
      return reply.code(204).send();
    });

    // ---- Keys ----
    a.put('/v1/keys', { config: limit(20) }, async (req, reply) => {
      const k = parse(P.keyUpload, req.body);
      await tx(db, (c) => storeKeys(c, req.auth.deviceId, k));
      return reply.code(204).send();
    });
    a.get('/v1/keys/count', async (req) => {
      const { rows } = await db.query("SELECT count(*) FILTER (WHERE kind = 'ec')::int ec, count(*) FILTER (WHERE kind = 'kyber')::int kyber FROM prekeys WHERE device_id = $1", [req.auth.deviceId]);
      return rows[0];
    });
    a.get('/v1/keys/:id', { config: limit(30) }, async (req): Promise<P.PreKeyBundle> => {
      const { id } = parse(P.idParam, req.params);
      if (!(await mayContact(req.auth.accountId, id))) throw new ApiError(404, 'not_found');
      const dev = (await db.query('SELECT id, registration_id, identity_key FROM devices WHERE account_id = $1', [id])).rows[0];
      if (!dev) throw new ApiError(404, 'not_found');
      const take = async (kind: string) => (await db.query(
        `DELETE FROM prekeys WHERE ctid = (SELECT ctid FROM prekeys WHERE device_id = $1 AND kind = $2 ORDER BY key_id LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING key_id, public_key, signature`, [dev.id, kind])).rows[0];
      const keep = async (kind: string) => (await db.query('SELECT key_id, public_key, signature FROM prekeys WHERE device_id = $1 AND kind = $2 LIMIT 1', [dev.id, kind])).rows[0];
      const [signed, ec, kyberOnce] = await Promise.all([keep('signed'), take('ec'), take('kyber')]);
      const kyber = kyberOnce ?? (await keep('kyber_last'));
      if (!signed || !kyber) throw new ApiError(404, 'not_found');
      const s = (b: Buffer) => b.toString('base64');
      const left = (await db.query("SELECT count(*)::int n FROM prekeys WHERE device_id = $1 AND kind = 'ec'", [dev.id])).rows[0].n;
      if (left < P.LIMITS.prekeyLow) hint(dev.id, 'keys');
      return {
        accountId: id, deviceId: dev.id, registrationId: dev.registration_id, identityKey: s(dev.identity_key),
        signedPreKey: { keyId: signed.key_id, publicKey: s(signed.public_key), signature: s(signed.signature) },
        preKey: ec ? { keyId: ec.key_id, publicKey: s(ec.public_key) } : null,
        kyberPreKey: { keyId: kyber.key_id, publicKey: s(kyber.public_key), signature: s(kyber.signature) },
      };
    });

    // ---- People ----
    a.get('/v1/users/:username', { config: limit(20) }, async (req) => {
      const name = parse(P.username, (req.params as { username?: string }).username);
      const { rows } = await db.query('SELECT id, username FROM accounts a WHERE username = $1 AND NOT EXISTS (SELECT 1 FROM blocks WHERE blocker_id = a.id AND blocked_id = $2)', [name, req.auth.accountId]);
      if (!rows[0]) throw new ApiError(404, 'not_found');
      return rows[0];
    });
    a.get('/v1/contacts', async (req): Promise<P.Contact[]> => (await db.query(
      `SELECT x.id, x.username, CASE WHEN b.blocker_id IS NOT NULL THEN 'blocked' WHEN c.state = 'accepted' THEN 'accepted'
         WHEN c.requester_id = $1 THEN 'outgoing' ELSE 'incoming' END AS state
       FROM accounts x
       LEFT JOIN contacts c ON (c.requester_id = $1 AND c.addressee_id = x.id) OR (c.addressee_id = $1 AND c.requester_id = x.id)
       LEFT JOIN blocks b ON b.blocker_id = $1 AND b.blocked_id = x.id
       WHERE x.id <> $1 AND (c.state IS NOT NULL OR b.blocker_id IS NOT NULL) ORDER BY x.username`, [req.auth.accountId])).rows);
    a.post('/v1/contacts/requests', { config: limit(20, '1 hour') }, async (req, reply) => {
      const { username } = parse(P.contactRequest, req.body);
      const me = req.auth.accountId;
      const other = (await db.query('SELECT id FROM accounts WHERE username = $1 AND id <> $2', [username, me])).rows[0];
      if (!other) throw new ApiError(404, 'not_found');
      const blocked = (await db.query('SELECT blocker_id FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [me, other.id])).rows;
      if (blocked.length) throw new ApiError(404, 'not_found');
      // If they already asked us, this accepts their request.
      const up = await db.query("UPDATE contacts SET state = 'accepted' WHERE requester_id = $2 AND addressee_id = $1", [me, other.id]);
      if (!up.rowCount) await db.query("INSERT INTO contacts (requester_id, addressee_id, state) VALUES ($1, $2, 'pending') ON CONFLICT DO NOTHING", [me, other.id]);
      later(notify(other.id, 'contacts'));
      return reply.code(204).send();
    });
    a.post('/v1/contacts/:id/accept', async (req, reply) => {
      const { id } = parse(P.idParam, req.params);
      const r = await db.query("UPDATE contacts SET state = 'accepted' WHERE requester_id = $1 AND addressee_id = $2 AND state = 'pending'", [id, req.auth.accountId]);
      if (!r.rowCount) throw new ApiError(404, 'not_found');
      later(notify(id, 'contacts'));
      return reply.code(204).send();
    });
    /** Declines a request, cancels one, or removes a contact. */
    a.delete('/v1/contacts/:id', async (req, reply) => {
      const { id } = parse(P.idParam, req.params);
      await db.query('DELETE FROM contacts WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)', [id, req.auth.accountId]);
      later(notify(id, 'contacts'));
      return reply.code(204).send();
    });
    a.put('/v1/blocks/:id', async (req, reply) => {
      const { id } = parse(P.idParam, req.params);
      if (id === req.auth.accountId) throw new ApiError(400, 'bad_request');
      const r = await db.query('INSERT INTO blocks SELECT $1, id FROM accounts WHERE id = $2 ON CONFLICT DO NOTHING', [req.auth.accountId, id]);
      if (r.rowCount) {
        // Drop anything of theirs still waiting for us.
        await db.query('DELETE FROM envelopes WHERE recipient_device = $1 AND sender_device IN (SELECT id FROM devices WHERE account_id = $2)', [req.auth.deviceId, id]);
      }
      return reply.code(204).send();
    });
    a.delete('/v1/blocks/:id', async (req, reply) => {
      const { id } = parse(P.idParam, req.params);
      await db.query('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.auth.accountId, id]);
      return reply.code(204).send();
    });
    a.post('/v1/reports', { config: limit(10, '1 hour') }, async (req, reply) => {
      const b = parse(P.report, req.body);
      const r = await db.query('INSERT INTO reports (reporter_id, reported_id, reason) SELECT $1, id, $3 FROM accounts WHERE id = $2', [req.auth.accountId, b.accountId, b.reason]);
      if (!r.rowCount) throw new ApiError(404, 'not_found');
      return reply.code(204).send();
    });

    // ---- Messages ----
    a.post('/v1/messages', { config: limit(300) }, async (req) => {
      const m = parse(P.sendMessage, req.body);
      if (!(await mayContact(req.auth.accountId, m.to))) throw new ApiError(403, 'not_allowed');
      const dev = await deviceOf(m.to);
      if (!dev) throw new ApiError(404, 'not_found');
      if (dev.id !== m.toDevice) throw new ApiError(409, 'stale_device');
      const n = (await db.query('SELECT count(*)::int n FROM envelopes WHERE recipient_device = $1 AND sender_device = $2', [dev.id, req.auth.deviceId])).rows[0].n;
      if (n >= MAX_PENDING_ENVELOPES) throw new ApiError(429, 'queue_full');
      // Repeating a send with the same id is harmless.
      await db.query('INSERT INTO envelopes (sender_device, recipient_device, client_msg_id, type, ciphertext) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
        [req.auth.deviceId, dev.id, m.clientMsgId, m.type, buf(m.ciphertext)]);
      if (m.urgent === false) hint(dev.id, 'messages'); else later(deliver(m.to, m.clientMsgId));
      return { accepted: true };
    });
    a.get('/v1/messages', async (req): Promise<{ messages: P.Envelope[]; more: boolean; now: number }> => {
      const { rows } = await db.query(
        `SELECT e.id, e.client_msg_id, d.account_id, d.id AS dev, e.type, e.ciphertext, e.created_at FROM envelopes e JOIN devices d ON d.id = e.sender_device
         WHERE e.recipient_device = $1 AND e.expires_at > now() ORDER BY e.seq LIMIT 51`, [req.auth.deviceId]);
      return {
        messages: rows.slice(0, 50).map((r) => ({ id: r.id, clientMsgId: r.client_msg_id, from: r.account_id, fromDevice: r.dev, type: r.type, ciphertext: r.ciphertext.toString('base64'), at: r.created_at.getTime() })),
        more: rows.length > 50, now: Date.now(),
      };
    });
    a.post('/v1/messages/ack', async (req, reply) => {
      const { ids } = parse(P.ackMessages, req.body);
      await db.query('DELETE FROM envelopes WHERE recipient_device = $1 AND id = ANY($2::uuid[])', [req.auth.deviceId, ids]);
      return reply.code(204).send();
    });

    // ---- Media ----
    const owned = async (req: FastifyRequest) => {
      const { id } = parse(P.idParam, req.params);
      const r = (await db.query('SELECT * FROM media_objects WHERE id = $1 AND owner_device = $2 AND expires_at > now()', [id, req.auth.deviceId])).rows[0];
      if (!r) throw new ApiError(404, 'not_found');
      return r as { id: string; storage_key: string; upload_id: string; byte_size: string; state: string };
    };
    a.get('/v1/calls/ice', { config: limit(30) }, async (): Promise<P.IceServers> => {
      // Without a relay many calls still connect directly, so a relay that is down must not stop them.
      try { return await relayAccess(config); } catch { app.log.error({ event: 'relay_access_failed' }); return { iceServers: [] }; }
    });
    a.post('/v1/media', { config: limit(60) }, async (req) => {
      const b = parse(P.createMedia, req.body);
      const devices: string[] = [];
      for (const to of b.to) {
        const dev = (await mayContact(req.auth.accountId, to)) ? await deviceOf(to) : undefined;
        if (!dev) throw new ApiError(403, 'not_allowed');
        devices.push(dev.id);
      }
      const used = Number((await db.query('SELECT coalesce(sum(byte_size),0) n FROM media_objects WHERE owner_device = $1', [req.auth.deviceId])).rows[0].n);
      if (used + b.size > MAX_PENDING_MEDIA_BYTES) throw new ApiError(429, 'media_quota');
      const key = randomBytes(24).toString('hex');
      const uploadId = await storage.begin(key);
      const id = await tx(db, async (c) => {
        const r = await c.query('INSERT INTO media_objects (owner_device, storage_key, upload_id, byte_size) VALUES ($1,$2,$3,$4) RETURNING id', [req.auth.deviceId, key, uploadId, b.size]);
        await c.query('INSERT INTO media_recipients (media_id, device_id) SELECT $1, unnest($2::uuid[])', [r.rows[0].id, devices]);
        return r.rows[0].id as string;
      });
      return { id, partBytes: P.LIMITS.partBytes, parts: Math.ceil(b.size / P.LIMITS.partBytes) };
    });
    a.post('/v1/media/:id/parts', { config: limit(300) }, async (req) => {
      const m = await owned(req);
      const { parts } = parse(P.partUrls, req.body);
      const max = Math.ceil(Number(m.byte_size) / P.LIMITS.partBytes);
      if (m.state !== 'uploading' || parts.some((n) => n > max)) throw new ApiError(409, 'bad_state');
      return { urls: await Promise.all(parts.map(async (n) => ({ n, url: await storage.partUrl(m.storage_key, m.upload_id, n) }))) };
    });
    a.post('/v1/media/:id/complete', async (req, reply) => {
      const m = await owned(req);
      const { parts } = parse(P.completeMedia, req.body);
      if (m.state === 'ready') return reply.code(204).send();
      // If an earlier completion succeeded but its reply was lost, the object already exists.
      const size = await storage.complete(m.storage_key, m.upload_id, parts).catch(() => storage.size(m.storage_key).catch((e: { name?: string; $metadata?: { httpStatusCode?: number } }) => {
        app.log.error({ event: 'storage_failed', type: e.name, status: e.$metadata?.httpStatusCode });
        return -1;
      }));
      if (size === -1) throw new ApiError(409, 'upload_incomplete');
      if (size !== Number(m.byte_size)) {
        await db.query('DELETE FROM media_objects WHERE id = $1', [m.id]);
        await drainStorage(db, storage);
        throw new ApiError(400, 'size_mismatch');
      }
      await db.query("UPDATE media_objects SET state = 'ready', upload_id = NULL WHERE id = $1", [m.id]);
      return reply.code(204).send();
    });
    a.delete('/v1/media/:id', async (req, reply) => {
      const m = await owned(req);
      await db.query('DELETE FROM media_objects WHERE id = $1', [m.id]);
      later(drainStorage(db, storage));
      return reply.code(204).send();
    });
    a.get('/v1/media/:id/url', { config: limit(300) }, async (req) => {
      const { id } = parse(P.idParam, req.params);
      const r = (await db.query(
        `SELECT m.storage_key FROM media_objects m JOIN media_recipients r ON r.media_id = m.id
         WHERE m.id = $1 AND r.device_id = $2 AND r.acked_at IS NULL AND m.state = 'ready' AND m.expires_at > now()`, [id, req.auth.deviceId])).rows[0];
      if (!r) throw new ApiError(404, 'not_found');
      return { url: await storage.getUrl(r.storage_key) };
    });
    a.post('/v1/media/:id/ack', async (req, reply) => {
      const { id } = parse(P.idParam, req.params);
      await tx(db, async (c) => {
        // The row lock makes the last acknowledgement, whichever it is, do the deletion.
        await c.query('SELECT 1 FROM media_objects WHERE id = $1 FOR UPDATE', [id]);
        const r = await c.query('UPDATE media_recipients SET acked_at = now() WHERE media_id = $1 AND device_id = $2', [id, req.auth.deviceId]);
        if (r.rowCount) await c.query('DELETE FROM media_objects WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM media_recipients WHERE media_id = $1 AND acked_at IS NULL)', [id]);
      });
      await drainStorage(db, storage);
      return reply.code(204).send();
    });

    a.get('/v1/ws', { websocket: true }, (socket, req) => {
      const { deviceId, tokenHash } = req.auth;
      sockets.get(deviceId)?.close(4000, 'replaced');
      sockets.set(deviceId, socket);
      let alive = true;
      const timer = setInterval(() => {
        if (!alive) return socket.terminate();
        alive = false;
        socket.ping();
        // A revoked or expired session must not keep an open socket.
        db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [tokenHash]).then((r) => { if (!r.rowCount) socket.close(4001, 'signed_out'); }, () => {});
      }, 30_000);
      socket.on('pong', () => { alive = true; });
      socket.on('message', () => {});
      socket.on('error', () => {});
      socket.on('close', () => { clearInterval(timer); if (sockets.get(deviceId) === socket) sockets.delete(deviceId); });
      hint(deviceId, 'messages');
    });
  });
  return app;
}

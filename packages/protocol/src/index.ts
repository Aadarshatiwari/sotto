import { z } from 'zod';

export const LIMITS = {
  ciphertextBytes: 96 * 1024,
  mediaBytes: 105 * 1024 * 1024,
  partBytes: 8 * 1024 * 1024,
  prekeyBatch: 100,
  prekeyLow: 25,
  retentionDays: 30,
} as const;

const b64 = (maxBytes: number) => z.base64().min(4).max(Math.ceil(maxBytes / 3) * 4);
export const username = z.string().regex(/^[a-z][a-z0-9_]{2,23}$/);
const keyId = z.number().int().min(0).max(0xffffff);

const publicKey = z.object({ keyId, publicKey: b64(64) });
const signedKey = z.object({ keyId, publicKey: b64(64), signature: b64(64) });
const kyberKey = z.object({ keyId, publicKey: b64(2048), signature: b64(64) });

export const keyUpload = z.object({
  signedPreKey: signedKey,
  lastResortKyber: kyberKey,
  preKeys: z.array(publicKey).max(LIMITS.prekeyBatch),
  kyberPreKeys: z.array(kyberKey).max(LIMITS.prekeyBatch),
});
export type KeyUpload = z.infer<typeof keyUpload>;

export const emailStart = z.object({ email: z.email().max(254) });
export const emailVerify = z.object({ email: z.email().max(254), code: z.string().regex(/^\d{6}$/) });
export const register = z.object({
  setupToken: z.string().min(20).max(100),
  username: username.optional(),
  /** Needed for a new account when the owner lets in invited people only. */
  invite: z.string().max(32).optional(),
  registrationId: z.number().int().min(1).max(16380),
  identityKey: b64(64),
  keys: keyUpload,
});
export type Register = z.infer<typeof register>;

export const sendMessage = z.object({
  clientMsgId: z.uuid(),
  to: z.uuid(),
  toDevice: z.uuid(),
  type: z.union([z.literal(2), z.literal(3)]),
  ciphertext: b64(LIMITS.ciphertextBytes),
  /** Wakes the other phone. Receipts and the like say false: they can wait until it is used. */
  urgent: z.boolean().optional(),
});
export type SendMessage = z.infer<typeof sendMessage>;
export const ackMessages = z.object({ ids: z.array(z.uuid()).min(1).max(100) });
export const contactRequest = z.object({ username });
export const rename = z.object({ username });
export const report = z.object({
  accountId: z.uuid(),
  reason: z.enum(['spam', 'harassment', 'impersonation', 'illegal', 'other']),
});
export const createMedia = z.object({
  size: z.number().int().min(1).max(LIMITS.mediaBytes),
  to: z.array(z.uuid()).min(1).max(1),
});
export const partUrls = z.object({ parts: z.array(z.number().int().min(1).max(100)).min(1).max(100) });
export const completeMedia = z.object({
  parts: z.array(z.object({ n: z.number().int().min(1).max(100), etag: z.string().min(1).max(200) })).min(1).max(100),
});
export const pushToken = z.object({ token: z.string().min(1).max(4096).nullable() });
export const idParam = z.object({ id: z.uuid() });
export const joining = z.object({ inviteOnly: z.boolean(), newCode: z.boolean().optional() });
/** What the owner sees. Nothing about who writes to whom. joined is in milliseconds. */
export type OwnerView = { inviteOnly: boolean; code: string | null; people: { id: string; username: string; joined: number }[] };

/** Hint sent over the WebSocket. Carries no data: the client fetches over HTTP. */
export type WsHint = { t: 'sync'; what: 'messages' | 'contacts' | 'keys' };

export type PreKeyBundle = {
  accountId: string; deviceId: string; registrationId: number; identityKey: string;
  signedPreKey: z.infer<typeof signedKey>;
  preKey: z.infer<typeof publicKey> | null;
  kyberPreKey: z.infer<typeof kyberKey>;
};
export type Envelope = { id: string; clientMsgId: string; from: string; fromDevice: string; type: 2 | 3; ciphertext: string; at: number };
export type Contact = {
  id: string; username: string;
  state: 'accepted' | 'incoming' | 'outgoing' | 'blocked';
};

// ---- Content below is only ever seen decrypted, on devices. A contact may be malicious, so it is validated. ----
const ref = z.uuid();
export const attachment = z.object({
  mediaId: z.uuid(),
  kind: z.enum(['photo', 'video', 'document', 'voice']),
  key: b64(32), sha256: b64(32),
  cipherSize: z.number().int().min(1).max(LIMITS.mediaBytes),
  size: z.number().int().min(0).max(LIMITS.mediaBytes),
  mime: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/).max(100),
  name: z.string().max(200).optional(),
  width: z.number().int().min(1).max(20000).optional(),
  height: z.number().int().min(1).max(20000).optional(),
  durationMs: z.number().int().min(0).max(86_400_000).optional(),
  thumb: z.base64().max(24_000).optional(),
  /** Loudness of a voice note over time, one digit per bar. */
  wave: z.string().regex(/^[0-9]{1,60}$/).optional(),
});
export type Attachment = z.infer<typeof attachment>;
/** Describes how to reach a phone for a call, and the fingerprint of the key that will encrypt it. Sent only inside an encrypted message, so the server cannot replace that key. */
const sdp = z.string().min(20).max(30_000).refine((s) => /^a=fingerprint:sha-256 [0-9A-F:]{95}\r?$/im.test(s) && !/^a=crypto:/im.test(s), 'fingerprint');
export const content = z.discriminatedUnion('t', [
  z.object({ t: z.literal('msg'), text: z.string().max(8000), replyTo: ref.optional(), ttl: z.number().int().min(0).max(31_536_000).optional(), attachment: attachment.optional() }),
  z.object({ t: z.literal('receipt'), kind: z.enum(['delivered', 'read']), ids: z.array(ref).min(1).max(200) }),
  z.object({ t: z.literal('reaction'), target: ref, emoji: z.string().max(16) }),
  z.object({ t: z.literal('delete'), target: ref }),
  z.object({ t: z.literal('timer'), ttl: z.number().int().min(0).max(31_536_000) }),
  z.object({ t: z.literal('call-offer'), call: ref, video: z.boolean(), sdp }),
  z.object({ t: z.literal('call-answer'), call: ref, sdp }),
  /** Finds a new path for a running call after a network change. The answer repeats the number of its offer. */
  z.object({ t: z.literal('call-update'), call: ref, kind: z.enum(['offer', 'answer']), n: z.number().int().min(1).max(1000), sdp }),
  z.object({ t: z.literal('call-end'), call: ref, why: z.enum(['hangup', 'declined', 'busy', 'unanswered', 'failed']) }),
  z.object({ t: z.literal('resend'), ids: z.array(ref).min(1).max(50) }),
]);
export type Content = z.infer<typeof content>;
export type CallContent = Extract<Content, { call: string }>;
export type IceServers = { iceServers: { urls: string[]; username: string; credential: string }[] };
/** id is the message id; the same value is the envelope's clientMsgId. */
export const sealed = z.object({ v: z.literal(1), id: ref, at: z.number().int().positive(), c: content });
export type Sealed = z.infer<typeof sealed>;

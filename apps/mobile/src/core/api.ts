import type { Contact, Envelope, IceServers, KeyUpload, OwnerView, PreKeyBundle, Register, SendMessage } from '@sotto/protocol';

export class HttpError extends Error {
  status: number; code: string;
  constructor(status: number, code: string) { super(code); this.status = status; this.code = code; }
}
/** No usable answer from the server: try again later. */
export class OfflineError extends Error {
  /** The server was reached, but could not help. */
  answered: boolean;
  constructor(why?: string, answered = false) { super(why); this.answered = answered; }
}

export type Registered = { accountId: string; username: string; deviceId: string; session: string };
export interface Api {
  contacts(): Promise<Contact[]>;
  bundle(peer: string): Promise<PreKeyBundle>;
  keyCount(): Promise<{ ec: number; kyber: number }>;
  putKeys(k: KeyUpload): Promise<void>;
  send(m: SendMessage): Promise<void>;
  /** now is the server's clock: this phone's own may be wrong. */
  messages(): Promise<{ messages: Envelope[]; more: boolean; now?: number }>;
  ack(ids: string[]): Promise<void>;
  createMedia(size: number, to: string): Promise<{ id: string; partBytes: number; parts: number }>;
  partUrl(id: string, n: number): Promise<string>;
  completeMedia(id: string, parts: { n: number; etag: string }[]): Promise<void>;
  mediaUrl(id: string): Promise<string>;
  ackMedia(id: string): Promise<void>;
}

export class HttpApi implements Api {
  private base: string; private token: () => string | null; private onSignedOut: () => void;
  constructor(base: string, token: () => string | null, onSignedOut: () => void) { this.base = base; this.token = token; this.onSignedOut = onSignedOut; }
  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    // Signing in waits for an email to go out. Everything else is small, and a dead connection should be left soon.
    const t = this.token(); const abort = new AbortController(); const timer = setTimeout(() => abort.abort(), t ? 12_000 : 20_000);
    let status: number, text: string;
    try {
      const r = await fetch(this.base + path, { method, signal: abort.signal, cache: 'no-store', headers: { 'cache-control': 'no-store', ...(t ? { authorization: `Bearer ${t}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      status = r.status; text = await r.text();
    } catch { throw new OfflineError('offline'); } finally { clearTimeout(timer); }
    if (status >= 500 || status === 429) throw status === 429 ? new HttpError(429, 'rate_limited') : new OfflineError('server', true);
    let data: unknown = null;
    if (text) try { data = JSON.parse(text); } catch { throw new OfflineError('not our server'); }
    if (status === 401 && t) this.onSignedOut();
    if (status >= 400) throw new HttpError(status, (data as { error?: string } | null)?.error ?? 'error');
    return data as T;
  }
  startEmail(email: string) { return this.call<null>('POST', '/v1/auth/email/start', { email }); }
  verifyEmail(email: string, code: string) { return this.call<{ setupToken: string; username: string | null; invite?: boolean }>('POST', '/v1/auth/email/verify', { email, code }); }
  register(r: Register) { return this.call<Registered>('POST', '/v1/accounts', r); }
  deleteAccount() { return this.call<null>('DELETE', '/v1/accounts/me'); }
  findUser(name: string) { return this.call<{ id: string; username: string }>('GET', `/v1/users/${encodeURIComponent(name)}`); }
  requestContact(username: string) { return this.call<null>('POST', '/v1/contacts/requests', { username }); }
  acceptContact(id: string) { return this.call<null>('POST', `/v1/contacts/${id}/accept`); }
  removeContact(id: string) { return this.call<null>('DELETE', `/v1/contacts/${id}`); }
  block(id: string) { return this.call<null>('PUT', `/v1/blocks/${id}`); }
  unblock(id: string) { return this.call<null>('DELETE', `/v1/blocks/${id}`); }
  report(accountId: string, reason: string) { return this.call<null>('POST', '/v1/reports', { accountId, reason }); }
  rename(username: string) { return this.call<null>('PUT', '/v1/accounts/me/username', { username }); }
  ownerView() { return this.call<OwnerView>('GET', '/v1/owner'); }
  setJoining(inviteOnly: boolean, newCode = false) { return this.call<OwnerView>('PUT', '/v1/owner/joining', { inviteOnly, newCode }); }
  removePerson(id: string) { return this.call<OwnerView>('DELETE', `/v1/owner/people/${id}`); }
  iceServers() { return this.call<IceServers>('GET', '/v1/calls/ice'); }
  pushToken(token: string | null) { return this.call<null>('PUT', '/v1/push-token', { token }); }
  contacts() { return this.call<Contact[]>('GET', '/v1/contacts'); }
  bundle(p: string) { return this.call<PreKeyBundle>('GET', `/v1/keys/${p}`); }
  keyCount() { return this.call<{ ec: number; kyber: number }>('GET', '/v1/keys/count'); }
  async putKeys(k: KeyUpload) { await this.call('PUT', '/v1/keys', k); }
  async send(m: SendMessage) { await this.call('POST', '/v1/messages', m); }
  messages() { return this.call<{ messages: Envelope[]; more: boolean; now?: number }>('GET', '/v1/messages'); }
  async ack(ids: string[]) { await this.call('POST', '/v1/messages/ack', { ids }); }
  createMedia(size: number, to: string) { return this.call<{ id: string; partBytes: number; parts: number }>('POST', '/v1/media', { size, to: [to] }); }
  async partUrl(id: string, n: number) { return (await this.call<{ urls: { url: string }[] }>('POST', `/v1/media/${id}/parts`, { parts: [n] })).urls[0]!.url; }
  async completeMedia(id: string, parts: { n: number; etag: string }[]) { await this.call('POST', `/v1/media/${id}/complete`, { parts }); }
  async mediaUrl(id: string) { return (await this.call<{ url: string }>('GET', `/v1/media/${id}/url`)).url; }
  async ackMedia(id: string) { await this.call('POST', `/v1/media/${id}/ack`); }
}

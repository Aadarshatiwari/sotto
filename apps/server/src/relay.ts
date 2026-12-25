import type { IceServers } from '@sotto/protocol';
import { createHmac, randomBytes } from 'node:crypto';
import type { Config } from './config.ts';

const TTL = 6 * 3600;

/** Short-lived access to a call relay: Cloudflare's if a key is set, otherwise our own coturn. Neither is told whose call it is. */
export async function relayAccess(c: Config, fetchFn: typeof fetch = fetch): Promise<IceServers> {
  if (c.CF_TURN_KEY_ID) {
    const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${c.CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { authorization: `Bearer ${c.CF_TURN_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ ttl: TTL }), signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error('relay refused: ' + res.status);
    const { iceServers } = (await res.json()) as { iceServers: { urls: string[]; username?: string; credential?: string }[] };
    return { iceServers: iceServers.flatMap((s) => (s.username && s.credential ? [{ urls: s.urls, username: s.username, credential: s.credential }] : [])) };
  }
  if (!c.TURN_URLS) return { iceServers: [] };
  const urls = c.TURN_URLS.split(',').map((u) => u.trim());
  if (c.TURN_USERNAME) return { iceServers: [{ urls, username: c.TURN_USERNAME, credential: c.TURN_PASSWORD }] };
  // coturn's shared-secret scheme, with a random name.
  const username = `${Math.floor(Date.now() / 1000) + TTL}:${randomBytes(9).toString('base64url')}`;
  return { iceServers: [{ urls, username, credential: createHmac('sha1', c.TURN_SECRET).update(username).digest('base64') }] };
}

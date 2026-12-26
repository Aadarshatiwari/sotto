import { JWT } from 'google-auth-library';

/** The complete push payload. It must never carry text, names or identifiers. No collapse key: Google slows those down after 20. */
export const wakePayload = (token: string) => ({
  message: { token, data: { type: 'wake' }, android: { priority: 'HIGH', ttl: '86400s' } },
});
export interface Push { wake(token: string): Promise<'ok' | 'gone' | 'failed'>; readonly enabled: boolean }

export function createPush(serviceAccountJson: string, fetchFn: typeof fetch = fetch): Push {
  if (!serviceAccountJson) return { enabled: false, wake: async () => 'failed' };
  const sa = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string; project_id: string };
  const jwt = new JWT({ email: sa.client_email, key: sa.private_key, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
  return {
    enabled: true,
    async wake(token) {
      const { token: access } = await jwt.getAccessToken();
      const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify(wakePayload(token)), signal: AbortSignal.timeout(10_000),
      });
      return res.ok ? 'ok' : res.status === 404 ? 'gone' : 'failed';
    },
  };
}

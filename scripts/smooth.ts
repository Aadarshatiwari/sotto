// Measures scrolling with a long chat. A headless client that runs Signal's real library writes 220 messages to both phones.
// Usage: node scripts/smooth.ts <username on 5570> <username on 5572>. Emulator numbers only compare builds; they are not a phone's.
import { randomUUID } from 'node:crypto';
import { Client, type World, call } from '../apps/server/test/harness.ts';
import { APP, Device, mailCode, sleep } from './device.ts';
const phones = [new Device('emulator-5570', 'smooth-a'), new Device('emulator-5572', 'smooth-b')]; const users = process.argv.slice(2); if (users.length !== 2) throw new Error('two usernames, please');
const name = 'mia_' + String(Date.now()).slice(-6), email = `${name}@example.test`, t = Date.now() - 2000;
const w = { url: process.env.SOTTO_URL ?? 'http://127.0.0.1:58080' } as unknown as World; const mia = new Client(w, name);
mia.pack = (s) => { const b = Buffer.from(s), o = new Uint8Array((Math.floor(b.length / 160) + 1) * 160); o.set(b); o[b.length] = 0x80; return o; };
await call(w, 'POST', '/v1/auth/email/start', undefined, { email });
const { setupToken } = (await call(w, 'POST', '/v1/auth/email/verify', undefined, { email, code: await mailCode(email, t) })).body;
const made = await call(w, 'POST', '/v1/accounts', undefined, { setupToken, username: name, registrationId: mia.identity.reg, identityKey: Buffer.from(mia.identity.key.getPublicKey().serialize()).toString('base64'), keys: await mia.keys(20) });
if (made.status !== 200) throw new Error('sign-up failed: ' + JSON.stringify(made.body)); Object.assign(mia, { accountId: made.body.accountId, deviceId: made.body.deviceId, session: made.body.session });
const LINES = ['Hey!', 'Are we still on for tonight?', 'I found a small place by the river. They have live music and the best noodles in town, we should really try it before it gets busy.', '😂😂', 'ok', 'Look at https://example.com/menu when you have a minute', 'Can you bring the blue jacket?', '❤️', 'See you at eight then. I will wait outside, next to the bikes.'];
const results = await Promise.all(phones.map(async (d, i) => {
  await mia.api('POST', '/v1/contacts/requests', { username: users[i] }); const to = (await mia.api('GET', `/v1/users/${users[i]}`)).body.id as string;
  d.kill(); d.launch(); await d.tap(/^Accept/, 60_000); await sleep(1500); return { d, to };
}));
for (const { to } of results) for (let i = 0; i < 110; i++) await mia.send(to, JSON.stringify({ v: 1, id: randomUUID(), at: Date.now() - (110 - i) * 45_000, c: { t: 'msg', text: LINES[i % LINES.length] } }));
await sleep(6000);
for (const { d } of results) {
  await d.tap(new RegExp(`^${name}\\.`), 40_000); await sleep(2500); d.sh(`dumpsys gfxinfo ${APP} reset >/dev/null`);
  for (let i = 0; i < 6; i++) d.sh('input swipe 500 700 500 1900 150'); for (let i = 0; i < 6; i++) d.sh('input swipe 500 1900 500 700 150'); await sleep(600);
  const g = d.sh(`dumpsys gfxinfo ${APP}`); const v = (r: RegExp) => r.exec(g)?.[1] ?? '?'; const ver = d.sh(`dumpsys package ${APP} | grep -m1 lastUpdateTime`).trim();
  console.log(`${d.serial}: ${v(/Total frames rendered: (\d+)/)} frames, janky ${v(/Janky frames: ([^\n]+)/)}, p50 ${v(/50th percentile: (\w+)/)}, p90 ${v(/90th percentile: (\w+)/)}, p99 ${v(/99th percentile: (\w+)/)}; ${ver}`); for (const x of ['Yes, see you at eight', 'I will bring the blue jacket']) { await d.type('message', x); await d.tap('Send'); } d.sh('input keyevent 111'); await sleep(1500); d.shot('end');
}
console.log('writer: ' + name); process.exit(0);

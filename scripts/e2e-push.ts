// Messages and calls must reach a phone on which Sotto is in the background, closed, or locked. Uses Google's real push service.
// Usage: node scripts/e2e-push.ts <name of B shown on 5570> <name of A shown on 5572>. Practice server with FCM_SERVICE_ACCOUNT_JSON; both signed in and connected.
import { APP, Device, sleep } from './device.ts';
const [bn, an] = process.argv.slice(2); if (!bn || !an) throw new Error('two names, please');
const a = new Device('emulator-5570', 'push-a'), b = new Device('emulator-5572', 'push-b'); const t0 = Date.now(); let bad = 0;
const note = () => b.sh('dumpsys notification --noredact').split('\n').reduce((r, l) => { if (/^  \S/.test(l)) r.list = /^  Notification List/.test(l); if (/NotificationRecord\(/.test(l)) r.ours = l.includes(`pkg=${APP}`); const m = /android\.(?:title|text)=\S+ \((.*)\)/.exec(l); if (r.list && r.ours && m) r.out.push(m[1]!); return r; }, { list: false, ours: false, out: [] as string[] }).out.join(' ');
const pid = (d: Device) => d.sh(`pidof ${APP} || true`).trim(); const inCall = (d: Device) => /CallService/.test(d.sh(`dumpsys activity services ${APP}`));
const until = async (what: string, f: () => boolean, ms = 25_000) => { const s = Date.now(); while (!f()) { if (Date.now() - s > ms) throw new Error('never: ' + what); await sleep(300); } return ((Date.now() - s) / 1000).toFixed(1) + ' s'; };
const check = async (name: string, f: () => Promise<string>) => { const at = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(4); try { const r = await f(); console.log(`PASS ${at()}s  ${name}: ${r}`); } catch (e) { bad++; a.shot('bad'); b.shot('bad'); console.log(`FAIL ${at()}s  ${name}: ${(e as Error).message.slice(0, 300)}\n     notifications: ${note().replace(/\s+/g, ' ')}`); } };
/** Opening the app clears its notifications. An old one must not pass for a new one. */
const away = async () => { b.launch(); await until('no old notifications', () => !/New message|Missed call|Incoming/.test(note())); await sleep(1000); b.sh('input keyevent 3'); await sleep(1500); };
const closed = async () => { await away(); for (let i = 0; i < 8 && pid(b); i++) { b.sh(`am kill ${APP}`); await sleep(700); } if (pid(b)) throw new Error('could not close the app on B'); if (note()) throw new Error('old notifications are still there'); };
const send = async (text: string) => { await a.type('message', text); await a.tap('Send'); };
// The clock redraws the call screen all the time, which can keep it from being read. The button is always in the same place.
const hangUp = async () => { const n = a.find('End call') ?? { x: 755, y: 2121 }; a.sh(`input tap ${n.x} ${n.y}`); await sleep(300); };
const ringing = () => /Incoming call/.test(note());
for (const d of [a, b]) { d.sh('input keyevent 224; wm dismiss-keyguard'); for (const p of ['CAMERA', 'RECORD_AUDIO']) d.sh(`pm grant ${APP} android.permission.${p}`); d.sh('logcat -c'); d.kill(); d.launch(); }
await a.tap(new RegExp(`^${bn}\\.`), 40_000); await a.see('message'); await b.see(new RegExp(`^${an}\\.`), 40_000);

await check('message, app in the background', async () => { await away(); await sleep(6000); await send('secretone'); const t = await until('notification', () => /New message/.test(note())); if (/secretone|pusha/i.test(note())) throw new Error('the notification says too much'); return t; });
await check('message, app closed', async () => { await closed(); await send('secrettwo'); const t = await until('notification', () => /New message/.test(note()), 40_000); if (/secrettwo|pusha/i.test(note())) throw new Error('the notification says too much'); return t; });
await check('call, app closed: rings, Decline', async () => { await closed(); await a.tap('Voice call'); const t = await until('ringing', ringing, 40_000); b.shot('ringing'); b.sh('cmd statusbar expand-notifications'); await b.tap(/^Decline$/i); b.sh('cmd statusbar collapse'); await a.see(/^Your voice call was declined/, 20_000); await until('quiet', () => !ringing()); return t; });
await check('call, phone locked: call screen, Answer', async () => {
  await sleep(2500); await closed(); b.sh('locksettings set-pin 1234; input keyevent 223'); await sleep(2000);
  try { await a.tap('Voice call'); const t = await until('ringing', ringing, 40_000); const n = await b.still('Answer', 15_000); b.shot('locked'); b.sh(`input tap ${n.x} ${n.y}`); await until('call on both', () => inCall(a) && inCall(b)); await sleep(3000); b.shot('locked-call'); await hangUp(); await until('over', () => !inCall(a) && !inCall(b)); await sleep(3500); b.shot('locked-after'); if (!/mDreamingLockscreen=true|isKeyguardShowing=true|mKeyguardShowing=true|showing=true/.test(b.sh('dumpsys window; dumpsys activity activities | grep -i keyguard'))) throw new Error('the lock screen is gone after the call'); if (b.find(/secrettwo/)) throw new Error('chats are readable while locked'); return t; }
  finally { b.sh('locksettings clear --old 1234; input keyevent 224; wm dismiss-keyguard'); await sleep(1500); }
});
await check('call, app closed: Answer on the banner', async () => { await sleep(2500); await closed(); await a.tap('Voice call'); const t = await until('ringing', ringing, 40_000); b.sh('cmd statusbar expand-notifications'); await b.tap(/^Answer$/i); await until('call on both', () => inCall(a) && inCall(b)); await sleep(2000); b.shot('banner-answered'); await hangUp(); await until('over', () => !inCall(a) && !inCall(b)); return t; });
await check('caller gives up: stops ringing, Missed call', async () => { await sleep(2500); await closed(); await a.tap('Voice call'); await until('ringing', ringing, 40_000); await hangUp(); const t = await until('stopped ringing', () => !ringing(), 15_000); await until('missed call note', () => /Missed call/.test(note()), 10_000); return t; });
await check('opened again: messages are there', async () => { b.launch(); await b.tap(new RegExp(`^${an}\\.`), 40_000); await b.see(/secretone/); await b.see(/secrettwo/); return 'both'; });
for (const d of [a, b]) if (/FATAL EXCEPTION|ANR in app\.sotto/.test(d.sh('logcat -d'))) { bad++; console.log(`FAIL crash or freeze in the log of ${d.name}`); }
console.log(bad ? `${bad} failed` : 'all passed'); process.exitCode = bad ? 1 : 0;

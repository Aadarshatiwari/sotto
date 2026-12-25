// Real calls between two emulators through the local server and relay. emulator-5570 must be signed in; 5572 becomes a new account.
// Usage: node scripts/e2e-call.ts <username on 5570> [contact already signed in on 5572]
import { execFileSync } from 'node:child_process';
import { APP, Device, signUp, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'call-a'), new Device('emulator-5572', 'call-b')]; const an = process.argv[2]!, bn = process.argv[3] ?? `kai_${Date.now() % 100000}`;
const TURN = process.env.SOTTO_TURN ?? 'sotto-turn-1';
const t0 = Date.now(); let n = 0; const ok = (x: string) => { n++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${x}`); };
const perms = (d: Device, on: boolean) => { for (const p of ['CAMERA', 'RECORD_AUDIO']) d.sh(`pm ${on ? 'grant' : 'revoke'} ${APP} android.permission.${p}`); };
/** A relay run by someone else: its log and traffic cannot be read, but with hidden addresses a call can only connect through it. */
const HOSTED = TURN === 'hosted';
const relay = () => HOSTED ? '' : execFileSync('docker', ['logs', TURN], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const serviceOn = (d: Device) => /CallService/.test(d.sh(`dumpsys activity services ${APP}`));
// The call clock ticks every second and the screen can only be read after a second of rest, so a running call is
// checked from the outside and tapped by position. Afterwards the chat says how it went: a length means it connected.
type Spot = { x: number; y: number }; const press = async (d: Device, p: Spot, rest = 700) => { d.sh(`input tap ${p.x} ${p.y}`); await sleep(rest); };
const until = async (what: string, f: () => boolean, ms = 25_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('never: ' + what); await sleep(400); } };
/** The newest line about a call in each chat, so an older one can't pass for it. */
const last = (d: Device) => d.nodes().filter((x) => /^(Voice call|Video call|Your v|You declined|Missed v|No answer|They were|A v).*\. \d+:\d\d/.test(x.desc)).at(-1)?.desc ?? '';
const says = async (d: Device, want: RegExp) => { const end = Date.now() + 20_000; for (;;) { const x = last(d); if (want.test(x)) return x; if (Date.now() > end) throw new Error(`${d.name}: newest call line is "${x}", not ${want}`); await sleep(300); } };
const talked = async (kind: string, least: number) => { await until('services stop', () => !serviceOn(a) && !serviceOn(b)); await sleep(1500); for (const d of [a, b]) { const m = /call, (\d+):(\d\d)/.exec(await says(d, new RegExp(`^${kind} call, `)))!; if (Number(m[1]) * 60 + Number(m[2]) < least) throw new Error(`${d.name}: too short: ${m[0]}`); } };

a.sh('logcat -c'); b.sh('logcat -c'); perms(a, true);
a.kill(); a.launch(); await a.see('Settings', 40_000);
if (process.argv[3]) { b.kill(); b.launch(); await b.see('Settings', 40_000); }
else {
  await signUp(b, bn); await b.tap('Add someone'); await b.type('find', an); await b.tap('Find'); await b.tap('Send request'); await a.tap(`Accept ${bn}`, 30_000);
}
perms(b, true); await a.tap(new RegExp(`^${bn}\\.`), 30_000); await b.tap(new RegExp(`^${an}\\.`), 30_000);
const seen = relay().length;

await a.tap('Voice call'); await a.see('Calling…'); a.shot('calling'); const [mute, end, small] = [a.find('Mute')!, a.find('End call')!, a.find('Back to chats')!];
await b.see('Incoming voice call', 20_000); b.shot('ringing'); ok('a voice call rings on the other phone');
await b.tap('Answer'); await until('call service on both', () => serviceOn(a) && serviceOn(b)); await sleep(1500); a.shot('voice'); ok('answered');
a.sh('input keyevent 3'); await sleep(12_000); if (!serviceOn(a)) throw new Error('service stopped in the background'); if (/effective=APP_BACKGROUND/.test(a.sh(`dumpsys netpolicy | grep UID=$(dumpsys package ${APP} | grep -m1 -o 'appId=[0-9]*' | cut -d= -f2)`))) throw new Error('network cut during the call'); a.launch(); await sleep(1500); ok('the call goes on while the app is in the background, past the moment Android cuts other apps off');
await press(a, mute); a.shot('muted'); await press(a, small, 1200); a.shot('small'); const field = { x: 400, y: 2210 }; await press(a, field, 1200); a.sh("input text 'talking%sto%syou'"); await sleep(600); a.shot('small-typing'); await press(a, { x: 540, y: 95 }, 1000); a.shot('back');
await press(b, end); await talked('Voice', 18); ok('hanging up ends it on both phones, and both chats show how long it was');
await a.tap('Send'); await b.see(/^They: talking to you/i, 20_000); ok('a message typed during the call');

await sleep(2200); await b.tap('Video call'); await b.see('Calling…'); const [cam, flip, vend] = [b.find('Camera')!, b.find('Flip')!, b.find('End call')!];
await a.see('Incoming video call', 20_000); await a.tap('Answer'); await until('call service on both', () => serviceOn(a) && serviceOn(b)); await sleep(5000); a.shot('video'); b.shot('video');
await press(a, cam, 2500); b.shot('camera-off'); await press(a, cam, 1500); await press(a, flip, 2500); b.shot('camera-on'); await press(a, vend); await talked('Video', 8); ok('a video call; camera off, on and flip');

await sleep(2200); await a.tap('Voice call'); await b.tap('Decline', 20_000); await says(a, /^Your voice call was declined/); await says(b, /^You declined a voice call/); ok('declining');
await sleep(2200); await a.tap('Voice call'); await b.see('Incoming voice call', 20_000); await a.tap('End call'); await says(b, /^Missed voice call/); await b.gone('Incoming voice call'); ok('giving up stops the ringing and leaves a missed call');
// Android cuts the network of a background app after about 5 seconds; from then on only a push message can wake it.
await sleep(2200); const ring = (await a.still('Voice call')); b.sh('input keyevent 3'); await sleep(800); await press(a, ring, 3500); const live = () => b.sh('dumpsys notification --noredact');
if (!live().includes('String (Incoming call)')) throw new Error('no notification in the background'); if (live().split('\n').some((l) => /android\.(title|text)=/.test(l) && l.includes(an))) throw new Error('the notification names someone'); await a.tap('End call'); /* cut off from the network it can't hear that the caller gave up, so it must stop by itself */ await until('notification gone', () => !live().includes('String (Incoming call)'), 60_000); ok('in the background it rings with a notification that names nobody, and stops by itself');

// Android may close an app at any moment. Then nobody hangs up, and the chat must still say that they talked.
a.launch(); b.launch(); await sleep(2200); for (const [d, who] of [[a, bn], [b, an]] as const) if (!d.find('Voice call')) await d.tap(new RegExp(`^${who}\\.`), 30_000);
await a.tap('Voice call'); await b.tap('Answer', 20_000); await until('call service on both', () => serviceOn(a) && serviceOn(b)); await sleep(14_000); a.kill(); b.kill(); await sleep(1500);
for (const [d, who] of [[a, bn], [b, an]] as const) { d.launch(); await d.tap(new RegExp(`^${who}\\.`), 40_000); const m = /^Voice call, 0:(\d\d)/.exec(await says(d, /^Voice call, 0:/))!; if (Number(m[1]) < 10 || Number(m[1]) > 20) throw new Error(`${d.name}: ${m[0]}`); d.shot('closed'); } ok('both apps closed during a call: both chats still show it with its length');

// The two emulators share a virtual Wi-Fi, so the calls above connect directly. With this setting everything must use the relay.
const traffic = () => { if (HOSTED) return 0; const l = execFileSync('docker', ['exec', TURN, 'cat', '/proc/net/dev'], { encoding: 'utf8' }).split('\n').find((x) => x.includes('eth0'))!.split(':')[1]!.trim().split(/\s+/); return Number(l[0]) + Number(l[8]); };
const hide = async (on: boolean) => { a.kill(); a.launch(); await a.tap('Settings', 40_000); const row = await a.see(/^Hide my IP address in calls/); a.sh(`input tap ${row.x} ${row.y}`); await sleep(900); a.shot(on ? 'hide-on' : 'hide-off'); a.back(); await sleep(700); };
await hide(true); b.launch(); await a.tap(new RegExp(`^${bn}\\.`)); const before = traffic(); await a.tap('Voice call'); await b.tap('Answer', 20_000); await until('call service on both', () => serviceOn(a) && serviceOn(b)); await sleep(10_000); await press(a, end); await talked('Voice', 8);
const moved = traffic() - before; if (!HOSTED && moved < 60_000) throw new Error(`only ${moved} bytes through the relay`); await hide(false); ok(`with the IP address hidden, the call goes through the relay (${HOSTED ? 'hosted, traffic not measured' : Math.round(moved / 1024) + ' KB'})`);
const log = relay().slice(seen); if (log.includes(an) || log.includes(bn)) throw new Error('the relay log names someone');
const lc = a.adb('logcat', '-d') + b.adb('logcat', '-d'); if (/rn-webrtc|a=fingerprint|a=ice-pwd|candidate:\d+ \d udp/i.test(lc)) throw new Error('call details in the phone log'); if (/FATAL EXCEPTION/.test(lc)) throw new Error('crash in the log'); ok('no names in the relay log; no call details or crashes in the phone logs');
console.log(`${n} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

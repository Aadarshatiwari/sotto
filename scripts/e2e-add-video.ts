// A voice call that becomes a video call, between two emulators that already have each other as contacts.
// Usage: node scripts/e2e-add-video.ts <name of B on 5570> <name of A on 5572> [old]   old: B runs a version from before 0.7.0
import { APP, Device, sleep } from './device.ts';
const [bn, an, mode] = process.argv.slice(2); const a = new Device('emulator-5570', 'add-a'), b = new Device('emulator-5572', 'add-b'), old = mode === 'old';
const t0 = Date.now(); let n = 0; const ok = (x: string) => { n++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s  ${x}`); };
// A running call can't be read (its clock ticks), so it is checked from the outside and tapped by position.
const service = (d: Device) => d.sh(`dumpsys activity services ${APP}`); const talking = (d: Device) => /CallService/.test(service(d));
/** Android's own list of what the running call service uses. 0x40 is the camera. */
const lens = (d: Device) => { const m = /types=(?:0x)?([0-9a-f]+)/i.exec(service(d)); return !!m && (parseInt(m[1]!, 16) & 0x40) !== 0; };
/** Is the camera open in this app, as Android's camera service sees it. Only the active list counts: below it are the past ones. */
const filming = (d: Device) => { const m = /Active Camera Clients:\s*\[([\s\S]*?)\]/.exec(d.sh('dumpsys media.camera')); if (!m) throw new Error('camera list not readable'); return m[1]!.includes(APP); };
const until = async (what: string, f: () => boolean, ms = 20_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) { a.shot('fail'); b.shot('fail'); throw new Error('never: ' + what); } await sleep(300); } };
const press = async (d: Device, p: { x: number; y: number }, rest = 900) => { d.sh(`input tap ${p.x} ${p.y}`); await sleep(rest); };
const perm = (d: Device, on: boolean) => { try { d.sh(`pm ${on ? 'grant' : 'revoke'} ${APP} android.permission.CAMERA`); } catch { /* already so */ } };
const last = (d: Device) => d.nodes().filter((x) => /^(Voice|Video) call, .*\. \d+:\d\d/.test(x.desc)).at(-1)?.desc ?? '';
for (const [d, who] of [[a, bn], [b, an]] as const) { d.sh('logcat -c'); perm(d, true); d.sh(`pm grant ${APP} android.permission.RECORD_AUDIO`); d.kill(); d.launch(); await d.tap(new RegExp(`^${who}\\.`), 40_000); await d.see('Voice call'); }
await a.tap('Voice call'); await a.see('Calling…'); const [video, end] = [a.find('Video')!, a.find('End call')!]; if (!video) throw new Error('no video button');
await b.tap('Answer', 20_000); await until('call on both', () => talking(a) && talking(b)); await sleep(3500); a.shot('voice'); if (filming(a) || filming(b)) throw new Error('a camera is on in a voice call'); ok('a voice call, no camera is on');
// A video call has one more button, so the others sit in other places than in a voice call.
const width = Number(/(\d+)x\d+/.exec(a.sh('wm size'))![1]); await press(a, video, 1500); a.shot('asked');
if (old) { if (filming(a)) throw new Error('camera on although they can\'t show it'); await sleep(3000); ok('with an older app the camera stays off'); }
else {
  await until('camera of A', () => filming(a)); await until('camera in the service of A', () => lens(a)); await sleep(3500); a.shot('one'); b.shot('one'); if (filming(b)) throw new Error('the other camera turned on by itself'); ok('A turns on video; the camera of B stays off');
  await press(b, { x: Math.round(width * 0.302), y: end.y }); await until('camera of B', () => filming(b)); await sleep(3500); a.shot('both'); b.shot('both'); ok('B turns on video too');
  a.sh('input keyevent 3'); await sleep(4000); if (!talking(a)) throw new Error('call stopped in the background'); a.launch(); await sleep(2500); a.shot('back'); ok('the call goes on after leaving the app and returning');
}
await press(a, old ? end : { x: Math.round(width * 0.888), y: end.y }); await until('call over', () => !talking(a) && !talking(b)); await sleep(2500); if (filming(a) || filming(b)) throw new Error('a camera stayed on after the call');
for (const d of [a, b]) { const x = last(d); if (!x.startsWith(old ? 'Voice call' : 'Video call')) throw new Error(`${d.name}: the chat says "${x}"`); } ok('hanging up turns off both cameras; both chats show the call');
const lc = a.adb('logcat', '-d') + b.adb('logcat', '-d'); if (new RegExp(`FATAL EXCEPTION[\\s\\S]{0,200}${APP}`).test(lc)) throw new Error('crash in the log'); if (/a=fingerprint|a=ice-pwd|candidate:\d+ \d udp/i.test(lc)) throw new Error('call details in the phone log'); ok('no crash, no call details in the log');
console.log(`${n} passed`);

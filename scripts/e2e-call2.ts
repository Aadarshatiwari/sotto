// Calls in awkward moments. Runs after e2e-call.ts, with both phones signed in and connected to each other.
// Usage: node scripts/e2e-call2.ts <name shown on 5570 for 5572> <name shown on 5572 for 5570>
import { APP, Device, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'call2-a'), new Device('emulator-5572', 'call2-b')]; const [bn, an] = [process.argv[2]!, process.argv[3]!];
const t0 = Date.now(); let n = 0; const ok = (x: string) => { n++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${x}`); };
const on = (d: Device) => /CallService/.test(d.sh(`dumpsys activity services ${APP}`)); const press = (d: Device, p: { x: number; y: number }) => d.sh(`input tap ${p.x} ${p.y}`);
const until = async (what: string, f: () => boolean, ms = 25_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('never: ' + what); await sleep(400); } };
for (const [d, who] of [[a, bn], [b, an]] as const) { d.sh('svc wifi enable'); for (const p of ['CAMERA', 'RECORD_AUDIO']) d.sh(`pm grant ${APP} android.permission.${p}`); d.sh('logcat -c'); d.kill(); d.launch(); await d.tap(new RegExp(`^${who}\\.`), 40_000); }

await b.tap('Attach'); await b.see('Photo or video'); await a.tap('Voice call'); await b.see('Answer', 20_000); b.shot('over-menu'); const end = (await a.see('End call')); await b.tap('Decline'); await a.see(/^Your voice call was declined/, 20_000); await b.see('Photo or video'); b.back(); ok('a call rings on top of an open menu');

await sleep(2200); const mic = await b.still('Record a voice note'); press(b, mic); await sleep(2500); await a.tap('Voice call'); await until('ringing', () => /MODE_RINGTONE|RINGTONE/.test(b.sh('dumpsys audio | grep -m1 "mMode"') + b.sh('dumpsys audio | grep -iE "^.*(requested|actual) mode" || true')), 12_000).catch(() => sleep(2000)); await sleep(1500);
const take = b.find('Answer') ?? { x: 754, y: 2118 }; press(b, take); await until('call on both', () => on(a) && on(b)); await sleep(3500); press(a, end); await b.see('Recording stopped', 20_000); b.shot('recording'); await b.tap('OK'); await b.see('Record a voice note'); ok('a voice note recording stops when a call is answered');

await sleep(2200); await a.tap('Voice call'); await b.tap('Answer', 20_000); await until('call on both', () => on(a) && on(b)); await sleep(3000);
a.sh('svc wifi disable'); await sleep(9000); a.shot('switched'); await sleep(27_000); if (!on(a) || !on(b)) throw new Error('the call did not survive the network change'); a.shot('switched-later'); b.shot('switched-later');
a.sh('svc wifi enable'); await sleep(8000); if (!on(a) || !on(b)) throw new Error('the call did not survive the way back'); a.shot('back'); press(a, end); await until('over', () => !on(a) && !on(b)); ok('a call survives switching from Wi-Fi to mobile data and back');
await sleep(3000); a.back(); await a.see("Settings"); // after the "call ended" screen has gone; the next script starts from the chat list
if (/FATAL EXCEPTION/.test(a.sh('logcat -d') + b.sh('logcat -d'))) throw new Error('crash in the log'); console.log(`${n} checks passed`);

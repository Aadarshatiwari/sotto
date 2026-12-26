// Sends a large photo on a slow connection and leaves the app at once. The photo must still arrive.
// Usage: node scripts/e2e-leave.ts <name of B shown on 5570> <name of A shown on 5572> <large.jpg> [swipe: also closes the app from the recent apps]. Practice server only: the connection of 5570 is slowed down.
import { APP, Device, sleep } from './device.ts';
const [bn, an, jpg, how] = process.argv.slice(2); if (!bn || !an || !jpg) throw new Error('two names and a photo, please');
const a = new Device('emulator-5570', 'leave-a'), b = new Device('emulator-5572', 'leave-b'); const WAIT = 150_000;
const slow = (on: boolean) => { for (const d of ['wlan0', 'eth0']) try { a.sh(on ? `tc qdisc replace dev ${d} root tbf rate 400kbit burst 16kb latency 400ms` : `tc qdisc del dev ${d} root`); } catch { /* it was not slowed down */ } };
a.adb('root'); b.adb('root'); await sleep(3000); const service = () => /SendService/.test(a.sh(`dumpsys activity services ${APP}`));
for (const [d, who] of [[a, bn], [b, an]] as const) { d.kill(); d.launch(); await d.tap(new RegExp(`^${who}\\.`), 40_000); await d.see('message'); }
const photo = `/sdcard/Pictures/p${Date.now()}.jpg`; a.sh('rm -rf /sdcard/Pictures/*'); a.adb('push', jpg, photo);
a.sh(`content call --uri content://media --method scan_file --arg ${photo} >/dev/null 2>&1 || true`); await sleep(1500);
// Counts stored files, because older photos scroll out of view.
const shown = () => Number(b.sh(`ls /data/data/${APP}/files/media | grep -c 'enc$' || true`).trim()); const before = shown();
await a.tap('Attach'); await a.tap(/^Photo or video/); const pick = await a.still(/^Photo taken|^Photo,|Photo.*\d/, 30_000);
slow(true);
try {
  a.sh(`input tap ${pick.x} ${pick.y}`); await sleep(800); const done = a.find(/^(Done|Add.*|Add \(1\))$/); if (done) await a.tap(done.text || done.desc);
  await a.see('Attach', 20_000); await sleep(2500); if (shown() > before) throw new Error('already there: the connection was not slow enough');
  a.sh('input keyevent 3'); const t = Date.now(); if (how === 'swipe') { await sleep(700); const id = /taskId=(\d+)/.exec(a.sh(`dumpsys activity recents | grep -m1 -A3 'Recent #.*${APP}' | grep -oE 'taskId=[0-9]+|#[0-9]+ ' | head -1`))?.[1] ?? /#(\d+)/.exec(a.sh(`am stack list | grep ${APP} || true`))?.[1] ?? /taskId=(\d+)/.exec(a.sh(`am stack list | grep ${APP}`))?.[1]; if (!id) throw new Error('task not found'); a.sh(`am stack remove ${id}`); } await sleep(1500); console.log(a.sh(`dumpsys package ${APP} | grep -m1 versionName`).trim(), '| service running after leaving:', service());
  while (shown() <= before && Date.now() - t < WAIT) await sleep(1000);
  const ok = shown() > before; console.log(ok ? `photo arrived ${((Date.now() - t) / 1000).toFixed(0)} s after leaving the app` : `photo NOT there ${WAIT / 1000} s after leaving the app`);
  if (ok) { await sleep(6000); console.log('service gone afterwards:', !service()); }
  a.launch(); if (!ok) { const u = Date.now(); while (shown() <= before && Date.now() - u < 90_000) await sleep(1000); console.log(shown() > before ? `it went out ${((Date.now() - u) / 1000).toFixed(0)} s after opening the app again` : 'still not there 90 s after opening again'); }
} finally { slow(false); }
if (/FATAL EXCEPTION/.test(a.sh('logcat -d'))) throw new Error('crash in the log'); console.log('no crash');

// Runs after look3.ts, on the same phones: moving video, closing the viewer by swiping, voice speed, safety number.
import { APP, Device, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'look-a'), new Device('emulator-5572', 'look-b')]; const row = /^(maya|leo)_\w+\./; const ok = (x: string) => console.log('PASS ' + x);
for (const d of [a, b]) { d.kill(); d.launch(); await d.tap(row, 40_000); } await sleep(800); b.shot('avatar');
const clip = `/sdcard/Movies/m${Date.now()}.mp4`; a.sh(`screenrecord --time-limit 7 --size 720x1280 ${clip} & for i in 1 2 3 4 5; do input swipe 500 700 500 1700 500; input swipe 500 1700 500 700 500; done; wait`);
a.sh(`content call --uri content://media --method scan_file --arg ${clip} >/dev/null 2>&1`); await sleep(1500);
await a.tap('Attach'); await a.tap(/^Photo or video/); await a.tap(/^Video taken|^Video,|Video.*\d/, 30_000); await sleep(800); const done = a.find(/^(Done|Add.*)$/); if (done) await a.tap(done.text || done.desc);
const v = await b.see(/^Video, \d+:\d\d\. Open/, 90_000); console.log('     ' + v.desc); await sleep(800); b.sh(`input tap ${v.x} ${v.y}`); await sleep(2500); b.shot('video1'); await sleep(1500); b.shot('video2'); b.back(); await sleep(800);
const pic = `/sdcard/Pictures/p${Date.now()}.png`; a.sh(`screencap -p ${pic}; content call --uri content://media --method scan_file --arg ${pic} >/dev/null 2>&1`); await sleep(1500);
await a.tap('Attach'); await a.tap(/^Photo or video/); await a.tap(/^Photo taken|^Photo,|Photo.*\d/, 30_000); await sleep(800); const d2 = a.find(/^(Done|Add.*)$/); if (d2) await a.tap(d2.text || d2.desc);
await b.tap(/^Photo\. Open/, 60_000); await b.see('Save to gallery'); b.sh('input swipe 540 900 540 1700 200'); await b.gone('Save to gallery'); await b.see('message'); ok('swiping down closes a photo');
await a.voice(6000); await b.see(/^Play voice note/, 60_000); const p = await b.still(/^Play voice note/); b.sh(`input tap ${p.x} ${p.y}`); await sleep(1200); b.shot('playing');
const uid = /uid:(\d+)/.exec(b.sh(`pm list packages -U ${APP}`))![1]; if (!new RegExp(`u/pid:${uid}/.*state:started`).test(b.sh('dumpsys audio'))) throw new Error('not playing'); ok('voice note plays'); await sleep(7000);
await b.tap(/^Details for/); await b.tap(/^Safety number/); await b.see('safety'); await sleep(500); b.shot('safety');

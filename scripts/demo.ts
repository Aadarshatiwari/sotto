// Takes the pictures for the README: real screens, invented people. Erases Sotto on both emulators, so save a snapshot first, and
// use a separate empty server, because the names are plain. Usage: SOTTO_MAIL=http://127.0.0.1:<mail port> node scripts/demo.ts <photo.jpg>
import { APP, Device, signUp, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'demo-a'), new Device('emulator-5572', 'demo-b')]; const me = 'maya';
const clean = (d: Device) => { d.sh('settings put global sysui_demo_allowed 1'); for (const c of ['enter', 'clock -e hhmm 0930', 'battery -e level 100 -e plugged false', 'network -e wifi show -e level 4 -e mobile hide', 'notifications -e visible false', 'status -e location hide']) d.sh(`am broadcast -a com.android.systemui.demo -e command ${c} >/dev/null`); };
const say = async (d: Device, x: string) => { await d.type('message', x); await d.tap('Send'); await sleep(600); };
const open = (d: Device, who: string) => d.tap(new RegExp(`^${who}[.,]`), 30_000);
for (const d of [a, b]) for (const p of ['CAMERA', 'RECORD_AUDIO']) d.sh(`pm grant ${APP} android.permission.${p}`);
await signUp(a, me); await a.see(/quiet in here/);
const people: [string, string[], string | null][] = [['tara', ['Happy birthday!', 'Thank you for the book, I love it'], null], ['noah', ['Did you finish the maths sheet?'], 'Almost, two questions left'], ['sara', ['Tickets are booked'], 'You are the best'], ['leo', [], null]];
for (const [name, lines, reply] of people) {
  await signUp(b, name); await b.tap('Add someone'); await b.type('find', me); await b.tap('Find'); await b.tap('Send request'); await a.tap(`Accept ${name}`, 30_000); await open(b, me);
  for (const l of lines) await say(b, l);
  if (reply) { await open(a, name); await say(a, reply); a.sh('input keyevent 111'); await sleep(500); a.back(); await a.see('Add someone'); }
  console.log('joined', name);
}
for (const d of [a, b]) d.sh(`pm grant ${APP} android.permission.RECORD_AUDIO; pm grant ${APP} android.permission.CAMERA`);
await open(a, 'leo'); await say(b, 'Look at this sunrise'); b.sh('input keyevent 111');
const file = `/sdcard/Pictures/p${Date.now()}.jpg`; b.sh('rm -rf /sdcard/Pictures/* /sdcard/DCIM/*'); b.adb('push', process.argv[2]!, file); b.sh(`content call --uri content://media --method scan_file --arg ${file} >/dev/null 2>&1`); await sleep(1500);
await b.tap('Attach'); await b.tap(/^Photo or video/); await b.tap(/^Photo taken|^Photo,|Photo.*\d/, 30_000); await sleep(900); const done = b.find(/^(Done|Add.*)$/); if (done) await b.tap(done.text || done.desc); await a.see(/^Photo\. Open/, 60_000); console.log('photo sent');
await say(a, 'Wow, where is that?'); await say(b, 'The ridge above the village, 6 am'); b.sh('input keyevent 111'); await sleep(400); await b.voice(4000); await a.see(/^Play voice note/, 60_000); await say(a, 'I am coming with you next time'); a.sh('input keyevent 111'); await sleep(900);
{ const n = await a.still(/^They: the ridge/i); a.sh(`input tap ${n.x} ${n.y}; input tap ${n.x} ${n.y}`); } await sleep(1500);
clean(a); clean(b); await sleep(800); a.shot('chat'); b.shot('chat');
await a.tap('GIFs'); await a.see('Send GIF Hi!'); await sleep(900); a.shot('gifs'); a.back(); await sleep(700);
await a.tap('Voice call'); const end = await a.see('End call'); await b.see('Incoming voice call', 20_000); b.shot('ringing'); await b.tap('Answer'); await sleep(8500); a.shot('call'); a.sh(`input tap ${end.x} ${end.y}`); await a.see(/^Voice call, /, 30_000); console.log('call done');
await a.tap(/^Details for/); await a.tap(/Safety number|Verify/i); await a.see('Scan their code'); await sleep(900); a.shot('safety'); a.back(); await sleep(400); a.back(); await sleep(400); a.back(); await a.see('Add someone'); await sleep(900); a.shot('list');
b.kill(); b.launch(); await b.tap('Settings', 40_000); await b.tap(/^Light$/); await sleep(700); b.back(); await open(b, me); await sleep(1500); b.shot('light-chat');
for (const d of [a, b]) d.sh('am broadcast -a com.android.systemui.demo -e command exit >/dev/null'); console.log('ALL DONE');

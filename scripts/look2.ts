// Second half of look.ts: menus, dialogs, profile, settings, voice note, light theme, large text. Run after look.ts.
import { Device, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'look-a'), new Device('emulator-5572', 'look-b')]; const row = /^(maya|leo)_\w+\./;
for (const d of [a, b]) { d.kill(); d.launch(); } await a.see(row, 40_000); a.shot('list'); await a.tap(row); await b.tap(row, 40_000); await sleep(800); a.shot('chat-open');
await a.hold(/They: Yes/); await sleep(500); a.shot('hold'); a.back(); await sleep(500);
await a.hold(/They: Yes/); await a.tap('Reply'); await sleep(900); a.shot('replying'); await a.type('message', 'Great, see you there'); await a.tap('Send'); await sleep(800); a.back(); await sleep(500);
await b.voice(2500, () => b.shot('recording')); await a.see(/^Play voice note/, 40_000); await sleep(800); a.shot('voice');
await a.tap('Attach'); await sleep(500); a.shot('attach'); a.back(); await sleep(400);
await a.tap(/^Details for/); await sleep(700); a.shot('contact'); await a.tap(/^Disappearing/); await sleep(500); a.shot('timer'); a.back(); await sleep(300); await a.tap(/^Block/); await sleep(500); a.shot('block'); await a.tap('Cancel'); await a.tap(/^Safety number/); await a.see('safety'); await sleep(500); a.shot('verify'); a.back(); a.back(); await sleep(300); a.back();
await a.tap('Settings'); await sleep(600); a.shot('settings'); await a.tap('Light'); await sleep(700); a.shot('settings-light'); await a.tap(/^Storage/); await sleep(700); a.shot('storage'); a.back(); await sleep(400); a.back(); await a.see(row); await sleep(400); a.shot('list-light'); await a.tap(row); await sleep(1200); a.shot('chat-light');
a.sh('settings put system font_scale 1.6'); try { a.kill(); a.launch(); await a.see(row, 40_000); a.shot('big-list'); await a.tap(row); await sleep(1300); a.shot('big-chat'); a.back(); await a.tap('Settings'); await sleep(700); a.shot('big-settings'); await a.tap('Dark'); } finally { a.sh('settings put system font_scale 1.0'); }

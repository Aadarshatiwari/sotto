// Runs after e2e-relogin.ts, while both people are signed in: a document, app lock with a real PIN, and pictures of the light theme and large text.
import { writeFileSync } from 'node:fs';
import { APP, Device, sleep } from './device.ts';

const a = new Device('emulator-5570', 'a'), b = new Device('emulator-5572', 'b'); const t0 = Date.now(); const row = /^(ana|ben)_\w+\./; let passed = 0;
const ok = (what: string) => { passed++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${what}`); };
for (const d of [a, b]) { d.kill(); d.launch(); } await a.tap(row, 40_000); await b.tap(row, 40_000);

const name = `report${Date.now() % 100000}.txt`, body = 'DOCMARK' + Date.now(); writeFileSync('artifacts/' + name, body); a.adb('push', 'artifacts/' + name, '/sdcard/Download/' + name);
a.sh(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/${name} >/dev/null`);
await a.tap('Attach'); await a.tap('Document'); await sleep(2500);
if (!a.find(name)) { await a.tap('Show roots'); await sleep(600); await a.tap('Downloads'); await sleep(1200); }
await a.tap(name); await b.see(new RegExp(`^${name}, .*Open$`), 40_000); await b.tap(new RegExp(`^${name}, `)); await b.see(/Another app will get a copy/); b.back(); ok('document arrives, and opening it outside the app asks first');

const PIN = '1234'; b.sh(`locksettings set-pin ${PIN}`);
try {
  // The PIN screen belongs to Android and hides itself from inspection, so wait until Sotto is no longer in front.
  const pin = async () => { for (let i = 0; i < 20 && b.sh('dumpsys window | grep mCurrentFocus').includes(`${APP}/`); i++) await sleep(250); await sleep(900); b.sh(`input text ${PIN}`); await sleep(300); b.sh('input keyevent 66'); await sleep(1800); };
  b.kill(); b.launch(); await b.tap('Settings', 40_000); await b.tap(/^App lock/); await pin(); b.shot('lock-on');
  if (!b.find(/^App lock/)) await pin(); // turning it on locks at once and asks again
  b.kill(); b.launch(); await sleep(3500); if (b.find(row)) throw new Error('chats visible while locked'); await pin(); await b.see(row, 20_000); ok('a restart asks for the PIN before showing chats');
  b.kill(); b.launch(); await sleep(3500); b.back(); await b.see('Sotto is locked', 15_000); if (b.find(row)) throw new Error('chats visible while locked'); ok('refusing the PIN leaves the app locked');
  await b.tap('Unlock'); await pin(); await b.see(row, 20_000); await b.tap('Settings'); await b.tap(/^App lock/); await pin(); await b.see(/^App lock/); ok('unlock button works and the lock can be turned off');
} finally { b.sh(`locksettings clear --old ${PIN}`); }

b.kill(); b.launch(); await b.tap('Settings', 40_000); await b.tap(/^Appearance/); await b.see(/Light/); b.shot('light-settings'); b.back(); await b.see(row); b.shot('light-list'); await b.tap(row); await b.see('Attach'); await sleep(1200); b.shot('light-chat');
a.sh('settings put system font_scale 1.6'); try { a.kill(); a.launch(); await a.see(row, 40_000); a.shot('large-list'); await a.tap(row); await a.see('Attach'); await sleep(1200); a.shot('large-chat'); a.back(); await a.tap('Settings'); await sleep(800); a.shot('large-settings'); } finally { a.sh('settings put system font_scale 1.0'); }
ok('light theme and large text pictures taken'); console.log(`${passed} interface checks passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

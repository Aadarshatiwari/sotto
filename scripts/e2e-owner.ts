// The owner's Members screen and joining by invite. 5570 must be signed in as the owner (npm run owner -- <username>); 5572 signs up anew.
// It ends with joining open to everyone, as it began. Usage: node scripts/e2e-owner.ts [a username that is taken]
import { Device, mailCode, signUp, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'owner-a'), new Device('emulator-5572', 'owner-b')]; const n = Date.now() % 100000, one = `zoe_${n}`, two = `max_${n}`;
const t0 = Date.now(); let c = 0; const ok = (x: string) => { c++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${x}`); };
const people = async () => { a.kill(); a.launch(); await a.tap('Settings', 40_000); await a.tap(/^Members\. /); await a.see(/^Only invited people/); };
await signUp(b, one); await b.tap('Settings'); await b.see('Privacy'); await sleep(2500); if (b.find(/^Members\. /)) throw new Error('someone else sees the owner row'); ok('others do not see the Members row');
const rename = async (to: string) => { await b.tap(/^Change username/); await b.tap('dialog-text'); b.sh('input keyevent 123'); for (let i = 0; i < 24; i++) b.sh('input keyevent 67'); b.sh(`input text '${to}'`); await sleep(300); await b.tap('Save'); };
await rename((process.argv[2] ?? 'sotto_buddy')); await b.see('That username is taken'); await b.tap('OK'); await rename(`Prince${n}`); await b.see(`prince${n}`); b.shot('renamed'); await rename(one); await b.see(one); ok('a username can be changed, but not to one that is taken');
await people(); await a.see(new RegExp(`^${one}\\. Joined`)); a.shot('open'); ok('the owner sees the new person and the date');
await a.tap(/^Only invited people/); const code = /([A-Z0-9]{4}-[A-Z0-9]{4})/.exec((await a.see(/^Invite code\. /)).desc)![1]!; await sleep(500); a.shot('invited'); ok('turning on invites shows a code');
await b.reset(); const email = `${two}@example.test`, t = Date.now() - 2000; await b.see('email', 60_000); await b.type('email', email); await b.tap('Send code'); await b.see('code'); await b.type('code', await mailCode(email, t)); await b.tap('Continue');
await b.see('invite'); await b.type('invite', 'WRNG-WRNG'); b.sh('input keyevent 111'); await b.type('username', two); b.sh('input keyevent 111'); await sleep(400); await b.tap('Create account'); await b.see(/invite code isn’t right/); b.shot('wrong'); ok('a wrong code is refused');
await b.tap('invite'); b.sh('input keyevent 123'); for (let i = 0; i < 12; i++) b.sh('input keyevent 67'); b.sh(`input text '${code}'`); b.sh('input keyevent 111'); await sleep(400); await b.tap('Create account'); await b.see(/quiet in here/, 40_000); ok('the right code opens an account');
await people(); await a.tap(new RegExp(`^${two}\\. Joined`)); await a.see(`Remove ${two}?`); a.shot('remove'); await a.tap('Remove'); await a.gone(new RegExp(`^${two}\\. Joined`)); const now = (await a.see(/^Invite code\. /)).desc; if (now.includes(code)) throw new Error('the old code still works'); ok('removing someone also changes the code');
await b.see(/[Ss]ign(ed)? (in|out)/, 40_000); b.shot('removed'); ok('the removed person is signed out');
await a.tap(/^Only invited people/); await a.gone(/^Invite code\. /); if (/FATAL EXCEPTION/.test(a.sh('logcat -d') + b.sh('logcat -d'))) throw new Error('crash in the log'); console.log(`${c} checks passed`);

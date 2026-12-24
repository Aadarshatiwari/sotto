// Two emulators, the real app, the real local server. Usage: node scripts/e2e.ts [path-to.apk]
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { APP, Device, sleep } from './device.ts';

const apk = process.argv[2] ?? ''; const tag = randomBytes(3).toString('hex'); const [an, bn] = [`ana_${tag}`, `ben_${tag}`];
const a = new Device('emulator-5570', an), b = new Device('emulator-5572', bn);
const secret = 'MARKER' + randomBytes(6).toString('hex');
const t0 = Date.now(); let passed = 0;
const ok = (what: string) => { passed++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${what}`); };
const run = (...x: string[]) => new Promise<void>((r, j) => { const p = spawn('node', x, { stdio: 'inherit' }); p.on('exit', (c) => (c ? j(new Error('failed: ' + x.join(' '))) : r())); });
const send = async (d: Device, text: string) => { await d.type('message', text); await d.tap('Send'); };
const compose = (...x: string[]) => execFileSync('docker', ['compose', '--env-file', 'infra/.env', '-f', 'infra/compose.yaml', ...x], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

await Promise.all([run('scripts/e2e-signup.ts', a.serial, an, apk), run('scripts/e2e-signup.ts', b.serial, bn, apk)]); ok('both phones sign up with an emailed code');
await a.tap('Add someone'); await a.type('find', bn); a.sh('input keyevent 111'); await sleep(300); await a.tap('Find'); await a.tap('Send request');
await b.tap(`Accept ${an}`); await a.see(new RegExp(`^${bn}\\. Say hello`)); ok('contact request and approval');
await a.tap(new RegExp(`^${bn}\\.`)); await b.tap(new RegExp(`^${an}\\.`));
await send(a, secret); await b.see(new RegExp(`They: ${secret}`, 'i')); ok('encrypted text arrives');
await a.see(new RegExp(`You: ${secret}.*Read`, 'i')); ok('read state returns');
await send(b, 'reply'); await a.see(/They: reply/i); ok('reply arrives');

b.net(false); await sleep(1500); await send(a, 'while away'); await a.see(/You: while away.*Sent$/i); await send(b, 'typed offline'); await b.see(/You: typed offline.*Waiting to send/i); ok('offline: one message waits on the server, one on the phone');
b.kill(); b.launch(); await b.see(/You’re offline/, 40_000); await b.tap(new RegExp(`^${an}\\.`), 40_000); await b.see(new RegExp(secret)); ok('history opens after a restart with no internet');
b.net(true); await b.see(/They: while away/i, 60_000); await a.see(/They: typed offline/i, 60_000); ok('both arrive after reconnecting');

await a.tap(`Details for ${bn}`); await b.tap(`Details for ${an}`); await a.tap(/^Safety number/); await b.tap(/^Safety number/);
const num = async (d: Device) => (await d.see(/^Safety number \d{5}/)).desc; const [na, nb] = [await num(a), await num(b)];
if (na !== nb) throw new Error('safety numbers differ'); a.shot('safety'); ok('safety numbers match on both phones');
for (const d of [a, b]) { d.back(); await sleep(400); d.back(); await sleep(400); }
await a.hold(new RegExp(`You: ${secret}`, 'i')); await a.tap(/^Delete for both/); await b.gone(new RegExp(secret)); ok('delete for everyone');

const hidden = 'HIDDEN' + randomBytes(6).toString('hex'); b.kill(); await send(a, hidden); await a.see(new RegExp(`You: ${hidden}.*Sent$`, 'i')); await sleep(500);
const dump = compose('exec', '-T', 'postgres', 'pg_dump', '-U', 'sotto', 'sotto'); const logs = compose('logs', '--no-color', 'server');
if (!dump.includes('COPY public.envelopes')) throw new Error('dump is empty');
for (const x of [hidden, secret]) for (const f of [x, Buffer.from(x).toString('hex'), Buffer.from(x).toString('base64').slice(0, 20)]) if (dump.includes(f) || logs.includes(f)) throw new Error('plaintext on the server');
if (logs.includes(an) || logs.includes('example.test')) throw new Error('identity in server logs'); ok('server database and logs hold no plaintext');
b.launch(); await b.tap(new RegExp(`^${an}\\.`), 40_000); await b.see(new RegExp(hidden)); ok('the waiting message then arrives');

a.adb('root'); await sleep(2500); a.adb('wait-for-device');
const tar = a.raw('exec-out', `tar -c -C /data/data/${APP} . 2>/dev/null`);
if (tar.length < 100_000 || !tar.includes('messages.db') || !tar.includes('vault.db')) throw new Error('could not read app files');
for (const x of [hidden, 'yped offline', bn]) for (const f of [Buffer.from(x), Buffer.from(x, 'utf16le')]) if (tar.includes(f)) throw new Error(`"${x}" is readable on disk`);
if (tar.includes('SQLite format 3\0') && /\.\/(files\/SQLite|no_backup\/vault)\/[^\0]*\0+[^]{0,600}SQLite format 3/.test(tar.toString('latin1'))) throw new Error('an app database is not encrypted');
ok(`phone storage holds no plaintext (${(tar.length / 1048576).toFixed(0)} MB searched)`);
// adbd records this script's own typing commands; every other line counts.
const lc = (a.adb('logcat', '-d') + b.adb('logcat', '-d')).split('\n').filter((l) => !/ adbd +: adbd service requested/.test(l)).join('\n'); for (const x of [hidden, secret]) if (lc.includes(x)) throw new Error('plaintext in the phone log'); ok('phone logs hold no message text');
console.log(`${passed} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

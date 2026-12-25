// Runs after e2e-media.ts: files at rest, storage screen, reactions, replies, timers, a replaced phone, account deletion.
import { execFileSync } from 'node:child_process';
import { APP, Device, mailCode, sleep } from './device.ts';

const a = new Device('emulator-5570', 'a'), b = new Device('emulator-5572', 'b'); const t0 = Date.now(); let passed = 0; const row = /^(ana|ben)_\w+\./;
const ok = (what: string) => { passed++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${what}`); };
const sql = (q: string) => execFileSync('docker', ['compose', '--env-file', 'infra/.env', '-f', 'infra/compose.yaml', 'exec', '-T', 'postgres', 'psql', '-U', 'sotto', '-Atc', q], { encoding: 'utf8' }).trim();
const say = async (d: Device, x: string) => { await d.type('message', x); await d.tap('Send'); await d.see(new RegExp(`You: ${x}`, 'i')); };
a.kill(); a.launch(); await a.tap(row, 40_000); await a.see(/^(Photo|Video)/); await sleep(2500);
a.adb('root'); await sleep(1500); { const c = a.raw('exec-out', `tar -c -C /data/data/${APP} . 2>/dev/null`); for (const m of ['JFIF', 'ftypmp42', 'ftypisom', 'WEBPVP8']) { const i = c.indexOf(m); if (i >= 0) throw new Error('readable media while in use: ' + c.subarray(Math.max(0, i - 600), i).toString('latin1').replace(/[^\x20-\x7e]+/g, ' ').slice(-200)); } } ok('no readable media on disk while photos are on screen');
await sleep(3000); b.adb('root'); await sleep(2000); b.adb('wait-for-device'); b.kill(); b.launch(); await b.see(/^(ana|ben)_\w+\./, 40_000); await sleep(1000);
const left = b.sh(`cd /data/data/${APP}; find cache files -type f \\( -name "*.jpg" -o -name "*.mp4" -o -name "*.m4a" \\)`).trim(); if (left) throw new Error('decrypted files left behind: ' + left);
const enc = b.sh(`ls /data/data/${APP}/files/media | wc -l`).trim(); if (Number(enc) < 3) throw new Error('expected encrypted files, found ' + enc);
const tar = b.raw('exec-out', `tar -c -C /data/data/${APP} . 2>/dev/null`); for (const m of [Buffer.from('JFIF'), Buffer.from('ftypmp42'), Buffer.from('ftypisom')]) { const i = tar.indexOf(m); if (i >= 0) throw new Error('readable media on disk: ' + tar.subarray(Math.max(0, i - 600), i).toString('latin1').replace(/[^\x20-\x7e]+/g, ' ').slice(-200)); } ok('no readable media is left on the phone');
await b.tap('Settings'); await b.tap(/^Storage/); await b.tap(/in \d+ files/); await b.tap(/^CLEAR FILES$/i); await b.see('No files yet'); if (b.sh(`ls /data/data/${APP}/files/media | wc -l`).trim() !== '0') throw new Error('files remain'); ok('storage screen shows and clears files');
b.back(); await sleep(400); b.back(); await b.tap(row);
const n = Date.now() % 100000; await say(a, `q${n}`); await b.hold(new RegExp(`They: q${n}`, 'i')); await b.tap(/^React .*👍/u); await a.see(/^Reactions: 👍/u); ok('reaction arrives');
await b.hold(new RegExp(`They: q${n}`, 'i')); await b.tap(/^Reply/); await say(b, `r${n}`); await a.see(new RegExp(`They: r${n}`, 'i')); if (a.nodes().filter((x) => x.text === `q${n}`).length + a.nodes().filter((x) => x.desc.includes(`q${n}`)).length < 1) throw new Error('quote missing'); a.shot('chat'); ok('reply arrives');
await a.tap(/^Details for/); await a.tap(/^Disappearing messages/); await a.tap(/^1 HOUR$/i); await sleep(500); a.back(); await b.see(/They set messages to disappear after 1 hour/); ok('timer setting reaches the other phone');

// Ben gets a new phone: same email, new keys.
const [an, bn] = sql("SELECT username FROM accounts WHERE username ~ '^(ana|ben)_' ORDER BY created_at DESC LIMIT 2").split('\n').sort() as [string, string]; await b.reset(); const t = Date.now() - 2000;
await b.see('email', 40_000); await b.type('email', `${bn}@example.test`); await b.tap('Send code'); await b.see('code'); await b.type('code', await mailCode(`${bn}@example.test`, t)); await b.tap('Continue'); await b.see(/^Welcome back/); await b.tap('Use this phone'); await b.see(new RegExp(`^${an}\\.`), 40_000); ok('same account signs in on a new phone');
await say(a, `held${n}`); await a.see(/security key changed\. Sending is paused/, 30_000); await sleep(1500); if (Number(sql(`SELECT count(*) FROM envelopes e JOIN devices d ON d.id = e.recipient_device JOIN accounts x ON x.id = d.account_id WHERE x.username = '${bn}'`)) !== 0) throw new Error('sent despite the changed key'); a.shot('keychange'); ok('changed key is flagged and nothing is sent');
await a.tap('Review'); await a.see(/security key changed\. Usually/); a.sh('input swipe 500 1900 500 500 200'); await a.tap('Continue without checking'); await a.tap(/^CONTINUE$/i); await b.tap(new RegExp(`^${an}\\.`)); await b.see(new RegExp(`They: held${n}`, 'i'), 40_000); ok('after review the message is delivered to the new phone');

await b.tap(/^Details for/); b.back(); await sleep(300); b.back(); await b.tap('Settings'); await sleep(500); b.sh('input swipe 500 1900 500 300 200'); await b.tap('Delete account'); await b.tap(/^DELETE$/i); await b.see('email', 40_000);
if (Number(sql(`SELECT count(*) FROM accounts WHERE username = '${bn}'`)) !== 0 || Number(sql('SELECT count(*) FROM storage_deletions')) !== 0) throw new Error('account data remains');
b.adb('root'); await sleep(1500); const files = b.sh(`cd /data/data/${APP}; find files/media files/SQLite no_backup/vault -type f 2>/dev/null || true`).trim(); if (files) throw new Error('left on phone: ' + files); ok('account deletion clears the server and the phone');

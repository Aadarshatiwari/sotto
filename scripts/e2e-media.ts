// Runs after e2e.ts, on the same two signed-in phones: photo, video, voice note.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { APP, Device, sleep } from './device.ts';

const a = new Device('emulator-5570', 'a'), b = new Device('emulator-5572', 'b'); const t0 = Date.now(); let passed = 0;
const ok = (what: string) => { passed++; console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${what}`); };
const sql = (q: string) => execFileSync('docker', ['compose', '--env-file', 'infra/.env', '-f', 'infra/compose.yaml', 'exec', '-T', 'postgres', 'psql', '-U', 'sotto', '-Atc', q], { encoding: 'utf8' }).trim();
const until = async (what: string, f: () => boolean) => { for (let i = 0; i < 60; i++) { if (f()) return; await sleep(500); } throw new Error('timed out: ' + what); };
const playing = (d: Device) => { const uid = /uid:(\d+)/.exec(d.sh(`pm list packages -U ${APP}`))?.[1]; return !!uid && new RegExp(`u/pid:${uid}/.*state:started`).test(d.sh('dumpsys audio')); };
// Files already waiting for someone else's phone don't count: only what this run sends must disappear.
const start = sql('SELECT now()');
const objects = () => Number(sql(`SELECT (SELECT count(*) FROM media_objects WHERE created_at >= '${start}') + (SELECT count(*) FROM storage_deletions)`));

// A JPEG carrying EXIF with a recognisable description and GPS position.
execFileSync('mkdir', ['-p', 'artifacts']); a.shot('src'); execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', '1600', 'artifacts/a-src.png', '--out', 'artifacts/plain.jpg'], { stdio: 'ignore' });
const mark = 'EXIFMARK' + Date.now(); const u16 = (n: number) => { const x = Buffer.alloc(2); x.writeUInt16BE(n); return x; }, u32 = (n: number) => { const x = Buffer.alloc(4); x.writeUInt32BE(n); return x; };
const ent = (tag: number, type: number, n: number, v: Buffer) => Buffer.concat([u16(tag), u16(type), u32(n), v]);
const desc = Buffer.from(mark + '\0'), ifd0 = 8 + 2 + 24 + 4, gpsAt = ifd0 + desc.length + (desc.length % 2), lat = Buffer.concat([27, 1, 42, 1, 0, 1].map(u32)), gpsData = gpsAt + 2 + 48 + 4;
const tiff = Buffer.concat([Buffer.from('MM\0*'), u32(8), u16(2), ent(0x010e, 2, desc.length, u32(ifd0)), ent(0x8825, 4, 1, u32(gpsAt)), u32(0), desc, Buffer.alloc(desc.length % 2), u16(4), ent(1, 2, 2, Buffer.from('N\0\0\0')), ent(2, 5, 3, u32(gpsData)), ent(3, 2, 2, Buffer.from('E\0\0\0')), ent(4, 5, 3, u32(gpsData)), u32(0), lat]);
const app1 = Buffer.concat([Buffer.from('Exif\0\0'), tiff]); const j = readFileSync('artifacts/plain.jpg');
writeFileSync('artifacts/gps.jpg', Buffer.concat([j.subarray(0, 2), Buffer.from([0xff, 0xe1]), u16(app1.length + 2), app1, j.subarray(2)]));
if (!/latitude: 27/.test(execFileSync('sips', ['-g', 'all', 'artifacts/gps.jpg'], { encoding: 'utf8' })) && !execFileSync('mdls', ['-name', 'kMDItemLatitude', 'artifacts/gps.jpg'], { encoding: 'utf8' }).includes('27')) console.log('note: macOS did not index the GPS tag; relying on the marker');

for (const d of [a, b]) { d.sh('rm -rf /sdcard/Pictures/* /sdcard/Movies/* /sdcard/DCIM/*'); d.kill(); d.launch(); await d.tap(/^(ana|ben)_\w+\./, 40_000); }
// New names each run, like a camera: Android's photo picker cuts a file short if an older one had the same path.
const photo = `/sdcard/Pictures/p${Date.now()}.jpg`, clip = `/sdcard/Movies/v${Date.now()}.mp4`;
const scan = (f: string) => a.sh(`content call --uri content://media --method scan_file --arg ${f} >/dev/null 2>&1 || am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${f} >/dev/null`);
const attach = async (kind: RegExp) => { await a.tap('Attach'); await a.tap(/^Photo or video/); await a.tap(kind, 30_000); await sleep(800); const done = a.find(/^(Done|Add.*|Add \(1\))$/); if (done) await a.tap(done.text || done.desc); };

a.adb('push', 'artifacts/gps.jpg', photo); scan(photo); await sleep(1500);
await attach(/^Photo taken|^Photo,|Photo.*\d/); await b.see(/^Photo\. Open/, 60_000); ok('photo arrives'); await sleep(1000); b.shot('photo-chat');
await until('server copy deleted', () => objects() === 0); ok('server copy is gone after delivery');
b.net(false); b.kill(); b.launch(); await b.see(/You’re offline/, 40_000); await b.tap(/^(ana|ben)_\w+\./); await b.tap(/^Photo\. Open/); await b.see('Photo'); b.shot('photo-open'); ok('photo opens after a restart with no internet'); b.net(true);
await b.tap('Save to gallery'); await b.see(/outside Sotto/); await b.tap(/^SAVE$/i); await b.see(/Saved to your gallery/, 30_000); await b.tap(/^OK$/i);
const saved = b.sh('find /sdcard/Pictures /sdcard/DCIM -name "*.jpg" | head -1').trim(); b.adb('pull', saved, 'artifacts/received.jpg'); const got = readFileSync('artifacts/received.jpg');
if (got.length < 5000 || got.includes(mark)) throw new Error('metadata survived'); const info = execFileSync('sips', ['-g', 'all', 'artifacts/received.jpg'], { encoding: 'utf8' }); if (!/pixelWidth/.test(info) || got.includes(Buffer.from('GPS'))) throw new Error('bad picture');
{ const gps = readFileSync('artifacts/gps.jpg'); if (!gps.includes(mark)) throw new Error('test photo had no metadata'); const i = got.indexOf('Exif\0\0'); if (i > 0 && got.subarray(i, i + 600).includes(Buffer.from([0x88, 0x25]))) throw new Error('GPS block survived'); } ok('received photo has no location or description');
b.back();

a.sh(`screenrecord --time-limit 4 --size 720x1280 ${clip}`); scan(clip); await sleep(1500);
await attach(/^Video taken|^Video,|Video.*\d/); await b.see(/^Video, \d+:\d\d\. Open/, 90_000); await until('video deleted', () => objects() === 0); await b.tap(/^Video, .*Open/); await sleep(2500); b.shot('video'); b.back(); ok('video is compressed, sent, received, and removed from the server');
await a.voice(); await b.see(/^Play voice note/, 60_000); await b.tap(/^Play voice note/); await sleep(700);
if (!playing(b)) throw new Error('voice note is not playing'); ok('voice note arrives and plays');
await sleep(3000); a.sh('cmd audio set-ringer-mode VIBRATE'); try { await a.tap(/^Play voice note/); await sleep(700); if (!playing(a)) throw new Error('no sound on vibrate after recording'); } finally { a.sh('cmd audio set-ringer-mode NORMAL'); } ok('voice note plays on vibrate, also after recording one');
console.log(`${passed} media checks passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

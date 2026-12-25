// Cuts an Android app file into parts for the forwarder in infra/home/front. Usage: node scripts/split-app.ts <file.apk> <version> <public folder>
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const [file, version, dir] = process.argv.slice(2); if (!file || !dir || !/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Usage: split-app.ts <file.apk> <version> <public folder>');
const all = readFileSync(file), part = 24 << 20, out = `${dir}/app`; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
for (let i = 0; i * part < all.length; i++) writeFileSync(`${out}/${version}.${i}`, all.subarray(i * part, (i + 1) * part));
writeFileSync(`${out}/app.json`, JSON.stringify({ version, size: all.length, part, etag: `"${createHash('sha256').update(all).digest('hex').slice(0, 32)}"` }));

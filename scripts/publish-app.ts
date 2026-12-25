// Puts an Android app file into the storage of the home setup, for https://<address>/download. Usage: node scripts/publish-app.ts <file.apk> <version>
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { Storage } from '../apps/server/src/storage.ts';

const [file, version] = process.argv.slice(2); if (!file || !/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Usage: publish-app.ts <file.apk> <version>');
const env = 'infra/home/.env', text = readFileSync(env, 'utf8');
const v = (k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(text)?.[1] ?? '';
const st = new Storage({ S3_ENDPOINT: v('B2_ENDPOINT'), S3_PUBLIC_ENDPOINT: v('B2_ENDPOINT'), S3_REGION: v('B2_REGION'), S3_BUCKET: v('B2_BUCKET'), S3_ACCESS_KEY: v('B2_KEY_ID'), S3_SECRET_KEY: v('B2_KEY'), S3_VERSIONED: '1' } as ConstructorParameters<typeof Storage>[0]);
const key = `app/sotto-${version}.apk`, size = statSync(file).size, PART = 8 << 20, id = await st.begin(key), parts: { n: number; etag: string }[] = [], fd = openSync(file, 'r');
for (let n = 1, at = 0; at < size; n++, at += PART) {
  const body = Buffer.alloc(Math.min(PART, size - at)); readSync(fd, body, 0, body.length, at);
  for (let tries = 1; ; tries++) {
    try { const r = await fetch(await st.partUrl(key, id, n), { method: 'PUT', body }); if (!r.ok) throw new Error(`storage answered ${r.status}`); parts.push({ n, etag: r.headers.get('etag')! }); break; }
    catch (e) { if (tries === 4) { await st.remove(key, id); throw e; } }
  }
}
closeSync(fd); if ((await st.complete(key, id, parts)) !== size) throw new Error('wrong size after the upload');
writeFileSync(env, text.replace(/^APP_FILE=.*\n?/m, '').replace(/\n?$/, '\n') + `APP_FILE=${key}\n`, { mode: 0o600 });
console.log(`Uploaded ${key}, ${size} bytes. Start the server again to use it: bash infra/home/setup.sh`);

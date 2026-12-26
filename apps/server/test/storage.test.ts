import { ListObjectVersionsCommand, PutBucketVersioningCommand, S3Client } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Storage } from '../src/storage.ts';
import { world, type World } from './harness.ts';

let w: World; beforeAll(async () => { w = await world(); }); afterAll(() => w.close());

test('storage that keeps old versions: a deleted file leaves no copy behind', async () => {
  const c = w.config, s3 = new S3Client({ region: c.S3_REGION, endpoint: c.S3_ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: c.S3_ACCESS_KEY, secretAccessKey: c.S3_SECRET_KEY } });
  await s3.send(new PutBucketVersioningCommand({ Bucket: c.S3_BUCKET, VersioningConfiguration: { Status: 'Enabled' } }));
  const left = async (key: string) => { const r = await s3.send(new ListObjectVersionsCommand({ Bucket: c.S3_BUCKET, Prefix: key })); return [(r.Versions ?? []).length, (r.DeleteMarkers ?? []).length]; };
  const put = async (st: Storage, key: string) => { const id = await st.begin(key); const r = await fetch(await st.partUrl(key, id, 1), { method: 'PUT', body: 'locked' }); await st.complete(key, id, [{ n: 1, etag: r.headers.get('etag')! }]); };
  const plain = new Storage(c); await put(plain, 'one'); await plain.remove('one', null); expect((await left('one'))[0]).toBe(1); // what would go wrong
  const st = new Storage({ ...c, S3_VERSIONED: '1' }); await put(st, 'two'); await put(st, 'two'); await put(st, 'two-b'); expect((await left('two'))[0]).toBe(3);
  await st.remove('two', null); expect(await left('two')).toEqual([1, 0]); expect(await st.size('two-b')).toBe(6); // only the file with a similar name stays
  await st.remove('two', null); await st.remove('two-b', null); expect(await left('two')).toEqual([0, 0]); // again does no harm
  await st.remove('one', null); expect(await left('one')).toEqual([0, 0]);
});
test('the app download is a short-lived link to one file, and is off by default', async () => {
  expect((await fetch(w.url + '/download', { redirect: 'manual' })).status).toBe(404);
  const shared = await fetch(w.url + '/?fbclid=abc', { redirect: 'manual' });
  expect([shared.status, shared.headers.get('location')]).toEqual([302, '/']);
  expect((await fetch(w.url + '/', { redirect: 'manual' })).status).toBe(404);
  const st = new Storage(w.config), id = await st.begin('app/test.apk'); const p = await fetch(await st.partUrl('app/test.apk', id, 1), { method: 'PUT', body: 'the app' }); await st.complete('app/test.apk', id, [{ n: 1, etag: p.headers.get('etag')! }]);
  const r = await fetch(await st.appUrl('app/test.apk')); expect(await r.text()).toBe('the app');
  expect(r.headers.get('content-disposition')).toContain('sotto.apk'); expect(r.headers.get('content-type')).toBe('application/vnd.android.package-archive');
});

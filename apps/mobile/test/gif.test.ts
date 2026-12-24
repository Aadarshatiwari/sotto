import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { cleanGif } from '../src/core/gif.ts';

const dir = new URL('../assets/gifs/', import.meta.url); const hi = new Uint8Array(readFileSync(new URL('hi.gif', dir)));
const has = (b: Uint8Array, s: string) => Buffer.from(b).includes(s);
const ext = (label: number, ...blocks: string[]) => Buffer.concat([Buffer.from([0x21, label]), ...blocks.flatMap((x) => [Buffer.from([x.length]), Buffer.from(x)]), Buffer.from([0])]);
test('hidden text is removed from a GIF and the picture data is unchanged', () => {
  const clean = cleanGif(hi).data; const at = 13 + (hi[10]! & 0x80 ? 3 * 2 ** ((hi[10]! & 7) + 1) : 0);
  const dirty = Buffer.concat([hi.subarray(0, at), ext(0xfe, 'GPS 27.7 85.3 HOME'), ext(0xff, 'XMP DataXMP', 'SECRETNAME'), hi.subarray(at), Buffer.from('TRAILINGSECRET')]);
  const r = cleanGif(dirty); for (const s of ['GPS 27', 'SECRETNAME', 'TRAILINGSECRET']) { expect(has(dirty, s)).toBe(true); expect(has(r.data, s)).toBe(false); }
  expect(Buffer.from(r.data).equals(Buffer.from(clean))).toBe(true); expect(has(r.data, 'NETSCAPE2.0')).toBe(true); expect([r.width, r.height]).toEqual([240, 240]);
});
test('every built-in GIF is accepted, broken files are refused', () => {
  for (const f of readdirSync(dir)) expect(cleanGif(new Uint8Array(readFileSync(new URL(f, dir)))).width).toBe(240);
  for (const b of [new Uint8Array(), new TextEncoder().encode('GIF89a and then nothing useful'), hi.subarray(0, 200), hi.subarray(0, 5000)]) expect(() => cleanGif(b)).toThrow();
});

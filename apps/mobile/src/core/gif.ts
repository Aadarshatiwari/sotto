/** Keeps only what is needed to show a GIF. Comments, XMP and other app data can hold names or places, so they are left out. */
export function cleanGif(b: Uint8Array): { data: Uint8Array; width: number; height: number } {
  const bad = () => new Error('not a gif'); const str = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 14 || !/^GIF8[79]a$/.test(str(0, 6))) throw bad();
  const width = b[6]! | (b[7]! << 8), height = b[8]! | (b[9]! << 8); if (!width || !height || width > 5000 || height > 5000) throw bad();
  const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Position after a run of length-prefixed blocks. */
  const skip = (i: number) => { for (;;) { const n = b[i]; if (n === undefined) throw bad(); i += n + 1; if (!n) return i; } };
  let i = 13 + table(b[10]!), frames = 0; if (i > b.length) throw bad();
  const keep: [number, number][] = [[0, i]];
  for (;;) {
    const start = i, kind = b[i];
    if (kind === 0x3b || kind === undefined) break; // the end; anything after it is dropped
    if (kind === 0x2c) { if (i + 10 > b.length) throw bad(); i = skip(i + 11 + table(b[i + 9]!)); keep.push([start, i]); frames++; }
    else if (kind === 0x21) { const label = b[i + 1]; const loop = label === 0xff && b[i + 2] === 11 && /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(str(i + 3, 11)); i = skip(i + 2); if (label === 0xf9 || loop) keep.push([start, i]); }
    else throw bad();
  }
  if (!frames) throw bad();
  const data = new Uint8Array(keep.reduce((n, [s, e]) => n + e - s, 1)); let at = 0;
  for (const [s, e] of keep) { data.set(b.subarray(s, e), at); at += e - s; }
  data[at] = 0x3b; return { data, width, height };
}

// An address without the owner's own domain in it: passes everything on to the Sotto server. ORIGIN and FRONT_SECRET are set as secrets.
// Messages stay encrypted between the phones; this sees what Cloudflare's tunnel sees anyway.
// It also hands out the Android app, stored next to it in parts because one file may have at most 25 MB (scripts/split-app.ts).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/download' && (request.method === 'GET' || request.method === 'HEAD')) return download(request, env, url);
    const to = new URL(url.pathname + url.search, env.ORIGIN), headers = new Headers(request.headers);
    headers.set('x-sotto-front', env.FRONT_SECRET);
    headers.set('x-sotto-client', request.headers.get('cf-connecting-ip') ?? '');
    return fetch(new Request(to, { method: request.method, headers, body: request.body, redirect: 'manual' }));
  },
};

async function download(request, env, url) {
  const file = (name) => env.ASSETS.fetch(new URL('/app/' + name, url.origin));
  const { version, size, part, etag } = await (await file('app.json')).json();
  let from = 0, to = size - 1, status = 200;
  // A phone that lost its connection asks for the rest. Only the same file may be continued.
  const r = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? ''), same = request.headers.get('if-range');
  if (r && (!same || same === etag)) {
    from = Number(r[1]); if (r[2]) to = Math.min(to, Number(r[2]));
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    status = 206;
  }
  const headers = { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': `attachment; filename="sotto-${version}.apk"`, 'accept-ranges': 'bytes', etag, 'cache-control': 'no-store, no-transform', ...(status === 206 ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) };
  if (request.method === 'HEAD') return new Response(null, { headers: { ...headers, 'content-length': String(size) } });
  const { readable, writable } = new FixedLengthStream(to - from + 1);
  (async () => {
    for (let i = Math.floor(from / part); i * part <= to; i++) {
      const body = (await file(`${version}.${i}`)).body, a = Math.max(from - i * part, 0), b = Math.min(to - i * part + 1, part);
      if (a === 0 && b >= Math.min(part, size - i * part)) { await body.pipeTo(writable, { preventClose: true }); continue; }
      let at = 0; const w = writable.getWriter();
      for await (const c of body) { const s = Math.max(a - at, 0), e = Math.min(b - at, c.length); if (e > s) await w.write(c.subarray(s, e)); at += c.length; if (at >= b) break; }
      w.releaseLock();
    }
    await writable.close();
  })().catch((e) => writable.abort(e).catch(() => {}));
  return new Response(readable, { status, headers });
}

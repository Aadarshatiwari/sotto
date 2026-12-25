// An address without the owner's own domain in it: passes everything on to the Sotto server. ORIGIN and FRONT_SECRET are set as secrets.
// Messages stay encrypted between the phones; this sees what Cloudflare's tunnel sees anyway.
export default {
  async fetch(request, env) {
    const url = new URL(request.url), to = new URL(url.pathname + url.search, env.ORIGIN), headers = new Headers(request.headers);
    headers.set('x-sotto-front', env.FRONT_SECRET);
    headers.set('x-sotto-client', request.headers.get('cf-connecting-ip') ?? '');
    return fetch(new Request(to, { method: request.method, headers, body: request.body, redirect: 'manual' }));
  },
};

// The website and app download on the owner's own domain. It never forwards to the Sotto server: the routes in wrangler.toml cover only the website's paths.
import front from './worker.js';
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') { url.protocol = 'https:'; return Response.redirect(url.href, 301); }
    if (url.pathname === '/download' && (request.method === 'GET' || request.method === 'HEAD')) return front.fetch(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};

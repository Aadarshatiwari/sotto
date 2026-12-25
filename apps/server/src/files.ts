import { request, type IncomingMessage } from 'node:http';
import * as P from '@sotto/protocol';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Config } from './config.ts';

/**
 * Passes encrypted files between phones and a storage that only this server can reach (FILES_THROUGH_SERVER=1).
 * The storage itself checks the signature in each link, so this opens nothing without a link made by storage.ts.
 */
export function passFiles(app: FastifyInstance, c: Config, limits: object): void {
  const host = new URL(c.S3_PUBLIC_ENDPOINT).host, to = new URL(c.S3_ENDPOINT);
  const signed = async (req: FastifyRequest) => {
    // Checked before the body is read. The name is the random one from app.ts, so nothing else in the storage can be addressed.
    if (!/^[0-9a-f]{48}$/.test((req.params as { key: string }).key) || !(req.query as Record<string, unknown>)['X-Amz-Signature'])
      throw Object.assign(new Error('not a signed link'), { statusCode: 403 });
  };
  const pass = (req: FastifyRequest, body?: Buffer) => new Promise<IncomingMessage>((ok, no) => {
    // The signature covers the public host name.
    const headers: Record<string, string | number> = { host };
    if (req.headers.range) headers.range = req.headers.range;
    if (body) headers['content-length'] = body.length;
    const r = request({ hostname: to.hostname, port: to.port || 80, method: req.method, path: req.raw.url, headers, timeout: 30_000 }, ok);
    r.on('timeout', () => r.destroy(new Error('storage timeout'))); r.on('error', no); r.end(body);
  });
  void app.register(async (a) => {
    a.removeAllContentTypeParsers();
    a.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    const url = `/${c.S3_BUCKET}/:key`;
    a.route({
      method: ['GET', 'PUT'], url, exposeHeadRoute: false, bodyLimit: P.LIMITS.partBytes, config: limits, onRequest: signed,
      handler: async (req, reply) => {
        const r = await pass(req, req.method === 'PUT' ? (req.body as Buffer | undefined) ?? Buffer.alloc(0) : undefined);
        for (const h of ['etag', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[h]) reply.header(h, r.headers[h]);
        return reply.code(r.statusCode ?? 502).type('application/octet-stream').send(r);
      },
    });
  });
}

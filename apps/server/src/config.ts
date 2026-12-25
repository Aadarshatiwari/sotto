import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.string().min(1),
  S3_ENDPOINT: z.url(),
  S3_PUBLIC_ENDPOINT: z.url(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(16),
  S3_BUCKET: z.string().min(3),
  /** Name of the Android app file in the storage. When set, /download leads to it. */
  APP_FILE: z.string().default(''),
  /** 1 for storage that keeps old versions: deleting then removes each of them. */
  S3_VERSIONED: z.enum(['0', '1']).default('0'),
  /** 1 when phones cannot reach the storage directly: encrypted files then pass through this server. S3_PUBLIC_ENDPOINT is its own address. */
  FILES_THROUGH_SERVER: z.enum(['0', '1']).default('0'),
  SMTP_URL: z.string().min(1),
  MAIL_FROM: z.string().default('no-reply@localhost'),
  EMAIL_PEPPER: z.string().min(32),
  /** Relay for calls between phones that cannot reach each other. Comma-separated turn: or turns: addresses. */
  TURN_URLS: z.string().default(''),
  TURN_SECRET: z.string().default(''),
  /** For a hosted relay with one fixed account instead of a shared secret. */
  TURN_USERNAME: z.string().default(''),
  TURN_PASSWORD: z.string().default(''),
  /** Cloudflare's relay, used instead when set. */
  CF_TURN_KEY_ID: z.string().regex(/^[0-9a-f]*$/).default(''),
  CF_TURN_TOKEN: z.string().default(''),
  FCM_SERVICE_ACCOUNT_JSON: z.string().default(''),
  /** Number of trusted reverse proxies in front of the server. */
  /** Shared with the forwarder in infra/home/front, if that is used. */
  FRONT_SECRET: z.string().refine((s) => !s || s.length >= 32, 'at least 32 characters').default(''),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_SCALE: z.coerce.number().positive().default(1),
});
export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  // Report names only: values may be secrets.
  if (!parsed.success) throw new Error('Invalid configuration: ' + parsed.error.issues.map((i) => i.path.join('.')).join(', '));
  const c = parsed.data;
  if (c.TURN_USERNAME && !c.TURN_PASSWORD) throw new Error('TURN_PASSWORD is missing');
  if (c.TURN_URLS && !c.TURN_USERNAME && c.TURN_SECRET.length < 32) throw new Error('TURN_SECRET must have at least 32 characters');
  if (c.CF_TURN_KEY_ID && c.CF_TURN_TOKEN.length < 32) throw new Error('CF_TURN_TOKEN is missing');
  if (c.NODE_ENV === 'production') {
    if (!c.S3_PUBLIC_ENDPOINT.startsWith('https://')) throw new Error('S3_PUBLIC_ENDPOINT must use https in production');
    if (c.TRUST_PROXY_HOPS < 1) throw new Error('Production must run behind a TLS proxy: set TRUST_PROXY_HOPS');
    if (c.RATE_LIMIT_SCALE !== 1) throw new Error('RATE_LIMIT_SCALE is for tests only');
  }
  return c;
}

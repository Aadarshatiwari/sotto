import nodemailer from 'nodemailer';
import { buildApp } from './app.ts';
import { cleanup } from './cleanup.ts';
import { loadConfig } from './config.ts';
import { createDb, migrate } from './db.ts';
import { createPush } from './push.ts';
import { Storage } from './storage.ts';

const config = loadConfig();
const db = createDb(config.DATABASE_URL);
await migrate(db);
const storage = new Storage(config);
await storage.init();
const smtp = nodemailer.createTransport(config.SMTP_URL, { requireTLS: config.NODE_ENV === 'production' } as never);
const push = createPush(config.FCM_SERVICE_ACCOUNT_JSON);
const app = await buildApp({
  config, db, storage, push,
  mail: async (to, code) => {
    await smtp.sendMail({ from: config.MAIL_FROM, to, subject: 'Your sign-in code', text: `Your code is ${code}. It expires in 10 minutes. If you did not ask for it, ignore this email.` });
  },
});
db.on('error', () => app.log.error({ event: 'db_connection_error' }));
const sweep = () => cleanup(db, storage).then((r) => app.log.info({ event: 'cleanup', ...r }), () => app.log.error({ event: 'cleanup_failed' }));
await sweep();
const timer = setInterval(sweep, 10 * 60_000);
await app.listen({ host: '0.0.0.0', port: config.PORT });
app.log.info({ event: 'started', push: push.enabled });
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, async () => { clearInterval(timer); await app.close(); await db.end(); process.exit(0); });

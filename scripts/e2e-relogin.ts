// Runs after e2e-media.ts: the server session expires, and the same person signs back in without losing anything.
import { execFileSync } from 'node:child_process';
import { Device, mailCode, sleep } from './device.ts';

const a = new Device('emulator-5570', 'a'), b = new Device('emulator-5572', 'b'); const t0 = Date.now(); const row = /^(ana|ben)_\w+\./;
const ok = (what: string) => console.log(`PASS ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${what}`);
const sql = (q: string) => execFileSync('docker', ['compose', '--env-file', 'infra/.env', '-f', 'infra/compose.yaml', 'exec', '-T', 'postgres', 'psql', '-U', 'sotto', '-Atc', q], { encoding: 'utf8' }).trim();
const bn = sql("SELECT username FROM accounts WHERE username LIKE 'ben%' ORDER BY created_at DESC LIMIT 1"); const n = Date.now() % 100000;
sql(`DELETE FROM sessions s USING devices d, accounts x WHERE s.device_id = d.id AND d.account_id = x.id AND x.username = '${bn}'`);
b.kill(); b.launch(); a.kill(); a.launch(); await b.see(/^This phone was signed out/, 40_000); await b.see(row); ok('an expired session is explained and history stays readable');
await b.tap('Sign in again'); const t = Date.now() - 2000; await b.see('email'); await b.type('email', `${bn}@example.test`); await b.tap('Send code'); await b.see('code'); await b.type('code', await mailCode(`${bn}@example.test`, t)); await b.tap('Continue');
await b.tap(row, 40_000); await b.see(/^(They|You): |^Photo|^Video|voice note/); await b.type('message', `back${n}`); await b.tap('Send'); await a.tap(row, 40_000); await a.see(new RegExp(`They: back${n}`, 'i'), 40_000); await sleep(500);
if (a.find(/security key changed/)) throw new Error('signing in again changed the identity'); ok('signing in again keeps history and identity, and messages flow');

// Deletes the accounts that the device tests made: those whose email is <username>@example.test. Real people are never matched. "--list" only shows them.
import { execFileSync } from 'node:child_process'; import { createHmac } from 'node:crypto'; import { readFileSync } from 'node:fs';
const KEEP = ['sotto_buddy', 'sotto_friend'];
const pepper = /^EMAIL_PEPPER=(.+)$/m.exec(readFileSync(new URL('../infra/.env', import.meta.url), 'utf8'))![1]!;
const sql = (q: string) => execFileSync('docker', ['exec', '-i', 'sotto-postgres-1', 'psql', '-U', 'sotto', '-d', 'sotto', '-v', 'ON_ERROR_STOP=1', '-qAt'], { encoding: 'utf8', input: q }).trim();
const all = sql("SELECT username || ' ' || encode(email_hmac, 'hex') FROM accounts ORDER BY created_at").split('\n').map((l) => l.split(' ') as [string, string]);
const test = all.filter(([n, h]) => !KEEP.includes(n) && h === createHmac('sha256', pepper).update(`${n}@example.test`).digest('hex')).map(([n]) => n);
console.log(`${test.length} test accounts: ${test.join(' ')}`); console.log(`staying: ${all.map(([n]) => n).filter((n) => !test.includes(n)).join(' ')}`);
if (!process.argv.includes('--list') && test.length) { sql(`DELETE FROM accounts WHERE username IN (${test.map((n) => `'${n}'`).join(',')})`); console.log('deleted'); }

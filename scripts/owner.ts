// Makes one account the owner of this server, who sees who joined and decides who can. Usage: npm run owner -- <username>
import { execFileSync } from 'node:child_process';
const name = process.argv[2] ?? ''; if (!/^[a-z][a-z0-9_]{2,23}$/.test(name)) throw new Error('usage: npm run owner -- <username>');
const out = execFileSync('docker', ['exec', '-i', 'sotto-postgres-1', 'psql', '-U', 'sotto', '-d', 'sotto', '-v', 'ON_ERROR_STOP=1', '-qAt'], { encoding: 'utf8', input: `BEGIN; UPDATE accounts SET owner = false WHERE owner AND EXISTS (SELECT 1 FROM accounts WHERE username = '${name}'); UPDATE accounts SET owner = true WHERE username = '${name}' RETURNING username; COMMIT;` }).trim();
if (out !== name) throw new Error(`no account called ${name}; nothing was changed`); console.log(`${name} is now the owner.`);

// Creates infra/.env from the example with fresh random secrets. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../infra/.env', import.meta.url);
if (!existsSync(target)) {
  const example = readFileSync(new URL('../infra/.env.example', import.meta.url), 'utf8');
  writeFileSync(target, example.replace(/__RANDOM__/g, () => randomBytes(32).toString('hex')), { mode: 0o600 });
  console.log('Created infra/.env with random local secrets.');
}

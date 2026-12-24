// Creates infra/.env from the example with fresh random secrets. An existing file keeps its values and only gains names that are new.
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../infra/.env', import.meta.url);
const random = (s: string) => s.replace(/__RANDOM__/g, () => randomBytes(32).toString('hex'));
if (!existsSync(target)) {
  const example = readFileSync(new URL('../infra/.env.example', import.meta.url), 'utf8');
  writeFileSync(target, random(example), { mode: 0o600 });
  console.log('Created infra/.env with random local secrets.');
} else {
  const have = readFileSync(target, 'utf8'); const lines = readFileSync(new URL('../infra/.env.example', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('__RANDOM__') && !new RegExp(`^${l.split('=')[0]}=`, 'm').test(have));
  if (lines.length) { appendFileSync(target, (have.endsWith('\n') ? '' : '\n') + random(lines.join('\n')) + '\n'); console.log('Added to infra/.env: ' + lines.map((l) => l.split('=')[0]).join(', ')); }
}

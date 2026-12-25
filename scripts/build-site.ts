// Puts Sotto's website next to the app in the forwarder's public folder. Usage: node scripts/build-site.ts <public folder> <https address> <contact email>
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const [dir, address, contact] = process.argv.slice(2); if (!dir || !/^https?:\/\/[\w.:-]+$/.test(address ?? '') || !/^[\w.+-]+@[\w.-]+$/.test(contact ?? '')) throw new Error('Usage: build-site.ts <public folder> <address> <contact email>');
const at = (p: string) => new URL('../' + p, import.meta.url).pathname.replaceAll('%20', ' '), site = at('infra/home/front/site');
for (const d of ['img', 'fonts']) mkdirSync(`${dir}/${d}`, { recursive: true });
for (const f of readdirSync(site)) writeFileSync(`${dir}/${f}`, readFileSync(`${site}/${f}`, 'utf8').replaceAll('%ADDRESS%', address!).replaceAll('%CONTACT%', contact!));
const shrink = (from: string, to: string, width: number) => execFileSync('sips', ['--resampleWidth', String(width), '-s', 'format', to.endsWith('png') ? 'png' : 'jpeg', ...(to.endsWith('png') ? [] : ['-s', 'formatOptions', '82']), at(from), '--out', `${dir}/img/${to}`], { stdio: 'ignore' });
for (const n of ['chat', 'list', 'call', 'gifs', 'safety', 'light']) shrink(`docs/images/${n}.png`, `${n}.jpg`, 540);
shrink('docs/images/banner.png', 'banner.jpg', 1200); shrink('apps/mobile/assets/icon.png', 'icon.png', 192);
for (const [n, name] of [['400', '400Regular'], ['600', '600SemiBold'], ['700', '700Bold']]) copyFileSync(at(`node_modules/@expo-google-fonts/figtree/${name}/Figtree_${name}.ttf`), `${dir}/fonts/${n}.ttf`);

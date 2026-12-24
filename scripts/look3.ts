// Checks the gestures of the new design on two phones that share a chat. Makes its own accounts.
import { Device, signUp, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'look-a'), new Device('emulator-5572', 'look-b')]; const n = Date.now() % 100000; const [an, bn] = [`maya_${n}`, `leo_${n}`];
const ok = (x: string) => console.log('PASS ' + x);
await Promise.all([signUp(a, an), signUp(b, bn)]); await a.tap('Add someone'); await a.type('find', bn); await a.tap('Find'); await a.tap('Send request'); await b.tap(`Accept ${an}`, 30_000);
await b.see('Search chats'); await b.type('Search chats', 'zzz'); await b.see('No chats found'); await b.tap('Clear search'); await b.see(new RegExp(`^${an}\\.`)); ok('search finds and hides chats');
await a.tap(new RegExp(`^${bn}\\.`), 30_000); await b.tap(new RegExp(`^${an}\\.`));
await a.type('message', 'see https://example.com/trip'); await a.tap('Send'); const m = await b.still(/^They: see/i, 30_000);
b.sh(`input swipe ${m.x} ${m.y} ${m.x + 500} ${m.y} 350`); await b.see(/^Replying to/); b.shot('swipe'); await b.tap('Cancel reply'); ok('swipe starts a reply');
b.sh('input keyevent 111'); await sleep(600); await b.hold(/^They: see/i); await b.tap('Open link'); await b.see('Open this link?'); await b.see('https://example.com/trip'); await b.tap('Cancel'); ok('a link asks before opening');
for (let i = 0; i < 16; i++) { await a.type('message', `line ${i} ${'word '.repeat(12)}`); a.sh('input keyevent 0'); await a.tap('Send'); }
a.sh('input keyevent 111'); await sleep(600); a.sh('input swipe 500 700 500 1900 200'); await sleep(900); a.sh('input swipe 500 700 500 1900 200'); await a.see('Jump to latest'); a.shot('jump'); await a.tap('Jump to latest'); await a.gone('Jump to latest'); await a.see(/line 15/); ok('jump to latest');

// Takes a picture of the main screens, for checking the design by eye. Run on signed-out phones, after building.
import { Device, mailCode, signUp, sleep } from './device.ts';
const [a, b] = [new Device('emulator-5570', 'look-a'), new Device('emulator-5572', 'look-b')]; const n = Date.now() % 100000; const [an, bn] = [`maya_${n}`, `leo_${n}`]; void mailCode;
await a.reset(); await a.see('email', 60_000); await sleep(800); a.shot('welcome');
await Promise.all([signUp(a, an), signUp(b, bn)]); a.shot('empty');
await a.tap('Add someone'); await a.type('find', bn); await a.tap('Find'); await a.see('Send request'); a.sh('input keyevent 111'); await sleep(400); a.shot('add'); await a.tap('Send request'); await b.see(`Accept ${an}`, 30_000); b.shot('request'); await b.tap(`Accept ${an}`);
await a.tap(new RegExp(`^${bn}\\.`), 30_000); await b.tap(new RegExp(`^${an}\\.`)); await sleep(700); a.shot('newchat');
const say = async (d: Device, x: string) => { await d.type('message', x); await d.tap('Send'); await sleep(500); };
await say(a, 'Hey Leo'); await say(a, 'are you coming on Saturday?'); await say(b, 'Yes! Wouldn’t miss it'.replace('’', '')); await say(b, 'Here is the plan: https://example.com/trip and we should leave around nine so we get there before lunch'); await say(a, 'Perfect');
await sleep(1500); a.shot('chat-keyboard'); a.back(); await sleep(800); a.shot('chat');

// The connection itself (WebRTC) is a stand-in here. Real calls are tested between two phones by scripts/e2e-call.ts.
import { randomUUID } from 'node:crypto';
import { content } from '@sotto/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Call, Calls, type LineEvents, RING_MS } from '../src/core/calls.ts';
import { callInfo } from '../src/core/db.ts';
import { pair, type Phone } from './world.ts';

const FP = 'a=fingerprint:sha-256 ' + Array(32).fill('AB').join(':');
const sdp = (x: string) => `v=0\r\ns=${x}\r\n${FP}\r\n`;
type T = { calls: Calls; on: LineEvents[]; log: string[]; seen: (string | undefined)[]; p: Phone; allowed: boolean; ids: string[]; /** The camera can't be opened. */ lens?: boolean };
function phone(p: Phone): T {
  const t = { on: [], log: [], seen: [], p, allowed: true, ids: [] } as unknown as T;
  t.calls = new Calls({
    engine: p.engine, ice: async () => { if (!p.s.online) throw new Error('offline'); return { iceServers: [] }; }, allow: async () => t.allowed, uuid: () => t.ids.shift() ?? randomUUID(), now: () => p.now,
    changed: (c: Call | null) => t.seen.push(c?.phase),
    open: async (_v, _i, on) => { t.on.push(on); return { offer: async () => sdp('offer'), accept: async (s) => { t.log.push('accept ' + s.includes('offer')); return sdp('answer'); }, restart: async () => sdp('offer again'), answered: async (s) => { t.log.push('answered ' + s.includes('answer')); }, mute: (x) => t.log.push('mute ' + x), camera: (x) => { t.log.push('camera ' + x); if (t.lens) throw new Error('no camera'); }, flip: () => {}, close: () => t.log.push('close') }; },
  });
  p.onCall = (s) => void t.calls.incoming(s); return t;
}
const line = async (p: Phone) => (await p.msgs('call')).map((m) => callInfo(m.text));
const rest = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); };
async function two() { const { s, a, b } = await pair(); return { s, a: phone(a), b: phone(b) }; }
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

test('a call rings, connects, ends on both sides and is written in both chats', async () => {
  const { a, b } = await two();
  await a.calls.start(b.p.id, true); expect(a.calls.call?.phase).toBe('calling');
  await b.p.sync(); expect(b.calls.call).toMatchObject({ phase: 'ringing', video: true, peer: a.p.id }); expect(b.on.length).toBe(0); // nothing opened before answering
  await b.calls.answer(); await a.p.sync(); await rest(); expect(a.log).toEqual(['answered true']);
  a.on[0]!.up(); b.on[0]!.up(); expect(a.calls.call?.phase).toBe('active');
  a.p.now += 65_000; b.p.now += 65_000; await a.calls.hangUp(); await b.p.sync(); await rest();
  expect(b.calls.call).toMatchObject({ phase: 'ended', end: 'hangup' }); expect(b.log).toContain('close');
  expect(await line(a.p)).toEqual([{ video: true, end: 'done', sec: 65 }]); expect(await line(b.p)).toEqual([{ video: true, end: 'done', sec: 65 }]);
  // The connection details, which contain addresses, are gone from both phones.
  for (const p of [a.p, b.p]) expect((await p.db.all<{ content: string }>('SELECT content FROM jobs')).some((j) => j.content.includes('fingerprint'))).toBe(false);
  await vi.advanceTimersByTimeAsync(3000); expect(a.calls.call).toBe(null);
});
test('declining, being busy and giving up', async () => {
  const { a, b } = await two();
  await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.hangUp(); await a.p.sync(); await rest();
  expect(a.calls.call).toMatchObject({ phase: 'ended', end: 'declined' }); expect((await line(a.p))[0]!.end).toBe('declined'); expect((await line(b.p))[0]!.end).toBe('declined');
  await vi.advanceTimersByTimeAsync(3000);
  await b.calls.start('someone-else', false).catch(() => {}); b.calls.call = { ...(b.calls.call ?? {}), id: 'x', peer: 'other', phase: 'active' } as Call;
  await a.calls.start(b.p.id, false); await b.p.sync(); await rest(); await a.p.sync(); await rest(); expect(a.calls.call?.end).toBe('busy'); expect(b.calls.call.id).toBe('x');
  b.calls.call = null; await vi.advanceTimersByTimeAsync(3000);
  await a.calls.start(b.p.id, false); await b.p.sync(); expect(b.calls.call!.phase).toBe('ringing');
  await vi.advanceTimersByTimeAsync(RING_MS + 1); await rest(); expect(a.calls.call?.end ?? 'unanswered').toBe('unanswered');
  await b.p.sync(); await rest(); expect((b.calls.call as Call | null)?.phase ?? 'ended').toBe('ended'); expect((await line(b.p)).at(-1)!.end).toBe('missed');
});
test('old or cancelled calls do not ring, but show as missed', async () => {
  const { a, b } = await two();
  await a.calls.start(b.p.id, false); await a.calls.hangUp(); await b.p.sync(); await rest(); expect(b.calls.call).toBe(null); expect((await line(b.p))[0]!.end).toBe('missed');
  await vi.advanceTimersByTimeAsync(3000);
  await a.calls.start(b.p.id, false); b.p.now += 120_000; await b.p.sync(); expect(b.calls.call).toBe(null); expect((await line(b.p)).length).toBe(2);
});
test('a call that cannot be sent or encrypted ends, and never rings later', async () => {
  const { s, a, b } = await two();
  s.online = false; await a.calls.start(b.p.id, false); expect(a.calls.call?.end).toBe('offline'); await vi.advanceTimersByTimeAsync(3000);
  s.online = true; a.p.encryptError = 'ERR_CRYPTO'; const before = s.sentBodies.length;
  await a.calls.start(b.p.id, false); expect(a.calls.call?.end).toBe('offline'); expect(s.sentBodies.length).toBe(before); a.p.encryptError = null;
  await a.p.sync(); await b.p.sync(); expect(b.calls.call).toBe(null); expect(await line(b.p)).toEqual([]);
  await vi.advanceTimersByTimeAsync(3000); a.allowed = false; await a.calls.start(b.p.id, false); expect(a.calls.call?.end).toBe('permission'); expect(await line(b.p)).toEqual([]);
});
test('calling each other at the same moment becomes one call', async () => {
  const { a, b } = await two(); a.ids = ['11111111-1111-4111-8111-111111111111']; b.ids = ['22222222-2222-4222-8222-222222222222'];
  await a.calls.start(b.p.id, false);
  // b has not heard of a's call yet when it calls too
  const take = b.p.s.queue.get(b.p.id)!.splice(0); await b.calls.start(a.p.id, false); b.p.s.queue.get(b.p.id)!.push(...take);
  await a.p.sync(); await rest(); await b.p.sync(); await rest(); await a.p.sync(); await rest();
  expect(a.calls.call).toMatchObject({ id: '11111111-1111-4111-8111-111111111111', phase: 'connecting' }); expect(b.calls.call).toMatchObject({ id: a.calls.call!.id, phase: 'connecting' });
  expect((await line(a.p)).length).toBe(1); expect((await line(b.p)).length).toBe(1);
});
test('a stranger to the call cannot answer or end it; after a key change nothing rings', async () => {
  const { a, b } = await two(); await a.calls.start(b.p.id, false); const id = a.calls.call!.id;
  await a.calls.incoming({ peer: 'mallory', fresh: true, c: { t: 'call-end', call: id, why: 'hangup' } }); await a.calls.incoming({ peer: 'mallory', fresh: true, c: { t: 'call-answer', call: id, sdp: sdp('evil') } });
  expect(a.calls.call?.phase).toBe('calling'); expect(a.log).toEqual([]);
  b.p.changedKey.add(a.p.id); await b.p.sync(); await rest(); expect(b.calls.call).toBe(null); expect((await line(b.p))[0]!.end).toBe('missed');
});
test('a lost connection gets time to come back, then the call ends', async () => {
  const { a, b } = await two(); await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.answer(); await a.p.sync(); await rest(); a.on[0]!.up();
  a.on[0]!.shaky(); expect(a.calls.call?.shaky).toBe(true); await vi.advanceTimersByTimeAsync(5000); a.on[0]!.up(); await vi.advanceTimersByTimeAsync(60_000); expect(a.calls.call?.phase).toBe('active');
  a.on[0]!.shaky(); await vi.advanceTimersByTimeAsync(30_001); expect(a.calls.call?.end ?? 'failed').toBe('failed');
});
test('after a network change the caller offers a new path and the call goes on; old answers are ignored', async () => {
  const { s, a, b } = await two(); await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.answer(); await a.p.sync(); await rest(); a.on[0]!.up(); b.on[0]!.up(); a.log.length = b.log.length = 0;
  s.online = false; a.on[0]!.shaky(); b.on[0]!.down(); expect(b.calls.call).toMatchObject({ phase: 'active', shaky: true }); await vi.advanceTimersByTimeAsync(5000);
  s.online = true; for (let i = 0; i < 8; i++) { await vi.advanceTimersByTimeAsync(1500); await rest(); }
  expect(b.log).toContain('accept true'); expect(a.log).toContain('answered true'); const n = a.log.length;
  await a.calls.incoming({ peer: b.p.id, fresh: true, c: { t: 'call-update', call: a.calls.call!.id, kind: 'answer', n: 999, sdp: sdp('answer') } }); await a.calls.incoming({ peer: b.p.id, fresh: true, c: { t: 'call-update', call: a.calls.call!.id, kind: 'offer', n: 1, sdp: sdp('offer') } }); expect(a.log.length).toBe(n);
  a.on[0]!.up(); b.on[0]!.up(); await vi.advanceTimersByTimeAsync(60_000); expect(a.calls.call).toMatchObject({ phase: 'active', shaky: false }); expect(b.calls.call?.phase).toBe('active');
});
test('mute and camera pressed before the line is open still count', async () => {
  const { a, b } = await two(); const p = a.calls.start(b.p.id, true); a.calls.mute(true); a.calls.setCamera(false); await p;
  expect(a.log).toEqual(['mute true', 'camera false']); expect(a.calls.call).toMatchObject({ muted: true, camera: false });
});
test('someone whose app was closed during the call can call again', async () => {
  const { a, b } = await two(); await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.answer(); await a.p.sync(); await rest(); b.on[0]!.up(); const old = b.calls.call!.id;
  a.calls.call = null; await a.calls.start(b.p.id, true); await b.p.sync(); await rest(); await rest();
  expect(b.calls.call).toMatchObject({ phase: 'ringing', video: true }); expect(b.calls.call!.id).not.toBe(old); expect(b.log).toContain('close');
});
test('a voice and a video call at the same moment: it rings instead of turning on a camera', async () => {
  const { a, b } = await two(); a.ids = ['11111111-1111-4111-8111-111111111111']; b.ids = ['22222222-2222-4222-8222-222222222222'];
  await a.calls.start(b.p.id, true); const take = b.p.s.queue.get(b.p.id)!.splice(0); await b.calls.start(a.p.id, false); b.p.s.queue.get(b.p.id)!.push(...take);
  await a.p.sync(); await rest(); await b.p.sync(); await rest(); expect(b.calls.call).toMatchObject({ phase: 'ringing', video: true }); expect(b.on.length).toBe(1);
});
test('a phone with a wrong clock still rings; a call whose sending looked failed stops ringing', async () => {
  const { s, a, b } = await two(); s.clock = a.p.now + 1000; b.p.now += 3_600_000;
  await a.calls.start(b.p.id, false); await b.p.sync(); expect(b.calls.call?.phase).toBe('ringing'); await b.calls.hangUp(); await a.p.sync(); await rest(); await vi.advanceTimersByTimeAsync(3000);
  s.loseSendReply = 1; await a.calls.start(b.p.id, false); expect(a.calls.call?.end).toBe('offline'); await a.p.sync(); await b.p.sync(); await rest(); expect(b.calls.call?.phase ?? 'ended').toBe('ended');
});
test('call details without an encryption fingerprint, or with keys the server style could read, are refused', () => {
  const ok = { t: 'call-offer', call: randomUUID(), video: false, sdp: sdp('x') };
  expect(content.safeParse(ok).success).toBe(true); expect(content.safeParse({ ...ok, sdp: 'v=0\r\ns=no fingerprint at all\r\n' }).success).toBe(false);
  expect(content.safeParse({ ...ok, sdp: ok.sdp + 'a=crypto:1 AES_CM_128 inline:abc\r\n' }).success).toBe(false);
});
test('when the app is closed during a call, both chats still show the call and about how long it was', async () => {
  const { a, b } = await two(); await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.answer(); await a.p.sync(); await rest(); a.on[0]!.up(); b.on[0]!.up(); await rest();
  for (const t of [a, b]) expect(await line(t.p)).toEqual([{ video: false, end: 'done', sec: 0 }]);
  a.p.now += 20_000; if (b.p.now !== a.p.now) b.p.now = a.p.now; await vi.advanceTimersByTimeAsync(20_000); await rest();
  for (const t of [a, b]) { t.calls.call = null; expect(await line(t.p)).toEqual([{ video: false, end: 'done', sec: 20 }]); } // closed: nothing ran at the end
  a.p.now += 60_000; b.p.now = a.p.now; await vi.advanceTimersByTimeAsync(60_000); await rest(); for (const t of [a, b]) expect((await line(t.p))[0]!.sec).toBe(20);
});
test('a voice call becomes a video call, and never turns on a camera by itself', async () => {
  const { a, b } = await two(); const talk = async () => { await a.calls.start(b.p.id, false); await b.p.sync(); await b.calls.answer(); await a.p.sync(); await rest(); a.on.at(-1)!.up(); b.on.at(-1)!.up(); };
  await talk(); expect(await a.calls.setCamera(true)).toBe('failed'); expect(a.calls.call).toMatchObject({ video: false, camera: false }); // their app is too old, or not ready
  a.on[0]!.canVideo(); b.on[0]!.canVideo();
  a.allowed = false; expect(await a.calls.setCamera(true)).toBe('permission'); expect(a.calls.call).toMatchObject({ phase: 'active', video: false }); a.allowed = true;
  a.lens = true; expect(await a.calls.setCamera(true)).toBe('failed'); expect(a.calls.call).toMatchObject({ phase: 'active', video: false }); a.lens = false;
  expect(await a.calls.setCamera(true)).toBe('ok'); expect(a.calls.call).toMatchObject({ phase: 'active', video: true, camera: true });
  const before = b.log.length; b.on[0]!.theirVideo(); expect(b.calls.call).toMatchObject({ video: true, camera: false }); expect(b.log.length).toBe(before);
  expect(await b.calls.setCamera(true)).toBe('ok'); expect(b.calls.call).toMatchObject({ camera: true }); await b.calls.setCamera(false); expect(b.calls.call).toMatchObject({ video: true, camera: false });
  a.p.now += 9000; b.p.now += 9000; await a.calls.hangUp(); await b.p.sync(); await rest(); expect((await line(a.p)).at(-1)).toEqual({ video: true, end: 'done', sec: 9 }); expect((await line(b.p)).at(-1)).toEqual({ video: true, end: 'done', sec: 9 });
  await vi.advanceTimersByTimeAsync(3000); await talk(); expect(a.calls.call).toMatchObject({ video: false, canVideo: false }); // nothing is left over from the last call
});

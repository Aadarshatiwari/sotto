import type { CallContent, IceServers } from '@sotto/protocol';
import type { CallInfo } from './db.ts';
import type { CallSignal, Engine } from './engine.ts';

/** One WebRTC connection. The app supplies the real one; tests supply a stand-in. */
export interface Line {
  offer(): Promise<string>;
  /** Takes their offer, returns our answer. */
  accept(sdp: string): Promise<string>;
  answered(sdp: string): Promise<void>;
  /** A new offer for the same call, over whatever network the phone has now. */
  restart(): Promise<string>;
  mute(on: boolean): void; /** Opens the camera first if the call began without it. */ camera(on: boolean): void | Promise<void>; flip(): void; close(): void;
}
export type LineEvents = { up: () => void; shaky: () => void; down: () => void;
  /** Their app can add video to this voice call. */ canVideo: () => void; /** They turned their camera on. */ theirVideo: () => void };
export type End = 'hangup' | 'unanswered' | 'declined' | 'busy' | 'failed' | 'missed' | 'offline' | 'permission';
export type Call = {
  id: string; peer: string; video: boolean; out: boolean;
  phase: 'starting' | 'calling' | 'ringing' | 'connecting' | 'active' | 'ended';
  since: number | null; shaky: boolean; muted: boolean; camera: boolean; /** A voice call that can become a video call. */ canVideo: boolean; end: End | null;
};
export type CallDeps = {
  engine: Pick<Engine, 'placeCall' | 'answerCall' | 'updateCall' | 'endCall' | 'noteCall' | 'forgetCall' | 'callSent' | 'sync'>;
  ice: () => Promise<IceServers>;
  /** Asks for the microphone (and camera). */
  allow: (video: boolean) => Promise<boolean>;
  open: (video: boolean, ice: IceServers, on: LineEvents) => Promise<Line>;
  uuid: () => string; now: () => number; changed: (c: Call | null) => void;
};
export const RING_MS = 45_000, CONNECT_MS = 30_000, LOST_MS = 30_000, REPAIR_MS = 2000, SHOW_END_MS = 1800, NOTE_MS = 10_000;

/** Decides what happens in a call. At most one call at a time. */
export class Calls {
  call: Call | null = null;
  private d: CallDeps; private line: Line | null = null; private theirs: string | null = null; private timer: ReturnType<typeof setTimeout> | null = null;
  private fixing: ReturnType<typeof setTimeout> | null = null; private tries = 0; private spell = 0; private lens = false; private turning = false; private noting: ReturnType<typeof setInterval> | null = null;
  constructor(d: CallDeps) { this.d = d; }

  private set(p: Partial<Call>) { if (this.call) { this.call = { ...this.call, ...p }; this.d.changed(this.call); } }
  private after(ms: number, f: () => void) { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(f, ms); }
  private is(id: string) { return this.call?.id === id && this.call.phase !== 'ended'; }
  private begin(c: Pick<Call, 'id' | 'peer' | 'video' | 'out' | 'phase'>) {
    if (this.timer) clearTimeout(this.timer);
    this.stopFixing(); this.stopNoting(); this.tries = 0; this.lens = c.video;
    this.call = { ...c, since: null, shaky: false, muted: false, camera: c.video, canVideo: false, end: null }; this.d.changed(this.call);
  }
  private events(id: string): LineEvents {
    return {
      up: () => { if (!this.is(id)) return; if (this.timer) clearTimeout(this.timer); this.stopFixing(); this.set({ phase: 'active', shaky: false, since: this.call!.since ?? this.d.now() }); this.note(id); },
      shaky: () => this.lost(id),
      canVideo: () => { if (this.is(id)) this.set({ canVideo: true }); },
      // Their camera never turns ours on: that takes a press here.
      theirVideo: () => { if (this.is(id) && !this.call!.video) this.set({ video: true, camera: false }); },
      down: () => { if (this.is(id) && this.call!.phase === 'active') this.lost(id); else if (this.is(id)) void this.finish(id, 'failed'); },
    };
  }
  /** The connection broke, for example because the phone went from Wi-Fi to mobile data. Tries to find a new path before giving up. */
  private lost(id: string) {
    if (!this.is(id) || this.call!.phase !== 'active' || this.call!.shaky) return;
    this.set({ shaky: true }); this.after(LOST_MS, () => void this.finish(id, 'failed'));
    this.repair(id, REPAIR_MS);
  }
  /** The phone has a new network. A broken call looks for a new path now, not at the next round. */
  moved() { const c = this.call; if (c?.phase === 'active' && c.shaky) this.repair(c.id, 0); }
  private repair(id: string, first: number) {
    let round = 0; const spell = ++this.spell;
    const step = async () => {
      if (spell !== this.spell || !this.is(id) || !this.call!.shaky || !this.line) return;
      // Only the caller makes new offers, so that two offers never cross. Both ask the server for news, because the live connection may be broken too.
      try { if (this.call!.out && round++ % 4 === 0) { const n = ++this.tries; const sdp = await this.line.restart(); if (this.is(id)) await this.d.engine.updateCall(this.call!.peer, id, 'offer', n, sdp); } await this.d.engine.sync(); } catch { /* still offline: the next round tries again */ }
      if (spell === this.spell && this.is(id) && this.call!.shaky) this.fixing = setTimeout(() => void step(), REPAIR_MS);
    };
    this.stopFixing(); this.fixing = setTimeout(() => void step(), first);
  }
  /** Writes down that the call was answered and how long it has lasted, so the chat is still right if Android closes the app before the end. */
  private note(id: string) {
    if (this.noting) return;
    const write = () => {
      const c = this.call; if (!this.is(id) || !c?.since) return this.stopNoting();
      void this.d.engine.noteCall(c.peer, id, { video: c.video, end: 'done', sec: Math.round((this.d.now() - c.since) / 1000) }).catch(() => {});
    };
    this.noting = setInterval(write, NOTE_MS); write();
  }
  private stopNoting() { if (this.noting) clearInterval(this.noting); this.noting = null; }
  private stopFixing() { if (this.fixing) clearTimeout(this.fixing); this.fixing = null; }

  async start(peer: string, video: boolean): Promise<void> {
    if (this.call && this.call.phase !== 'ended') return;
    const id = this.d.uuid(); this.begin({ id, peer, video, out: true, phase: 'starting' });
    try {
      if (!(await this.d.allow(video))) return void (await this.finish(id, 'permission'));
      if (!this.is(id)) return;
      let ice; try { ice = await this.d.ice(); } catch { return void (await this.finish(id, 'offline')); }
      if (!this.is(id) || !(await this.connect(id, video, ice))) return;
      const sdp = await this.line!.offer();
      if (!this.is(id)) return;
      await this.d.engine.placeCall(peer, id, video, sdp);
      if (!this.is(id)) return void (await this.d.engine.endCall(peer, id, 'hangup', { video, end: 'unanswered', sec: 0 }));
      this.set({ phase: 'calling' }); this.after(RING_MS, () => void this.finish(id, 'unanswered'));
      try { await this.d.engine.sync(); } catch { /* the check below decides */ }
      // A call that could not go out now must not ring their phone later.
      if (this.is(id) && this.call!.phase === 'calling' && !(await this.d.engine.callSent(id))) await this.finish(id, 'offline');
    } catch { await this.finish(id, 'failed'); }
  }
  /** Nothing is opened, and so no network address is revealed, until the person answers. */
  async answer(): Promise<void> {
    const c = this.call; if (!c || c.phase !== 'ringing' || !this.theirs) return;
    this.set({ phase: 'connecting' }); if (this.timer) clearTimeout(this.timer);
    try {
      if (!(await this.d.allow(c.video))) return void (await this.finish(c.id, 'permission'));
      let ice; try { ice = await this.d.ice(); } catch { return void (await this.finish(c.id, 'offline')); }
      if (!this.is(c.id) || !(await this.connect(c.id, c.video, ice))) return;
      const sdp = await this.line!.accept(this.theirs);
      if (!this.is(c.id)) return;
      this.after(CONNECT_MS, () => void this.finish(c.id, 'failed'));
      await this.d.engine.answerCall(c.peer, c.id, sdp); await this.d.engine.sync();
    } catch { await this.finish(c.id, 'failed'); }
  }
  private async connect(id: string, video: boolean, ice: IceServers): Promise<boolean> {
    const l = await this.d.open(video, ice, this.events(id));
    if (!this.is(id)) { l.close(); return false; }
    this.line = l;
    // Buttons pressed while the line was still being opened must count, above all mute.
    if (this.call!.muted) l.mute(true); if (video && !this.call!.camera) void l.camera(false);
    return true;
  }
  hangUp(): Promise<void> { const c = this.call; return c ? this.finish(c.id, c.phase === 'ringing' ? 'declined' : 'hangup') : Promise.resolve(); }
  mute(on: boolean) { this.line?.mute(on); this.set({ muted: on }); }
  /** In a voice call this turns it into a video call. */
  async setCamera(on: boolean): Promise<'ok' | 'permission' | 'failed'> {
    if (this.lens || !on) { void this.line?.camera(on); this.set({ camera: on }); return 'ok'; }
    const c = this.call, line = this.line; if (!c || !line || c.phase !== 'active' || !c.canVideo) return 'failed'; if (this.turning) return 'ok';
    this.turning = true;
    try {
      if (!(await this.d.allow(true))) return 'permission'; if (!this.is(c.id)) return 'ok';
      await line.camera(true); if (!this.is(c.id)) return 'ok';
      this.lens = true; this.set({ video: true, camera: true }); return 'ok';
    } catch { return this.is(c.id) ? 'failed' : 'ok'; } finally { this.turning = false; }
  }
  flip() { this.line?.flip(); }

  /** Ends the call here and tells the other side, unless they were the one who ended it. */
  private async finish(id: string, end: End, tell = true): Promise<void> {
    const c = this.call; if (!c || c.id !== id || c.phase === 'ended') return;
    const placed = c.phase !== 'starting'; const sec = c.since ? Math.round((this.d.now() - c.since) / 1000) : 0;
    this.stopFixing(); this.stopNoting(); this.line?.close(); this.line = null; this.theirs = null;
    this.set({ phase: 'ended', end }); this.after(SHOW_END_MS, () => { if (this.call?.id === id) { this.call = null; this.d.changed(null); } });
    if (c.out && !placed) return;
    const log: CallInfo = { video: c.video, sec, end: c.since ? 'done' : end === 'declined' || end === 'busy' ? end : end === 'missed' || (!c.out && end === 'hangup') ? 'missed' : end === 'unanswered' || end === 'hangup' ? 'unanswered' : 'failed' };
    const why = end === 'declined' || end === 'busy' || end === 'unanswered' || end === 'hangup' ? end : 'failed';
    try { await this.d.engine.endCall(c.peer, id, tell ? why : null, log); await this.d.engine.sync(); } catch { /* queued: it goes out when the connection is back */ }
  }

  /** Called with validated, decrypted messages only. */
  async incoming(s: CallSignal): Promise<void> {
    const m: CallContent = s.c; const c = this.call && this.call.phase !== 'ended' ? this.call : null;
    if (m.t === 'call-offer') {
      if (!s.fresh) return;
      if (!c) { this.theirs = m.sdp; this.begin({ id: m.call, peer: s.peer, video: m.video, out: false, phase: 'ringing' }); this.after(RING_MS + 5000, () => void this.finish(m.call, 'missed', false)); return; }
      if (c.peer === s.peer && c.out && (c.phase === 'calling' || c.phase === 'starting')) {
        // We called each other at the same moment. Both phones keep the call with the smaller id.
        if (c.phase === 'calling' && c.id < m.call) return void (await this.d.engine.forgetCall(m.call));
        this.line?.close(); this.line = null; await this.d.engine.forgetCall(c.id);
        this.theirs = m.sdp; this.begin({ id: m.call, peer: s.peer, video: m.video, out: false, phase: 'ringing' });
        // Same kind of call: both have already agreed to it. Otherwise it rings, so that a camera never turns on by itself.
        return c.video === m.video ? this.answer() : this.after(RING_MS + 5000, () => void this.finish(m.call, 'missed', false));
      }
      // Whoever is in a call with us and calls again has lost that call, for example because their app was closed.
      if (c.peer === s.peer) { await this.finish(c.id, 'hangup', false); return this.incoming(s); }
      await this.d.engine.endCall(s.peer, m.call, 'busy', { video: m.video, end: 'missed', sec: 0 }); void this.d.engine.sync().catch(() => {});
      return;
    }
    // Only the person in this call can answer or end it.
    if (!c || c.id !== m.call || c.peer !== s.peer) return;
    if (m.t === 'call-end') return this.finish(c.id, c.phase === 'ringing' ? 'missed' : m.why, false);
    if (m.t === 'call-update') {
      const line = this.line; if (!line || c.phase !== 'active' || (m.kind === 'offer') === c.out) return;
      try {
        if (m.kind === 'answer') { if (m.n === this.tries) await line.answered(m.sdp); return; }
        const sdp = await line.accept(m.sdp); if (this.is(c.id)) { await this.d.engine.updateCall(c.peer, c.id, 'answer', m.n, sdp); await this.d.engine.sync(); }
      } catch { /* the caller tries again */ }
      return;
    }
    if (!c.out || c.phase !== 'calling' || !this.line) return;
    this.set({ phase: 'connecting' }); this.after(CONNECT_MS, () => void this.finish(c.id, 'failed'));
    try { await this.line.answered(m.sdp); } catch { await this.finish(c.id, 'failed'); }
  }
}

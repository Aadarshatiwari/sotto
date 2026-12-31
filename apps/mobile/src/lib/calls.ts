import * as Crypto from 'expo-crypto';
import { useSyncExternalStore } from 'react';
import { AppState, DeviceEventEmitter, PermissionsAndroid, Platform } from 'react-native';
import InCall from 'react-native-incall-manager';
import service from '../../modules/call-service';
import { type Call, Calls } from '../core/calls.ts';
import { api, engine, getSetting, onBusy, onCallSignal, onErase, onMoved, rest, unrest } from './app.ts';
import { openLine, type Pictures } from './rtc.ts';

export type CallView = { call: Call | null; pictures: Pictures; speaker: boolean; small: boolean };
const none: Pictures = { mine: null, theirs: null, theirCamera: false, front: true };
let view: CallView = { call: null, pictures: none, speaker: false, small: false };
const subs = new Set<() => void>();
const set = (p: Partial<CallView>) => { view = { ...view, ...p }; subs.forEach((f) => f()); };
export const useCall = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => view);

/** True while this line of the chat is the call going on now. */
export const useOngoing = (id?: string | null) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => !!id && view.call?.id === id && view.call.phase !== 'ended');

async function allow(video: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const P = PermissionsAndroid.PERMISSIONS; const need = video ? [P.RECORD_AUDIO!, P.CAMERA!] : [P.RECORD_AUDIO!];
  const got = await PermissionsAndroid.requestMultiple(need); return need.every((p) => got[p] === 'granted');
}

let missed = () => {}; const over = new Set<() => void>();
export const onMissed = (f: () => void) => { missed = f; };
/** Resolves when there is no call any more. */
export const ringingOver = () => new Promise<void>((r) => { if (view.call) over.add(r); else r(); });
let phase: Call['phase'] | null = null, id: string | null = null, video = false, lens = false;
/** Sound, screen and notification follow the state of the call. */
function follow(c: Call | null) {
  const before = phase, same = c?.id === id; phase = c?.phase ?? null; id = c?.id ?? null;
  if (!c) { over.forEach((f) => f()); over.clear(); rest(); return; }
  const added = same && c.phase === 'active' && c.video && !video, opened = same && c.phase === 'active' && c.camera && !lens; video = c.video; lens = same ? lens || c.camera : c.camera;
  // Voice became video: the phone is held in front of the face now, not at the ear.
  if (added) { InCall.stopProximitySensor(); InCall.setKeepScreenOn(true); if (!headset) InCall.setForceSpeakerphoneOn(true); }
  // Android wants to know about the camera before the app leaves the screen, and refuses this without its permission.
  if (opened) void service?.start(true).catch(() => {});
  if (same && c.phase === before) return;
  if (c.phase !== 'ended') unrest();
  const quiet = () => { InCall.stopRingtone(); InCall.stopRingback(); void service?.ring(false).catch(() => {}); };
  if (c.phase === 'ringing') {
    InCall.startRingtone('_BUNDLE_', [0, 700, 900], '', 50);
    if (AppState.currentState !== 'active') void service?.ring(true).catch(() => {});
  } else if (c.phase === 'starting' || c.phase === 'connecting') {
    quiet();
    if (!same || before === 'ringing') { InCall.start({ media: c.video ? 'video' : 'audio' }); InCall.setKeepScreenOn(c.video); auto(); }
    // Only once the microphone is allowed; Android refuses the service otherwise.
  } else if (c.phase === 'calling') { InCall.startRingback('_BUNDLE_'); void service?.start(c.video).catch(() => {}); }
  else if (c.phase === 'active') { quiet(); if (before !== 'active') void service?.start(c.video).catch(() => {}); }
  else if (c.phase === 'ended') { if (c.end === 'missed') missed(); service?.overLock(false); quiet(); InCall.setKeepScreenOn(false); InCall.stop(); void service?.stop().catch(() => {}); }
}
let headset = false;
/** Headphones first; without them the earpiece for voice and the speaker for video. */
const auto = () => InCall.setForceSpeakerphoneOn(null as unknown as boolean);
export function speaker(on: boolean) { if (!on && headset) auto(); else InCall.setForceSpeakerphoneOn(on); }
// The button shows where the sound really goes, also when headphones are plugged in during the call.
DeviceEventEmitter.addListener('onAudioDeviceChanged', (e: { availableAudioDeviceList?: string; selectedAudioDevice?: string }) => { headset = /BLUETOOTH|WIRED_HEADSET/.test(e.availableAudioDeviceList ?? ''); set({ speaker: e.selectedAudioDevice === 'SPEAKER_PHONE' }); });
/** The microphone, or the camera, belongs to a call now. */
export const callUses = (what: 'microphone' | 'camera') => { const c = view.call; return !!c && c.phase !== 'ended' && c.phase !== 'ringing' && (what === 'microphone' || c.video); };
/** The call fills the screen. Menus are windows of their own and would lie on top of it. */
export const useCallOnTop = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => !!view.call && !view.small);
export const useTalking = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => callUses('microphone'));
/** Behind the call are the chats, so a locked phone asks to be unlocked first. */
export const shrink = (small: boolean) => { if (small) service?.overLock(false); set({ small }); };

const calls = new Calls({
  engine: { placeCall: (...a) => engine.placeCall(...a), answerCall: (...a) => engine.answerCall(...a), updateCall: (...a) => engine.updateCall(...a), endCall: (...a) => engine.endCall(...a), noteCall: (...a) => engine.noteCall(...a), forgetCall: (...a) => engine.forgetCall(...a), callSent: (...a) => engine.callSent(...a), sync: () => engine.sync() },
  ice: () => api.iceServers(), allow, uuid: Crypto.randomUUID, now: Date.now,
  open: async (video, ice, on) => openLine(video, ice, (await getSetting('relay')) === '1', on, (p) => set({ pictures: { ...view.pictures, ...p } })),
  changed: (c) => { const fresh = c && c.id !== view.call?.id; set({ call: c, ...(fresh ? { small: false, pictures: none } : {}), ...(c ? {} : { small: false, pictures: none }) }); follow(c); },
});
onCallSignal((s) => { if (s.c.t === 'call-offer' && !s.fresh) missed(); void calls.incoming(s); });
onBusy(() => !!view.call);
service?.addListener('onAction', ({ what }) => void (async () => {
  if (view.call?.phase !== 'ringing') return; if (what === 'decline') return void calls.hangUp();
  // With the app lock on, the call screen comes after unlocking, and nobody should be heard before that.
  if ((await getSetting('lock')) !== '1') await calls.answer();
})().catch(() => {}));
onMoved(() => calls.moved());
onErase(() => { void calls.hangUp(); });
export const call = calls;

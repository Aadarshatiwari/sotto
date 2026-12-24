import type { IceServers } from '@sotto/protocol';
import { mediaDevices, type MediaStream, RTCPeerConnection, RTCSessionDescription } from 'react-native-webrtc';
import type { Line, LineEvents } from '../core/calls.ts';

// The library logs every step by default, also in release builds.
(require('react-native-webrtc/src/Logger') as { default: { enable(what: string): void } }).default.enable('');

export type Pictures = { mine: MediaStream | null; theirs: MediaStream | null; theirCamera: boolean; front: boolean };
const GATHER_MS = 2500;
/** With relayOnly the other phone sees only the relay's address. A relay entry can also name the address behind it: remove that. */
const hide = (sdp: string) => sdp.replace(/ raddr \S+ rport \d+/g, ' raddr 0.0.0.0 rport 0');

/**
 * Opens a WebRTC connection. Sound and video are encrypted between the two phones (DTLS-SRTP). The key fingerprints travel
 * inside our end-to-end encrypted messages, so neither the server nor the relay can put itself in between.
 */
export async function openLine(video: boolean, ice: IceServers, relayOnly: boolean, on: LineEvents, show: (p: Partial<Pictures>) => void): Promise<Line> {
  const mine = await mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user', width: 1280, height: 720, frameRate: 30 } : false });
  let pc: RTCPeerConnection;
  try { pc = new RTCPeerConnection({ iceServers: ice.iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all', bundlePolicy: 'max-bundle' }); }
  catch (e) { mine.getTracks().forEach((t) => t.stop()); mine.release(); throw e; }
  let closed = false, front = true;
  for (const t of mine.getTracks()) pc.addTrack(t, mine);
  // Tells the other phone whether our camera is on, so it can show that instead of a black picture. Same id on both sides: no extra round trip.
  const side = pc.createDataChannel('state', { negotiated: true, id: 0 }); let camera = video;
  const tell = () => { try { if (side.readyState === 'open') side.send(camera ? 'camera on' : 'camera off'); } catch { /* the picture simply stays */ } };
  side.addEventListener('open', tell);
  side.addEventListener('message', (e) => { if (e.data === 'camera on' || e.data === 'camera off') show({ theirCamera: e.data === 'camera on' }); });
  pc.addEventListener('track', (e) => { if (e.streams[0]) show({ theirs: e.streams[0] }); });
  pc.addEventListener('connectionstatechange', () => {
    if (closed) return; const s = pc.connectionState;
    if (s === 'connected') on.up(); else if (s === 'disconnected') on.shaky(); else if (s === 'failed') on.down();
  });
  show({ mine: video ? mine : null, theirs: null, theirCamera: video, front });
  /** Waits for the addresses, because the description is sent once, as a single encrypted message. */
  const local = async () => {
    await new Promise<void>((done) => { // After a restart the state still says complete for a moment, so there must be an address too.
      const ready = () => pc.iceGatheringState === 'complete' && /a=candidate/.test(pc.localDescription?.sdp ?? ''); if (ready()) return done();
      const x = setTimeout(end, GATHER_MS); function end() { clearTimeout(x); pc.removeEventListener('icegatheringstatechange', check); done(); } function check() { if (ready()) end(); } pc.addEventListener('icegatheringstatechange', check); });
    const sdp = pc.localDescription?.sdp; if (!sdp) throw new Error('no description'); return relayOnly ? hide(sdp) : sdp;
  };
  return {
    offer: async () => { await pc.setLocalDescription(await pc.createOffer({})); return local(); },
    accept: async (sdp) => { await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp })); await pc.setLocalDescription(await pc.createAnswer()); return local(); },
    answered: async (sdp) => { await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp })); },
    restart: async () => { await pc.setLocalDescription(await pc.createOffer({ iceRestart: true })); return local(); },
    mute: (x) => { for (const t of mine.getAudioTracks()) t.enabled = !x; },
    camera: (x) => { camera = x; for (const t of mine.getVideoTracks()) t.enabled = x; tell(); },
    flip: () => { front = !front; for (const t of mine.getVideoTracks()) void t.applyConstraints({ facingMode: front ? 'user' : 'environment', width: 1280, height: 720, frameRate: 30 }).then(() => show({ front }), () => { front = !front; }); },
    close: () => { if (closed) return; closed = true; show({ mine: null, theirs: null }); try { side.close(); } catch {} pc.close(); for (const t of mine.getTracks()) t.stop(); mine.release(); /* also releases its tracks; doing both crashes */ },
  };
}

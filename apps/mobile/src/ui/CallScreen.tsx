import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { RTCView } from 'react-native-webrtc';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Call } from '../core/calls.ts';
import { type Chat, nameOf } from '../core/db.ts';
import { db, useQuery } from '../lib/app.ts';
import { call as calls, shrink, speaker, useCall } from '../lib/calls.ts';
import { Avatar, clock, fill, type Icon, T } from './kit.tsx';

const ENDS: Record<NonNullable<Call['end']>, string> = { hangup: 'Call ended', unanswered: 'No answer', declined: 'Call declined', busy: 'On another call', failed: 'Connection lost', missed: 'Missed call', offline: 'Couldn’t reach the server', permission: 'Allow the microphone in system settings to call' };
const word = (c: Call) => c.phase === 'ended' ? (c.end === 'permission' && c.video ? 'Allow the camera and microphone in system settings to call' : ENDS[c.end ?? 'hangup']) : c.phase === 'ringing' ? (c.video ? 'Incoming video call' : 'Incoming voice call') : c.phase === 'connecting' ? 'Connecting…' : c.phase === 'active' ? (c.shaky ? 'Reconnecting…' : '') : 'Calling…';

/** The background of a call without a picture. White text on it was measured at 4.5:1 or better. */
const CALL = 'linear-gradient(165deg, #5B3CC4, #8A3AA8 52%, #B23A6B)';
/** Redraws itself every second, and nothing else: the video beside it must not be disturbed. */
function Clock({ since, size, color }: { since: number | null; size: number; color: string }) { return <T size={size} color={color}>{useSeconds(since)}</T>; }
function useSeconds(since: number | null) {
  const [, tick] = useState(0); useEffect(() => { if (!since) return; const x = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(x); }, [since]);
  return since ? clock(Date.now() - since) : '';
}
function Round({ icon, label, onPress, on, tone, off }: { icon: Icon; label: string; onPress: () => void; /** Looks unavailable, but still answers a press with the reason. */ off?: boolean; on?: boolean; tone?: 'end' | 'take' }) {
  return <View style={{ alignItems: 'center', gap: 8, flex: 1, maxWidth: 82, opacity: off ? 0.45 : 1 }}><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={on === undefined ? undefined : { selected: on }} onPress={onPress} android_ripple={{ color: '#FFFFFF33', foreground: true }}
    style={({ pressed }) => [{ width: 62, height: 62, borderRadius: 31, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'end' ? '#D92C3A' : tone === 'take' ? '#138A4E' : on ? '#FFFFFF' : '#FFFFFF2E' }, pressed && { transform: [{ scale: 0.93 }] }]}><Ionicons name={icon} size={27} color={on ? '#14101F' : '#FFFFFF'} style={tone === 'end' ? { transform: [{ rotate: '135deg' }] } : undefined} /></Pressable>
    <T size={12.5} color="#FFFFFF" numberOfLines={1} importantForAccessibility="no" style={{ textAlign: 'center' }}>{label}</T></View>;
}
// The ripple must stay inside the button: a borderless one makes Android draw the button's colour behind the video.
/** Rings spreading from the picture while waiting. */
function Waves() {
  const x = useSharedValue(0); useEffect(() => { x.value = withRepeat(withTiming(1, { duration: 2200 }), -1); }, [x]);
  const a = useAnimatedStyle(() => ({ opacity: 0.35 * (1 - x.value), transform: [{ scale: 1 + x.value * 0.9 }] })); const b = useAnimatedStyle(() => { const y = (x.value + 0.5) % 1; return { opacity: 0.35 * (1 - y), transform: [{ scale: 1 + y * 0.9 }] }; });
  return <>{[a, b].map((st, i) => <Animated.View key={i} style={[{ position: 'absolute', width: 132, height: 132, borderRadius: 50, borderWidth: 2, borderColor: '#FFB08A' }, st]} />)}</>;
}

/** The shrunken call. Sits above the screens and pushes them down, so it covers nothing. */
export function CallBar() {
  const { call: c, small } = useCall(); const box = useSafeAreaInsets(); const time = useSeconds(small && c?.phase === 'active' ? c.since : null);
  if (!c || !small) return null;
  // The clock is hidden from screen readers, which would otherwise announce every second.
  return <Pressable accessibilityRole="button" accessibilityLabel="Return to call" onPress={() => shrink(false)} style={{ paddingTop: box.top + 4, paddingBottom: 9, backgroundColor: '#0E7341' }}><View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center' }}><Ionicons name={c.video ? 'videocam' : 'call'} size={16} color="#FFFFFF" /><T size={14} weight="600" color="#FFFFFF">{`${word(c) || time} · Tap to return`}</T></View></Pressable>;
}
/** Lies over every screen while there is a call. */
export function CallHost() {
  const { call: c, pictures: p, speaker: loud, small } = useCall(); const box = useSafeAreaInsets(); const [bare, setBare] = useState(false); const [hint, setHint] = useState('');
  const chat = useQuery(async () => (c ? await db.get<Chat>('SELECT * FROM chats WHERE peer = ?', c.peer) : null), [c?.peer], c?.peer);
  const id = c?.id, ringing = c?.phase === 'ringing', picture = !!c?.video && c.phase === 'active' && !!p.theirs && p.theirCamera;
  useEffect(() => { if (id && !small) Keyboard.dismiss(); setBare(false); setHint(''); }, [id, small]);
  useEffect(() => { if (!id || small) return; const s = BackHandler.addEventListener('hardwareBackPress', () => { if (!ringing) shrink(true); return true; }); return () => s.remove(); }, [id, small, ringing]);
  useEffect(() => { if (!hint) return; const x = setTimeout(() => setHint(''), 4500); return () => clearTimeout(x); }, [hint]);
  if (!c) return null;
  const camera = async () => {
    if (!c.video && !c.canVideo) return setHint(c.phase === 'active' ? 'To add video, both of you need the newest Sotto' : 'You can turn on video once the call is answered');
    const r = await calls.setCamera(!c.camera); if (r !== 'ok') setHint(r === 'permission' ? 'Allow the camera in system settings to show video' : 'The camera could not be opened');
  };
  const name = chat ? nameOf(chat) : ' ';
  const say = word(c);
  if (small) return null;
  // No fade: it sometimes never finished, and the phone rang with an invisible screen.
  return <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: '#4B2C9C' }, !picture && fill(CALL)]}><StatusBar style="light" />
    {picture && <Pressable accessibilityLabel={bare ? 'Show controls' : 'Hide controls'} onPress={() => setBare(!bare)} style={StyleSheet.absoluteFill}><RTCView streamURL={p.theirs!.toURL()} objectFit="cover" zOrder={0} style={StyleSheet.absoluteFill} /></Pressable>}
    {picture && !bare && <><View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: 190 }, fill('linear-gradient(180deg, #000000B0, #00000000)')]} /><View pointerEvents="none" style={[{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 260 }, fill('linear-gradient(0deg, #000000C8, #00000000)')]} /></>}
    {c.video && c.camera && p.mine && c.phase !== 'ended' && <View style={{ position: 'absolute', right: 16, top: box.top + 76, width: 108, height: 156, borderRadius: 20, overflow: 'hidden', backgroundColor: '#1B1629' }}><RTCView streamURL={p.mine.toURL()} objectFit="cover" mirror={p.front} zOrder={1} style={{ flex: 1 }} /></View>}
    {!bare && <View pointerEvents="box-none" style={{ flex: 1, paddingTop: box.top + 8, paddingBottom: box.bottom + 26 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 10 }}>
        {ringing || c.phase === 'ended' ? <View style={{ width: 48 }} /> : <Pressable accessibilityRole="button" accessibilityLabel="Back to chats" onPress={() => shrink(true)} hitSlop={6} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-down" size={27} color="#FFFFFF" /></Pressable>}
        <View style={{ flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="lock-closed" size={12} color="#A6F5E2" /><T size={13} color="#FFFFFFD0">End-to-end encrypted</T></View><View style={{ width: 48 }} /></View>
      {picture ? <View pointerEvents="none" style={{ paddingHorizontal: 22, paddingTop: 6, maxWidth: '64%' }}><T size={23} weight="700" color="#FFFFFF" numberOfLines={1}>{name}</T>{say ? <T size={15} color="#FFFFFFE0" accessibilityLiveRegion="polite">{say}</T> : <Clock since={c.since} size={15} color="#FFFFFFE0" />}</View>
        : <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 28 }}>
          <View style={{ width: 132, height: 132, marginBottom: 20, alignItems: 'center', justifyContent: 'center' }}>{c.phase !== 'active' && c.phase !== 'ended' && <Waves />}<Avatar name={chat?.username ?? ' '} size={132} /></View>
          <T size={30} weight="700" color="#FFFFFF" numberOfLines={1}>{name}</T>{say ? <T size={17} color="#FFFFFFD0" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{say}</T> : <Clock since={c.since} size={17} color="#FFFFFFD0" />}
          {c.video && c.phase === 'active' && !p.theirCamera && <T size={14} color="#FFFFFFB0">Their camera is off</T>}</View>}
      {picture && <View pointerEvents="none" style={{ flex: 1 }} />}
      {!!hint && c.phase !== 'ended' && <T size={14.5} color="#FFFFFF" accessibilityLiveRegion="polite" style={{ textAlign: 'center', alignSelf: 'center', marginHorizontal: 24, marginBottom: 18, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 18, overflow: 'hidden', backgroundColor: '#00000066' }}>{hint}</T>}
      {!hint && c.phase === 'active' && c.video && !c.camera && p.theirCamera && <T size={14.5} color="#FFFFFF" style={{ textAlign: 'center', marginBottom: 18 }}>Tap Camera to show yourself too</T>}
      {c.phase !== 'ended' && (ringing ? <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}><Round icon="call" tone="end" label="Decline" onPress={() => void calls.hangUp()} /><Round icon={c.video ? 'videocam' : 'call'} tone="take" label="Answer" onPress={() => void calls.answer()} /></View>
        : <View style={{ flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 6 }}>
          <Round icon={loud ? 'volume-high' : 'volume-medium-outline'} label="Speaker" on={loud} onPress={() => speaker(!loud)} />
          <Round icon={c.camera ? 'videocam' : c.video ? 'videocam-off' : 'videocam-outline'} label={c.video ? 'Camera' : 'Video'} on={c.camera} off={!c.video && !c.canVideo} onPress={() => void camera()} />
          {/* Stays in its place while the camera is off, or the other buttons would move under the finger. */}
          {c.video && <Round icon="camera-reverse-outline" label="Flip" off={!c.camera} onPress={() => { if (c.camera) calls.flip(); }} />}
          <Round icon={c.muted ? 'mic-off' : 'mic-outline'} label="Mute" on={c.muted} onPress={() => calls.mute(!c.muted)} /><Round icon="call" tone="end" label="End call" onPress={() => void calls.hangUp()} /></View>)}
    </View>}
  </View>;
}

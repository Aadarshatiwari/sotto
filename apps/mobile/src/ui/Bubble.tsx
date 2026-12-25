import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text as RNText, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { type Att, callInfo, type Msg } from '../core/db.ts';
import { act, engine } from '../lib/app.ts';
import { call, shrink, useOngoing } from '../lib/calls.ts';
import { openCopy, photoData } from '../lib/media.ts';
import { peekPhoto } from '../lib/photos.ts';
import { ask } from './Dialog.tsx';
import { T, bytes, clock, fill, time, useTheme } from './kit.tsx';
import { onlyEmoji, parts } from './text.ts';

export type Line = Msg & { att: Att | null; reactions: { mine: number; emoji: string }[]; quoted: string | null; quotedMine: number | null };
export const STATE = { queued: ['time-outline', 'Waiting to send'], sent: ['checkmark', 'Sent'], delivered: ['checkmark-done', 'Delivered'], read: ['checkmark-done', 'Read'], failed: ['alert-circle', 'Not sent'], expired: ['alert-circle-outline', 'Not delivered'], received: ['checkmark', ''] } as const;
const NOTE: Partial<Record<Att['state'], string>> = { queued: 'Waiting to upload', uploading: 'Uploading…', remote: 'Downloading…', failed: 'Couldn’t transfer. Tap to retry.', tampered: 'This file was altered on the way and was discarded.', gone: 'No longer available', cleared: 'Removed from this phone' };
export const ttlName = (s: number) => ({ 60: '1 minute', 3600: '1 hour', 86400: '1 day', 604800: '1 week' } as Record<number, string>)[s] ?? `${s} seconds`;
export const openLink = (url: string) => ask('Open this link?', url, [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', onPress: () => { Linking.openURL(url).catch(() => ask('Couldn’t open the link')); } }]);
const R = 22, TIGHT = 7; const born = new Map<string, boolean>(), played = new Set<string>();
/** A message that has just been written or received springs in once. It needs a row of its own: a reused one would show it for a frame first. */
export const rowKey = (m: Line): string => { if (!born.has(m.id)) born.set(m.id, Date.now() - m.at < 4000); return born.get(m.id) ? m.id : 'row'; };
/** Two quick taps call one function, a single tap the other. A photo waits a moment before opening, to see if a second tap follows. */
function useTaps(twice?: () => void, once?: () => void) {
  const last = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | null>(null); useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (!twice) return once;
  return () => { const now = Date.now(); if (now - last.current < 300) { last.current = 0; if (timer.current) clearTimeout(timer.current); twice(); } else { last.current = now; if (once) timer.current = setTimeout(once, 300); } };
}

function System({ m }: { m: Line }) {
  const t = useTheme(); const renamed = m.kind === 'renamed', timer = m.kind === 'timer' || renamed; const names = renamed ? (JSON.parse(m.text) as [string, string]) : null;
  const text = names ? `${names[0]} changed their username to ${names[1]}.` : timer ? `${m.mine ? 'You' : 'They'} ${Number(m.text) ? `set messages to disappear after ${ttlName(Number(m.text))}` : 'turned off disappearing messages'}.` : 'This person’s security key changed. They may have a new phone, or someone may be intercepting messages. Compare safety numbers to be sure.';
  return <View style={{ alignSelf: 'center', maxWidth: '84%', marginVertical: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, flexDirection: 'row', gap: 8, backgroundColor: timer ? t.raised : t.warnBg }}><Ionicons name={renamed ? 'at-outline' : timer ? 'timer-outline' : 'shield-outline'} size={16} color={timer ? t.dim : t.accent} style={{ marginTop: 1 }} /><T size={13.5} dim={timer} style={{ flexShrink: 1 }}>{text}</T></View>;
}
/** One line per call. A tap calls back. */
export const callText = (text: string, mine: boolean) => { const c = callInfo(text); const what = c.video ? 'video call' : 'voice call';
  return c.end === 'done' ? `${c.video ? 'Video' : 'Voice'} call, ${clock(c.sec * 1000)}` : mine ? { unanswered: `No answer to your ${what}`, declined: `Your ${what} was declined`, busy: 'They were on another call', failed: `Your ${what} didn’t connect`, missed: `No answer to your ${what}` }[c.end] : c.end === 'declined' ? `You declined a ${what}` : c.end === 'failed' ? `A ${what} didn’t connect` : `Missed ${what}`; };
function CallLine({ m, onHold }: { m: Line; onHold: () => void }) {
  const t = useTheme(); const c = callInfo(m.text); const now = useOngoing(m.id); const missed = !now && !m.mine && c.end === 'missed'; const text = now ? `${c.video ? 'Video' : 'Voice'} call now` : callText(m.text, !!m.mine);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${text}. ${time(m.at)}`} accessibilityHint={now ? 'Returns to the call' : 'Calls again'} onPress={() => (now ? shrink(false) : void call.start(m.peer, c.video))} onLongPress={onHold} android_ripple={{ color: t.line }} style={{ alignSelf: 'center', overflow: 'hidden', marginVertical: 8, paddingHorizontal: 14, minHeight: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: t.raised }}>
    <Ionicons name={c.video ? 'videocam' : 'call'} size={16} color={missed ? t.danger : t.calm} /><T size={14} weight="500" color={missed ? t.danger : undefined}>{text}</T><T size={12} dim>{time(m.at)}</T></Pressable>;
}
export const Bubble = memo(function Bubble({ m, name, first, last, onHold, onReply, onLove }: { m: Line; name: string; first: boolean; last: boolean; onHold: (m: Line) => void; onReply?: (m: Line) => void; onLove?: (m: Line) => void }) {
  const t = useTheme(); const mine = !!m.mine; const x = useSharedValue(0), armed = useSharedValue(false);
  const come = useSharedValue(born.get(m.id) && !played.has(m.id) ? 0 : 1);
  useEffect(() => { if (come.value === 0) { played.add(m.id); come.value = withSpring(1, { damping: 17, stiffness: 230 }); } }, [m.id, come]);
  const buzz = () => { void Haptics.selectionAsync().catch(() => {}); };
  const can = !!onReply && m.kind === 'msg'; const reply = () => onReply?.(m);
  const pan = useMemo(() => Gesture.Pan().enabled(can).activeOffsetX(16).failOffsetX(-10).failOffsetY([-12, 12])
    .onUpdate((e) => { x.value = Math.min(72, Math.max(0, e.translationX - 16) * 0.8); const now = x.value > 48; if (now && !armed.value) runOnJS(buzz)(); armed.value = now; })
    .onEnd(() => { if (armed.value) runOnJS(reply)(); }).onFinalize(() => { armed.value = false; x.value = withSpring(0, { damping: 22, stiffness: 260 }); }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [can, m.id, onReply]);
  const move = useAnimatedStyle(() => ({ opacity: Math.min(1, come.value * 1.6), transform: [{ translateX: x.value }, { translateY: (1 - come.value) * 26 }, { scale: 0.9 + come.value * 0.1 }], transformOrigin: mine ? 'right bottom' : 'left bottom' })), arrow = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [10, 48], [0, 1]), transform: [{ scale: interpolate(x.value, [10, 48], [0.5, 1]) }] }));
  const [hearts, setHearts] = useState(0);
  const loved = m.reactions.some((r) => r.mine && r.emoji === '❤️');
  const love = onLove && m.kind === 'msg' ? () => { buzz(); if (!loved) setHearts((n) => n + 1); onLove(m); } : undefined;
  const tap = useTaps(love); const hold = () => { buzz(); onHold(m); };
  if (m.kind === 'key_changed' || m.kind === 'timer' || m.kind === 'renamed') return <System m={m} />;
  if (m.kind === 'call') return <CallLine m={m} onHold={hold} />;

  const body = m.kind === 'deleted' ? 'Message deleted' : m.kind === 'unreadable' ? 'This message couldn’t be decrypted. Asking for it again.' : m.text;
  const st = STATE[m.state]; const media = m.att && (m.att.kind === 'photo' || m.att.kind === 'video'); const big = m.kind === 'msg' && !m.att && !m.reply_to && onlyEmoji(body);
  const soft = mine && !big ? t.mineDim : t.dim, main = mine && !big ? t.onSun : t.text, seen = mine && !big ? t.mineLink : t.calm, bad = mine && !big ? t.mineBad : t.danger;
  const meta = <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{m.ttl > 0 && <Ionicons name="timer-outline" size={12} color={soft} />}<T size={11.5} color={soft}>{time(m.at)}</T>{mine && m.kind === 'msg' && <Ionicons name={st[0]} size={16} color={m.state === 'read' ? seen : m.state === 'failed' || m.state === 'expired' ? bad : soft} />}</View>;
  // Unbreakable space at the end of the text keeps room for the time on the same line, or starts a new one when it does not fit.
  const room = '\u00A0'.repeat(mine ? (m.ttl > 0 ? 30 : 25) : m.ttl > 0 ? 24 : 19);
  return <GestureDetector gesture={pan}><View style={{ paddingHorizontal: 10, paddingTop: first ? 8 : 2, paddingBottom: m.reactions.length ? 4 : 0 }}>
    <Animated.View style={[{ position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' }, arrow]} importantForAccessibility="no-hide-descendants"><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.high, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="arrow-undo" size={17} color={t.accent} /></View></Animated.View>
    <Animated.View style={[{ alignItems: mine ? 'flex-end' : 'flex-start' }, move]}>
      <Pressable onPress={tap} onLongPress={hold} delayLongPress={280} accessibilityHint="Hold for more actions" accessible={!m.att} accessibilityLabel={`${mine ? 'You' : 'They'}: ${body}. ${time(m.at)}. ${mine ? st[1] : ''}`}
        style={({ pressed }) => [{ maxWidth: '82%', overflow: 'hidden', padding: media ? 4 : 0, borderTopLeftRadius: !mine && !first ? TIGHT : R, borderBottomLeftRadius: !mine ? (last ? 4 : TIGHT) : R, borderTopRightRadius: mine && !first ? TIGHT : R, borderBottomRightRadius: mine ? (last ? 4 : TIGHT) : R, opacity: pressed ? 0.88 : 1 }, !big && (mine ? fill(t.sun) : { backgroundColor: t.theirs })]}>
        {m.reply_to && <View style={{ flexDirection: 'row', margin: media ? 2 : 6, marginBottom: media ? 6 : 0, borderRadius: 14, overflow: 'hidden', backgroundColor: mine ? '#FFFFFF52' : t.dark ? '#00000040' : '#0000000D' }}><View style={{ width: 4, backgroundColor: mine ? t.onSun : m.quotedMine ? t.accent : t.calm }} /><View style={{ paddingHorizontal: 10, paddingVertical: 7, flexShrink: 1 }}><T size={13.5} weight="600" color={mine ? t.onSun : m.quotedMine ? t.accent : t.calm}>{m.quotedMine === null ? 'Reply' : m.quotedMine ? 'You' : name}</T><T size={14} color={soft} numberOfLines={2}>{m.quoted ?? 'Original message not available'}</T></View></View>}
        {m.att && <View style={media ? undefined : { paddingHorizontal: 12, paddingTop: 10 }}><Attachment a={m.att} mine={mine} onHold={hold} onTwice={love} /></View>}
        {body ? <View style={{ paddingHorizontal: media ? 8 : 13, paddingTop: m.att ? 6 : 8, paddingBottom: 8 }}>
          <T size={big ? 46 : 16.5} color={m.kind !== 'msg' ? soft : main} style={m.kind !== 'msg' && { fontStyle: 'italic' }}>{m.kind === 'msg' ? parts(body).map((p, i) => p.url ? <RNText key={i} accessibilityRole="link" onPress={() => openLink(p.url!)} onLongPress={hold} style={{ color: seen, textDecorationLine: 'underline' }}>{p.text}</RNText> : p.text) : body}<RNText style={{ fontSize: 11.5 }}>{room}</RNText></T>
          <View style={{ position: 'absolute', right: media ? 8 : 12, bottom: 6 }}>{meta}</View></View>
          : media ? <View style={{ position: 'absolute', right: 12, ...(m.att?.mime === 'image/gif' ? { top: 12 } : { bottom: 12 }), paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12, backgroundColor: '#000000A8' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{m.ttl > 0 && <Ionicons name="timer-outline" size={12} color="#fff" />}<T size={11.5} color="#fff">{time(m.at)}</T>{mine && <Ionicons name={st[0]} size={16} color={m.state === 'read' ? '#7FD1C1' : '#fff'} />}</View></View>
          : <View style={{ alignSelf: 'flex-end', paddingHorizontal: 12, paddingBottom: 7 }}>{meta}</View>}
        {hearts > 0 && <Heart key={hearts} size={media ? 92 : 34} />}
      </Pressable>
      {m.reactions.length > 0 && <View accessible accessibilityLabel={`Reactions: ${m.reactions.map((r) => r.emoji).join(' ')}`} style={{ flexDirection: 'row', marginTop: -7, marginHorizontal: 12, paddingHorizontal: 8, paddingVertical: 1, borderRadius: 14, backgroundColor: t.high, borderWidth: 2, borderColor: t.chat }}><T size={14.5}>{m.reactions.map((r) => r.emoji).join(' ')}</T></View>}
      {m.state === 'failed' && mine && <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void act(() => engine.retry(m.id))} style={{ paddingHorizontal: 6, paddingTop: 4 }}><T size={13.5} weight="600" color={t.danger}>Not sent. Tap to retry.</T></Pressable>}
    </Animated.View></View></GestureDetector>;
});

function Heart({ size }: { size: number }) {
  const pop = useSharedValue(0); const st = useAnimatedStyle(() => ({ opacity: Math.min(1, pop.value * 2), transform: [{ scale: pop.value }] }));
  useEffect(() => { pop.value = withSequence(withSpring(1, { damping: 9, stiffness: 260 }), withDelay(220, withTiming(0, { duration: 180 }))); }, [pop]);
  return <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }, st]}><Ionicons name="heart" size={size} color="#FF5A6E" /></Animated.View>;
}

function Attachment({ a, mine, onHold, onTwice }: { a: Att; mine: boolean; onHold: () => void; onTwice?: () => void }) {
  const t = useTheme(); const local = !!a.file && a.state !== 'tampered'; const note = NOTE[a.state]; const [busy, setBusy] = useState(false); const soft = mine ? t.mineDim : t.dim;
  const retry = a.state === 'failed' ? () => void act(() => engine.retry(a.msg_id)) : undefined; const gif = a.mime === 'image/gif';
  const view = useTaps(onTwice, local ? () => router.push(`/photo/${a.msg_id}`) : retry);
  if (a.kind === 'photo' || a.kind === 'video') {
    const ratio = Math.min(1.8, Math.max(0.7, (a.width ?? 4) / (a.height ?? 3))); const moving = a.state === 'uploading' || a.state === 'remote' || a.state === 'queued';
    return <Pressable accessibilityRole="button" accessibilityLabel={`${a.kind === 'photo' ? (gif ? 'GIF' : 'Photo') : `Video, ${clock(a.duration_ms ?? 0)}`}. ${note ?? 'Open'}`} onPress={view} onLongPress={onHold} delayLongPress={280} accessibilityHint="Hold for more actions" style={{ width: 264, maxWidth: '100%', aspectRatio: ratio, borderRadius: 16, overflow: 'hidden', backgroundColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
      <Picture a={a} />{a.kind === 'video' && local && !moving && <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#000000A8', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={26} color="#fff" style={{ marginLeft: 3 }} /></View>}
      {a.kind === 'video' && !note && <View style={{ position: 'absolute', left: 8, top: 8, flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12, backgroundColor: '#000000A8' }}><Ionicons name="videocam" size={12} color="#fff" /><T size={12} color="#fff">{clock(a.duration_ms ?? 0)}</T></View>}
      {!!note && <View style={{ maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#000000B8', flexDirection: 'row', gap: 8, alignItems: 'center' }}>{moving && <ActivityIndicator size="small" color="#fff" />}<T size={13.5} color="#fff" style={{ flexShrink: 1 }}>{note}</T></View>}</Pressable>;
  }
  if (a.kind === 'voice' && local) return <Voice key={a.msg_id} a={a} note={note} mine={mine} onHold={onHold} />;
  const open = async () => { setBusy(true); let c: Awaited<ReturnType<typeof openCopy>> | null = null; try { c = await openCopy(a); await Sharing.shareAsync(c.uri, { mimeType: a.mime }); } catch { ask('Couldn’t open this file'); } finally { setBusy(false); const x = c; if (x) setTimeout(() => x.close(), 60_000); } };
  const confirm = () => ask('Open outside Sotto?', 'Another app will get a copy that Sotto can no longer protect.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', onPress: () => void open() }]);
  const ext = /\.([A-Za-z0-9]{1,4})$/.exec(a.name ?? '')?.[1]?.toUpperCase();
  return <Pressable accessibilityRole="button" accessibilityLabel={`${a.name ?? 'File'}, ${bytes(a.size)}. ${note ?? 'Open'}`} onPress={local ? confirm : retry} onLongPress={onHold} delayLongPress={280} accessibilityHint="Hold for more actions" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 210 }}>
    <View style={{ width: 44, height: 48, borderRadius: 12, backgroundColor: mine ? '#FFFFFF66' : t.calmBg, alignItems: 'center', justifyContent: 'center' }}>{busy ? <ActivityIndicator color={t.calm} /> : ext && a.kind === 'document' ? <RNText allowFontScaling={false} style={{ fontFamily: 'Figtree', fontWeight: '700', fontSize: 12.5, color: mine ? t.onSun : t.calm }}>{ext}</RNText> : <Ionicons name={a.kind === 'voice' ? 'mic' : 'document'} size={22} color={mine ? t.onSun : t.calm} />}</View>
    <View style={{ flexShrink: 1 }}><T weight="500" color={mine ? t.onSun : undefined} numberOfLines={2}>{a.name ?? 'Voice note'}</T><T size={13} color={soft}>{note ?? bytes(a.size)}</T></View></Pressable>;
}
/** The blurred preview shows at once; the real picture is decrypted into memory only, never to disk. */
function Picture({ a }: { a: Att }) {
  const show = a.kind === 'photo' && !!a.file; const [src, setSrc] = useState<string | null>(() => (show ? peekPhoto(a.file) : null)); const ready = useRef(!!src);
  useEffect(() => { let live = true; const had = show ? peekPhoto(a.file) : null; ready.current = !!had; setSrc(had); if (show && !had) photoData(a).then((d) => { if (live) setSrc(d); }, () => {}); return () => { live = false; }; }, [a.msg_id, a.file]);
  const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
  // Not the "placeholder" option: it ignores cachePolicy and writes the decrypted preview to a disk cache.
  return <>{!!a.thumb && <Image source={{ uri: `data:image/jpeg;base64,${a.thumb}` }} cachePolicy="memory" contentFit="cover" blurRadius={src ? 0 : 3} style={fill} />}
    {src && <Image source={{ uri: src }} cachePolicy="memory" contentFit="cover" transition={ready.current ? 0 : 150} style={fill} />}</>;
}
const RATES = [1, 1.5, 2];
/** The player is made on the first tap: one for every voice note in view made scrolling stutter. */
function Voice(p: VoiceProps) { const [live, setLive] = useState(false); return live ? <VoicePlayer {...p} /> : <VoiceBar {...p} toggle={() => setLive(true)} />; }
type VoiceProps = { a: Att; note?: string; mine: boolean; onHold: () => void };
function VoicePlayer(p: VoiceProps) {
  const { a } = p; const player = useAudioPlayer(null, { updateInterval: 100 }); const s = useAudioPlayerStatus(player); const [copy, setCopy] = useState<Awaited<ReturnType<typeof openCopy>> | null>(null), [rate, setRate] = useState(0); const gone = useRef(false);
  useEffect(() => () => copy?.close(), [copy]);
  useEffect(() => { if (s.didJustFinish) { player.pause(); void player.seekTo(0); } }, [s.didJustFinish, player]);
  const toggle = async () => { if (s.playing) return player.pause(); try { if (!copy) { const c = await openCopy(a); if (gone.current) return c.close(); setCopy(c); player.replace({ uri: c.uri }); } player.play(); player.setPlaybackRate(RATES[rate]!); } catch { if (!gone.current) ask('Couldn’t play this voice note'); } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { gone.current = false; void toggle(); return () => { gone.current = true; }; }, []);
  const faster = () => { const n = (rate + 1) % RATES.length; setRate(n); player.setPlaybackRate(RATES[n]!); };
  return <VoiceBar {...p} playing={s.playing} at={s.playing || s.currentTime ? s.currentTime * 1000 : 0} rate={rate} toggle={() => void toggle()} faster={faster} />;
}
function VoiceBar({ a, note, mine, onHold, playing = false, at = 0, rate = 0, toggle, faster }: VoiceProps & { playing?: boolean; at?: number; rate?: number; toggle: () => void; faster?: () => void }) {
  const t = useTheme(); const soft = mine ? t.mineDim : t.dim, on = mine ? t.onSun : t.accent;
  const total = a.duration_ms ?? 0; const done = total ? Math.min(1, at / total) : 0;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, width: 250, maxWidth: '100%' }}><Pressable accessibilityRole="button" accessibilityLabel={`${playing ? 'Pause' : 'Play'} voice note, ${clock(total)}`} onPress={toggle} onLongPress={onHold} delayLongPress={280} hitSlop={6} style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.9 : 1 }] }, mine ? { backgroundColor: t.onSun } : fill(t.sun)]}><Ionicons name={playing ? 'pause' : 'play'} size={22} color={mine ? t.sunA : t.onSun} style={playing ? undefined : { marginLeft: 2 }} /></Pressable>
    <View style={{ flex: 1, gap: 3 }}>
      {a.wave ? <View importantForAccessibility="no-hide-descendants" style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 2 }}>{[...a.wave].map((c, i, all) => <View key={i} style={{ flex: 1, maxWidth: 5, height: 4 + Number(c) * 2.6, borderRadius: 2, backgroundColor: i / all.length < done ? on : soft, opacity: i / all.length < done ? 1 : 0.55 }} />)}</View>
        : <View style={{ height: 28, justifyContent: 'center' }}><View style={{ height: 4, borderRadius: 2, backgroundColor: soft + '66' }}><View style={{ height: 4, borderRadius: 2, backgroundColor: on, width: `${done * 100}%` }} /></View></View>}
      <T size={12.5} color={soft}>{note ?? clock(at || total)}</T></View>
    {(playing || at > 0) && <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${RATES[rate]} times`} onPress={faster} hitSlop={8} style={{ minWidth: 38, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 12, alignItems: 'center', backgroundColor: mine ? '#FFFFFF66' : t.dark ? '#00000038' : '#0000000D' }}><T size={13} weight="600" color={mine ? t.onSun : undefined}>{RATES[rate]}×</T></Pressable>}</View>;
}

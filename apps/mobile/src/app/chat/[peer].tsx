import Ionicons from '@expo/vector-icons/Ionicons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import core from '../../../modules/secure-core';
import type { Att, Chat, Msg } from '../../core/db.ts';
import { act, db, engine, useQuery } from '../../lib/app.ts';
import { MediaError, bars, pickDocument, pickPhotoOrVideo, prepareVoice, takePhoto } from '../../lib/media.ts';
import { Bubble, type Line, STATE, openLink, ttlName } from '../../ui/Bubble.tsx';
import { ask } from '../../ui/Dialog.tsx';
import { Avatar, Empty, Group, type Icon, IconButton, Loading, NetBanner, Notice, Row, Screen, T, clock, day, time, useTheme } from '../../ui/kit.tsx';
import { parts } from '../../ui/text.ts';

const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const PAGE = 60, TOGETHER = 4 * 60_000;
type Cell = { day: string } | { m: Line; first: boolean; last: boolean };
const system = (l: Line) => l.kind === 'timer' || l.kind === 'key_changed';
/** Adds day marks and joins messages the same person sent close together. */
function cells(lines: Line[]): Cell[] {
  const out: Cell[] = []; let d = '';
  const joined = (a?: Line, b?: Line) => !!a && !!b && a.mine === b.mine && !system(a) && !system(b) && Math.abs(b.at - a.at) < TOGETHER && day(a.at) === day(b.at) && !a.reactions.length;
  lines.forEach((m, i) => { const x = day(m.at); if (x !== d) out.push({ day: (d = x) }); out.push({ m, first: !joined(lines[i - 1], m), last: !joined(m, lines[i + 1]) }); });
  return out;
}
async function load(peer: string, n: number): Promise<Line[]> {
  const ms = (await db.all<Msg & { quoted: string | null; quotedMine: number | null }>(`SELECT m.*, CASE WHEN q.kind = 'msg' THEN coalesce(nullif(q.text, ''), 'Attachment') END quoted, q.mine quotedMine FROM messages m LEFT JOIN messages q ON q.id = m.reply_to AND q.peer = m.peer WHERE m.peer = ? ORDER BY m.at DESC, m.rowid DESC LIMIT ?`, peer, n)).reverse();
  const ids = JSON.stringify(ms.map((m) => m.id));
  const as = new Map((await db.all<Att>('SELECT * FROM attachments WHERE msg_id IN (SELECT value FROM json_each(?))', ids)).map((a) => [a.msg_id, a]));
  const rs = await db.all<{ target: string; mine: number; emoji: string }>('SELECT * FROM reactions WHERE target IN (SELECT value FROM json_each(?))', ids);
  return ms.map((m) => ({ ...m, att: as.get(m.id) ?? null, reactions: rs.filter((r) => r.target === m.id) }));
}
export default function ChatScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const t = useTheme();
  const [limit, setLimit] = useState(PAGE), [text, setText] = useState(''), [reply, setReply] = useState<Line | null>(null), [held, setHeld] = useState<Line | null>(null), [sheet, setSheet] = useState(false), [busy, setBusy] = useState(false), [away, setAway] = useState(false);
  const chat = useQuery(() => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer), [peer], peer); const lines = useQuery(() => load(peer, limit), [peer, limit], peer); const id = useQuery(() => core.peer(peer), [peer], peer);
  const seen = useCallback(() => { if (AppState.currentState === 'active') void act(() => engine.markRead(peer)); }, [peer]);
  // Stay at the newest message when one arrives or the keyboard opens, unless the user has scrolled up. Only their own scrolling changes this.
  const list = useRef<FlashListRef<Cell>>(null), follow = useRef(true), input = useRef<ComponentRef<typeof TextInput>>(null);
  const toEnd = useCallback(() => { if (follow.current) requestAnimationFrame(() => { void list.current?.scrollToEnd({ animated: false }); }); }, []);
  const below = (e: NativeSyntheticEvent<NativeScrollEvent>) => { const { contentOffset: o, contentSize: c, layoutMeasurement: v } = e.nativeEvent; return c.height - o.y - v.height; };
  const scrolled = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { follow.current = below(e) < 120; if (follow.current) setAway(false); }, []);
  const moved = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { const far = below(e) > 500; setAway(far && !follow.current); }, []);
  const jump = () => { follow.current = true; setAway(false); void list.current?.scrollToEnd({ animated: true }); };
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => { if (focused && lines?.some((l) => !l.mine && !l.read)) seen(); const s = AppState.addEventListener('change', (x) => { if (x === 'active' && focused) seen(); }); return () => s.remove(); }, [lines, focused, seen]);
  const rows = useMemo(() => cells(lines ?? []), [lines]);
  const answer = useCallback((m: Line) => { setReply(m); requestAnimationFrame(() => input.current?.focus()); }, []);
  if (chat === undefined || !lines) return <Screen title=""><Loading /></Screen>;
  if (!chat) return <Screen title="Chat"><Empty icon="chatbubble-outline" title="This chat is gone" note="It may have been removed." /></Screen>;

  const send = () => { const x = text.trim(); if (!x) return; follow.current = true; setText(''); const r = reply?.id; setReply(null); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); void act(() => engine.sendText(peer, x.slice(0, 8000), r)).catch(() => { setText(x); ask('Couldn’t save your message'); }); };
  const attach = (f: () => Promise<Parameters<typeof engine.sendFile>[1] | null>) => async () => { setSheet(false); setBusy(true); try { const a = await f(); if (a) { follow.current = true; const r = reply?.id; setReply(null); await act(() => engine.sendFile(peer, a, '', r)); } } catch (e) { ask('Couldn’t attach that', e instanceof MediaError ? e.message : 'Try a different file.'); } finally { setBusy(false); } };
  const verb = (f: () => Promise<unknown>) => { setHeld(null); void act(f); };
  const ok = chat.state === 'accepted'; const link = held?.kind === 'msg' ? parts(held.text).find((p) => p.url)?.url : undefined;
  const status = chat.paused ? 'Security key changed' : chat.ttl ? `Disappearing after ${ttlName(chat.ttl)}` : id?.verified ? 'Verified' : 'End-to-end encrypted';
  return <Screen header={<Pressable accessibilityRole="button" accessibilityLabel={`Details for ${chat.username}`} onPress={() => router.push(`/contact/${peer}`)} android_ripple={{ color: t.line }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, paddingRight: 12, borderRadius: 20, overflow: 'hidden' }}>
    <Avatar name={chat.username} size={42} /><View style={{ flex: 1 }}><T size={18} weight="700" accessibilityRole="header" numberOfLines={1}>{chat.username}</T><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Ionicons name={chat.paused ? 'alert-circle' : chat.ttl ? 'timer-outline' : id?.verified ? 'shield-checkmark' : 'lock-closed'} size={12} color={chat.paused ? t.danger : t.calm} /><T size={13} color={chat.paused ? t.danger : t.dim} numberOfLines={1} style={{ flexShrink: 1 }}>{status}</T></View></View><Ionicons name="chevron-forward" size={18} color={t.dim} /></Pressable>}>
    <NetBanner />{!!chat.paused && <Notice onPress={() => router.push(`/verify/${peer}`)} action="Review">{chat.username}’s security key changed. Sending is paused until you review it.</Notice>}
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: t.chat }}>
        <Pattern />
        {rows.length ? <FlashList ref={list} onLayout={toEnd} onContentSizeChange={toEnd} onScroll={moved} scrollEventThrottle={100} onScrollEndDrag={scrolled} onMomentumScrollEnd={scrolled} data={rows} keyExtractor={(x) => ('day' in x ? 'd' + x.day : x.m.id)} getItemType={(x) => ('day' in x ? 'day' : x.m.att ? x.m.att.kind : 'text')} maintainVisibleContentPosition={{ startRenderingFromBottom: true, autoscrollToBottomThreshold: 0.2 }} onStartReached={() => { if (lines.length >= limit) setLimit(limit + PAGE); }} keyboardDismissMode="interactive" contentContainerStyle={{ paddingTop: 8, paddingBottom: 12 }}
          renderItem={({ item }) => 'day' in item ? <View style={{ alignSelf: 'center', marginTop: 14, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 14, backgroundColor: t.raised }}><T size={13} weight="500" dim>{item.day}</T></View> : <Bubble m={item.m} name={chat.username} first={item.first} last={item.last} onHold={setHeld} onReply={ok ? answer : undefined} />} />
          : <Empty title={`You and ${chat.username}`} note="Messages here are encrypted on your phones. Compare safety numbers to confirm you’re really talking to each other." />}
        {away && <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={{ position: 'absolute', right: 14, bottom: 14, borderRadius: 24, backgroundColor: t.high, elevation: 4 }}><IconButton name="chevron-down" label="Jump to latest" onPress={jump} /></Animated.View>}
      </View>
      {ok ? <View style={{ backgroundColor: t.bg, paddingHorizontal: 8, paddingVertical: 8, gap: 8 }}>
        {reply && <Animated.View entering={FadeIn.duration(120)} style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 4, borderRadius: 16, overflow: 'hidden', backgroundColor: t.raised }}><View style={{ width: 4, alignSelf: 'stretch', backgroundColor: reply.mine ? t.accent : t.calm }} /><View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 8 }}><T size={13.5} weight="600" color={reply.mine ? t.accent : t.calm}>Replying to {reply.mine ? 'yourself' : chat.username}</T><T size={14} dim numberOfLines={1}>{reply.text || 'Attachment'}</T></View><IconButton name="close" label="Cancel reply" onPress={() => setReply(null)} /></Animated.View>}
        <Composer input={input} text={text} setText={setText} send={send} busy={busy} openSheet={() => setSheet(true)} camera={attach(takePhoto)} sendVoice={(uri, ms, wave) => attach(() => prepareVoice(uri, ms, wave))()} />
      </View> : <Notice tone="plain">{chat.state === 'outgoing' ? `Waiting for ${chat.username} to accept your request.` : 'You can’t message this person any more.'}</Notice>}
    </KeyboardAvoidingView>
    <Sheet open={sheet} close={() => setSheet(false)}><View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6 }}><Tile icon="images" title="Photo or video" onPress={attach(pickPhotoOrVideo)} /><Tile icon="camera" title="Camera" onPress={attach(takePhoto)} /><Tile icon="document" title="Document" onPress={attach(pickDocument)} /></View>
      <T size={13.5} dim style={{ textAlign: 'center', paddingHorizontal: 8 }}>Location is removed from photos and videos. Documents are sent unchanged and may contain hidden details, such as the author’s name.</T></Sheet>
    <Sheet open={!!held} close={() => setHeld(null)}>{held && <>
      {held.kind === 'msg' && ok && <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 6, borderRadius: 30, backgroundColor: t.raised }}>{EMOJI.map((e) => { const on = held.reactions.some((r) => r.mine && r.emoji === e); return <Pressable key={e} accessibilityRole="button" accessibilityLabel={`React ${e}`} accessibilityState={{ selected: on }} onPress={() => verb(() => engine.react(peer, held.id, on ? '' : e))} style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: on ? t.mine : 'transparent', transform: [{ scale: pressed ? 1.25 : 1 }] })}><T size={27} style={{ lineHeight: 36 }}>{e}</T></Pressable>; })}</View>}
      <Group>
        {held.kind === 'msg' && ok && <Row icon="arrow-undo-outline" title="Reply" right={<View />} onPress={() => { const m = held; setHeld(null); setTimeout(() => answer(m), 250); }} />}
        {held.kind === 'msg' && !!held.text && <Row icon="copy-outline" title="Copy text" right={<View />} onPress={() => { void Clipboard.setStringAsync(held.text); setHeld(null); }} />}
        {!!link && <Row icon="open-outline" title="Open link" right={<View />} onPress={() => { setHeld(null); setTimeout(() => openLink(link), 250); }} />}
        {!!held.mine && held.kind === 'msg' && <Row icon="information-circle-outline" title={STATE[held.state][1]} note={`${day(held.at)}, ${time(held.at)}`} />}
      </Group>
      <Group><Row icon="trash-outline" danger title="Delete for me" onPress={() => verb(() => engine.deleteForMe(held.id))} />
        {!!held.mine && held.kind === 'msg' && <Row icon="trash-bin-outline" danger title="Delete for everyone" note="Asks their app to delete it too. They may already have seen or saved it." onPress={() => verb(() => engine.deleteForEveryone(held.id))} />}</Group></>}</Sheet>
  </Screen>;
}
/** The quiet background: the app's own mark, small and faint. */
function Pattern() {
  const t = useTheme(); const [box, setBox] = useState({ w: 0, h: 0 }); const S = 240;
  const n = Math.ceil(box.w / S) * Math.ceil(box.h / S);
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox((b) => (w === b.w && h <= b.h ? b : { w, h: Math.max(h, b.h) })); }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', opacity: t.patternOpacity }}>
    <View style={{ width: Math.ceil(box.w / S) * S, flexDirection: 'row', flexWrap: 'wrap' }}>{Array.from({ length: n }, (_, i) => <Image key={i} source={require('../../../assets/quiet.png')} tintColor={t.pattern} style={{ width: S, height: S }} />)}</View></View>;
}
function Tile({ icon, title, onPress }: { icon: Icon; title: string; onPress: () => void }) {
  const t = useTheme(); return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, opacity: pressed ? 0.7 : 1 })}><View style={{ width: 64, height: 64, borderRadius: 24, backgroundColor: t.calmBg, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={27} color={t.calm} /></View><T size={14} weight="500" style={{ textAlign: 'center' }}>{title}</T></Pressable>;
}
function Sheet({ open, close, children }: { open: boolean; close: () => void; children: ReactNode }) {
  const t = useTheme(); const i = useSafeAreaInsets();
  return <Modal visible={open} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}><Pressable accessibilityRole="button" accessibilityLabel="Close" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.shade }} onPress={close} /><View pointerEvents="none" style={{ flex: 1 }} /><Animated.View entering={SlideInDown.duration(220)} accessibilityViewIsModal style={{ backgroundColor: t.bg, paddingHorizontal: 16, paddingTop: 10, gap: 14, paddingBottom: 18 + i.bottom, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderTopWidth: 1, borderColor: t.line, elevation: 24 }}><View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.high, marginBottom: 4 }} />{children}</Animated.View></Modal>;
}
function Pulse() { const t = useTheme(); const o = useSharedValue(1); useEffect(() => { o.value = withRepeat(withTiming(0.25, { duration: 700 }), -1, true); }, [o]); const st = useAnimatedStyle(() => ({ opacity: o.value })); return <Animated.View style={[{ width: 11, height: 11, borderRadius: 6, backgroundColor: t.danger }, st]} />; }
function Composer({ input, text, setText, send, busy, openSheet, camera, sendVoice }: { input: RefObject<ComponentRef<typeof TextInput> | null>; text: string; setText: (x: string) => void; send: () => void; busy: boolean; openSheet: () => void; camera: () => void; sendVoice: (uri: string, ms: number, wave: string) => void }) {
  const t = useTheme(); const rec = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }); const st = useAudioRecorderState(rec, 100); const levels = useRef<number[]>([]); const [recent, setRecent] = useState<number[]>([]);
  useEffect(() => { if (st.isRecording && st.metering !== undefined && levels.current.length < 36_000) { levels.current.push(st.metering); setRecent(levels.current.slice(-32)); } }, [st.durationMillis, st.isRecording, st.metering]);
  const begin = async () => { try { if (!(await requestRecordingPermissionsAsync()).granted) return ask('Microphone is off', 'Allow microphone access in system settings to record a voice note.'); levels.current = []; setRecent([]); await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); rec.record(); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); } catch { ask('Couldn’t start recording'); } };
  // Both calls name playsInSilentMode: leaving it out turns it off, and voice notes then stay silent on a phone set to vibrate.
  const end = async (keep: boolean) => { const ms = Math.round(st.durationMillis), wave = bars(levels.current); await rec.stop(); await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); if (rec.uri && keep && ms > 500) sendVoice(rec.uri, ms, wave); };
  const pill = { flex: 1, minHeight: 50, borderRadius: 25, backgroundColor: t.raised, flexDirection: 'row', paddingHorizontal: 4 } as const; const main = (icon: Icon, label: string, f: () => void, off = false) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={off} onPress={f} style={({ pressed }) => ({ width: 50, height: 50, borderRadius: 25, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.5 : 1, transform: [{ scale: pressed ? 0.92 : 1 }] })}><Ionicons name={icon} size={23} color={t.onAccent} /></Pressable>;
  if (st.isRecording) return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={[pill, { alignItems: 'center', gap: 10 }]}><IconButton name="trash-outline" label="Discard recording" color={t.danger} onPress={() => void end(false)} /><Pulse /><T weight="600" accessibilityLabel={`Recording ${clock(st.durationMillis)}`}>{clock(st.durationMillis)}</T>
    <View importantForAccessibility="no-hide-descendants" style={{ flex: 1, height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, overflow: 'hidden', marginRight: 14 }}>{recent.map((x, i) => <View key={i} style={{ width: 3, height: 4 + Math.min(1, Math.max(0, (x + 50) / 45)) * 26, borderRadius: 2, backgroundColor: t.accent }} />)}</View></View>{main('send', 'Send voice note', () => void end(true))}</View>;
  return <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}><View style={[pill, { alignItems: 'flex-end' }]}>{busy ? <View style={{ width: 46, height: 50, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.accent} accessibilityLabel="Preparing file" /></View> : <View style={{ paddingVertical: 2 }}><IconButton name="add" size={27} color={t.dim} label="Attach" onPress={openSheet} /></View>}
    <TextInput ref={input} accessibilityLabel="Message" placeholder="Message" placeholderTextColor={t.dim} cursorColor={t.accent} selectionColor={t.accent + '66'} value={text} onChangeText={setText} multiline maxLength={8000} testID="message" style={{ flex: 1, minHeight: 50, maxHeight: 150, color: t.text, fontFamily: 'Figtree', paddingHorizontal: 6, paddingVertical: 13, fontSize: 17 }} />
    {!text && !busy && <View style={{ paddingVertical: 2 }}><IconButton name="camera-outline" color={t.dim} label="Take a photo" onPress={camera} /></View>}</View>
    {text.trim() ? main('send', 'Send', send) : main('mic', 'Record a voice note', () => void begin(), busy)}</View>;
}

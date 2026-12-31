import Ionicons from '@expo/vector-icons/Ionicons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, type ReactNode, type Ref, type RefObject, forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, type ScrollViewProps, Text as RNText, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { KeyboardEvents, KeyboardChatScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import core from '../../../modules/secure-core';
import { type Att, type Chat, nameOf } from '../../core/db.ts';
import { call, callUses, useCallOnTop, useTalking } from '../../lib/calls.ts';
import { act, db, engine, useQuery } from '../../lib/app.ts';
import { PAGE, loadChat, loadLines } from '../../lib/lines.ts';
import { MediaError, bars, builtInGif, copyToForward, pickDocument, pickPhotoOrVideo, prepareVoice, saveToGallery, takePhoto } from '../../lib/media.ts';
import { Backdrop, useBackground } from '../../ui/Backdrop.tsx';
import { Bubble, type Line, STATE, openLink, rowKey, ttlName } from '../../ui/Bubble.tsx';
import { ask } from '../../ui/Dialog.tsx';
import { Avatar, Empty, Group, type Icon, IconButton, NetBanner, Notice, Row, Screen, T, clock, day, fill, time, useTheme } from '../../ui/kit.tsx';
import { GIFS } from '../../ui/gifs.ts';
import { parts } from '../../ui/text.ts';

const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const TOGETHER = 4 * 60_000;
type Cell = { day: string } | { m: Line; first: boolean; last: boolean };
const system = (l: Line) => l.kind === 'timer' || l.kind === 'renamed' || l.kind === 'key_changed' || l.kind === 'call';
/** Adds day marks and joins messages the same person sent close together. */
function cells(lines: Line[]): Cell[] {
  const out: Cell[] = []; let d = '';
  const joined = (a?: Line, b?: Line) => !!a && !!b && a.mine === b.mine && !system(a) && !system(b) && Math.abs(b.at - a.at) < TOGETHER && day(a.at) === day(b.at) && !a.reactions.length;
  lines.forEach((m, i) => { const x = day(m.at); if (x !== d) out.push({ day: (d = x) }); out.push({ m, first: !joined(lines[i - 1], m), last: !joined(m, lines[i + 1]) }); });
  return out;
}
/** Moves the messages together with the keyboard, frame by frame, without changing the size of the list. */
const ChatScroll = forwardRef(function ChatScroll(p: ScrollViewProps, ref: Ref<ComponentRef<typeof ScrollView>>) { return <KeyboardChatScrollView {...p} ref={ref} offset={useSafeAreaInsets().bottom} keyboardLiftBehavior="always" />; });
export default function ChatScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const t = useTheme();
  const [limit, setLimit] = useState(PAGE), [reply, setReply] = useState<Line | null>(null), [held, setHeld] = useState<Line | null>(null), [sheet, setSheet] = useState(false), [busy, setBusy] = useState(false), [away, setAway] = useState(false), [gifs, setGifs] = useState(false), [passing, setPassing] = useState<Line | null>(null); const bg = useBackground(peer);
  const chat = useQuery(() => loadChat(peer), [peer], peer, 'chat:' + peer); const since = useRef<number>(undefined); const lines = useQuery(async () => { const l = await loadLines(peer, limit, since.current); since.current = l[0]?.at; return l; }, [peer, limit], peer, limit === PAGE ? 'lines:' + peer : undefined); const id = useQuery(() => core.peer(peer), [peer], peer, 'id:' + peer);
  const seen = useCallback(() => { if (AppState.currentState === 'active') void act(() => engine.markRead(peer)); }, [peer]);
  // Stay at the newest message when one arrives or the keyboard opens, unless the user has scrolled up. Only their own scrolling changes this.
  const list = useRef<FlashListRef<Cell>>(null), follow = useRef(true), input = useRef<ComponentRef<typeof TextInput>>(null);
  // The scroll view itself is asked, because only it knows how much of the list the keyboard covers.
  const settled = useRef(false), veil = useSharedValue(0), insets = useSafeAreaInsets();
  const bottom = useCallback((animated: boolean) => { (list.current?.getNativeScrollRef() as unknown as { scrollToEnd(o: { animated: boolean }): void } | null | undefined)?.scrollToEnd({ animated }); }, []);
  const toEnd = useCallback(() => { if (follow.current) requestAnimationFrame(() => bottom(settled.current)); }, [bottom]);
  // The list first draws a few older messages and then finds its end. It stays invisible for those few frames.
  // In a chat that was empty, the first message is drawn long after that. For 100 ms the list then scrolls to a place of its own, which ignores the keyboard, so this waits.
  const drawn = useCallback(() => { if (settled.current) { setTimeout(toEnd, 130); return; } bottom(false); requestAnimationFrame(() => requestAnimationFrame(() => { bottom(false); settled.current = true; veil.value = withTiming(1, { duration: 70 }); })); }, [bottom, toEnd, veil]);
  const loaded = !!lines, newest = lines?.at(-1)?.id;
  useEffect(() => { if (!loaded) return; const x = setTimeout(drawn, 400); return () => clearTimeout(x); }, [loaded, drawn]);
  // In a short chat a new message does not change the height of the list, so its size alone is not enough to go by.
  useEffect(() => { if (newest && settled.current) toEnd(); }, [newest, toEnd]);
  // While the keyboard slides in, the list is held to the place it had when that began. A message added meanwhile would stay hidden.
  useEffect(() => { const s = KeyboardEvents.addListener('keyboardDidShow', toEnd); return () => s.remove(); }, [toEnd]);
  const veiled = useAnimatedStyle(() => ({ flex: 1, opacity: veil.value }));
  const below = (e: NativeSyntheticEvent<NativeScrollEvent>) => { const { contentOffset: o, contentSize: c, layoutMeasurement: v } = e.nativeEvent; return c.height - o.y - v.height; };
  const scrolled = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { follow.current = below(e) < 120; if (follow.current) setAway(false); }, []);
  const moved = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { const far = below(e) > 500; setAway(far && !follow.current); }, []);
  const jump = () => { follow.current = true; setAway(false); bottom(true); };
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => { if (focused && lines?.some((l) => !l.mine && !l.read)) seen(); const s = AppState.addEventListener('change', (x) => { if (x === 'active' && focused) seen(); }); return () => s.remove(); }, [lines, focused, seen]);
  const rows = useMemo(() => cells(lines ?? []), [lines]);
  const answer = useCallback((m: Line) => { setReply(m); requestAnimationFrame(() => input.current?.focus()); }, []);
  const love = useCallback((m: Line) => { void act(() => engine.react(peer, m.id, m.reactions.some((r) => r.mine && r.emoji === '❤️') ? '' : '❤️')); }, [peer]);
  if (chat === undefined || !lines) return <Screen plain title=""><View style={{ flex: 1, backgroundColor: t.chat }} /></Screen>;
  if (!chat) return <Screen title="Chat"><Empty icon="chatbubble-outline" title="This chat is gone" note="It may have been removed." /></Screen>;

  const name = nameOf(chat);
  const send = async (x: string): Promise<boolean> => { follow.current = true; const r = reply?.id; setReply(null); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); try { await act(() => engine.sendText(peer, x.slice(0, 8000), r)); return true; } catch { ask('Couldn’t save your message'); return false; } };
  const attach = (f: () => Promise<Parameters<typeof engine.sendFile>[1] | null>) => async () => { setSheet(false); setGifs(false); setBusy(true); try { const a = await f(); if (a) { follow.current = true; const r = reply?.id; setReply(null); await act(() => engine.sendFile(peer, a, '', r)); } } catch (e) { ask('Couldn’t attach that', e instanceof MediaError ? e.message : 'Try a different file.'); } finally { setBusy(false); } };
  const verb = (f: () => Promise<unknown>) => { setHeld(null); void act(f); };
  const save = (a: Att) => { setHeld(null); void saveToGallery(a).then(() => ask('Saved to your phone', 'It’s in your gallery. Other apps can see it there.'), (e: unknown) => ask('Couldn’t save it', e instanceof MediaError ? e.message : 'Try again.')); };
  const forward = (m: Line, to: string) => { setPassing(null); setBusy(true); if (to === peer) follow.current = true; void (async () => {
    try { if (m.att) { const f = await copyToForward(m.att); await act(() => engine.sendFile(to, f, m.text)); } else await act(() => engine.sendText(to, m.text)); if (to !== peer) router.push(`/chat/${to}`); } catch (e) { ask('Couldn’t forward that', e instanceof MediaError ? e.message : 'Try again.'); } finally { setBusy(false); }
  })(); };
  const ok = chat.state === 'accepted'; const link = held?.kind === 'msg' ? parts(held.text).find((p) => p.url)?.url : undefined;
  const status = chat.paused ? 'Security key changed' : chat.ttl ? `Disappearing after ${ttlName(chat.ttl)}` : id?.verified ? 'Verified' : 'End-to-end encrypted';
  return <Screen plain header={<Pressable accessibilityRole="button" accessibilityLabel={`Details for ${name}`} onPress={() => router.push(`/contact/${peer}`)} android_ripple={{ color: t.line }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, paddingRight: 12, borderRadius: 20, overflow: 'hidden' }}>
    <Avatar name={chat.username} size={42} /><View style={{ flex: 1 }}><T size={18} weight="700" accessibilityRole="header" numberOfLines={1}>{name}</T><View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Ionicons name={chat.paused ? 'alert-circle' : chat.ttl ? 'timer-outline' : id?.verified ? 'shield-checkmark' : 'lock-closed'} size={12} color={chat.paused ? t.danger : t.calm} /><T size={13} color={chat.paused ? t.danger : t.dim} numberOfLines={1} style={{ flexShrink: 1 }}>{status}</T></View></View></Pressable>} right={ok && !chat.paused ? <><IconButton name="call-outline" label="Voice call" onPress={() => void call.start(peer, false)} /><IconButton name="videocam-outline" label="Video call" size={25} onPress={() => void call.start(peer, true)} /></> : undefined}>
    <NetBanner />{!!chat.paused && <Notice onPress={() => router.push(`/verify/${peer}`)} action="Review">{name}’s security key changed. Sending is paused until you review it.</Notice>}
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <View style={{ flex: 1, backgroundColor: t.chat }}>
        <Backdrop bg={bg} />
        {/* Always there, also while empty: it learns about the keyboard only when that moves, so it must exist before. */}
        <Animated.View style={veiled}><FlashList ref={list} renderScrollComponent={ChatScroll} onLoad={drawn} onLayout={toEnd} onContentSizeChange={toEnd} onScroll={moved} scrollEventThrottle={100} onScrollEndDrag={scrolled} onMomentumScrollEnd={scrolled} data={rows} keyExtractor={(x) => ('day' in x ? 'd' + x.day : x.m.id)} getItemType={(x) => ('day' in x ? 'day' : x.m.att ? x.m.att.kind : 'text')} maintainVisibleContentPosition={{ startRenderingFromBottom: true }} onStartReached={() => { if (lines.length >= limit) setLimit(lines.length + PAGE); }} keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 8, paddingBottom: 12 }}
          renderItem={({ item }) => 'day' in item ? <View style={{ alignSelf: 'center', marginTop: 14, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 14, backgroundColor: t.raised }}><T size={13} weight="500" dim>{item.day}</T></View> : <Bubble key={rowKey(item.m)} m={item.m} name={name} first={item.first} last={item.last} onHold={setHeld} onReply={ok ? answer : undefined} onLove={ok ? love : undefined} />} /></Animated.View>
        {!rows.length && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}><Empty title={`You and ${name}`} note="Messages here are encrypted on your phones. Compare safety numbers to confirm you’re really talking to each other." /></View>}
        {away && <View style={{ position: 'absolute', right: 14, bottom: 14, borderRadius: 24, backgroundColor: t.high, elevation: 4 }}><IconButton name="chevron-down" label="Jump to latest" onPress={jump} /></View>}
      </View>
      <KeyboardStickyView offset={{ opened: insets.bottom }}>{ok ? <View style={{ backgroundColor: t.bg, paddingHorizontal: 8, paddingVertical: 8, gap: 8 }}>
        {reply && <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 4, borderRadius: 16, overflow: 'hidden', backgroundColor: t.raised }}><View style={{ width: 4, alignSelf: 'stretch', backgroundColor: reply.mine ? t.accent : t.calm }} /><View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 8 }}><T size={13.5} weight="600" color={reply.mine ? t.accent : t.calm}>Replying to {reply.mine ? 'yourself' : name}</T><T size={14} dim numberOfLines={1}>{reply.text || 'Attachment'}</T></View><IconButton name="close" label="Cancel reply" onPress={() => setReply(null)} /></View>}
        <Composer input={input} send={send} busy={busy} openSheet={() => setSheet(true)} camera={() => (callUses('camera') ? ask('Your camera is in the call', 'You can take photos after it.') : void attach(takePhoto)())} openGifs={() => setGifs(true)} sendVoice={(uri, ms, wave) => attach(() => prepareVoice(uri, ms, wave))()} />
      </View> : <Notice tone="plain">{chat.state === 'outgoing' ? `Waiting for ${name} to accept your request.` : 'You can’t message this person any more.'}</Notice>}</KeyboardStickyView>
    </View>
    <Sheet open={sheet} close={() => setSheet(false)}><View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6 }}><Tile icon="images" title="Photo or video" tint={['#7A4BE8', '#C2247A']} onPress={attach(pickPhotoOrVideo)} /><Tile icon="camera" title="Camera" tint={['#E0457B', '#D9551E']} onPress={attach(takePhoto)} /><Tile icon="document" title="Document" tint={['#2F7BE8', '#0E8C9C']} onPress={attach(pickDocument)} /><Tile icon="happy" title="GIF" tint={['#0B8F86', '#3E8E2E']} onPress={() => { setSheet(false); setGifs(true); }} /></View>
      <T size={13.5} dim style={{ textAlign: 'center', paddingHorizontal: 8 }}>Location is removed from photos and videos. Documents are sent unchanged and may contain hidden details, such as the author’s name.</T></Sheet>
    <Sheet open={!!held} close={() => setHeld(null)}>{held && <>
      {held.kind === 'msg' && ok && <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 6, borderRadius: 30, backgroundColor: t.raised }}>{EMOJI.map((e) => { const on = held.reactions.some((r) => r.mine && r.emoji === e); return <Pressable key={e} accessibilityRole="button" accessibilityLabel={`React ${e}`} accessibilityState={{ selected: on }} onPress={() => verb(() => engine.react(peer, held.id, on ? '' : e))} style={({ pressed }) => ({ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: on ? t.high : 'transparent', transform: [{ scale: pressed ? 1.25 : 1 }] })}><T size={27} style={{ lineHeight: 36 }}>{e}</T></Pressable>; })}</View>}
      <Group>
        {held.kind === 'msg' && ok && <Row icon="arrow-undo-outline" title="Reply" right={<View />} onPress={() => { const m = held; setHeld(null); setTimeout(() => answer(m), 250); }} />}
        {held.kind === 'msg' && (!held.att || (!!held.att.file && held.att.state !== 'tampered')) && <Row icon="arrow-redo-outline" title="Forward" right={<View />} onPress={() => { const m = held; setHeld(null); setTimeout(() => setPassing(m), 250); }} />}
        {held.att && (held.att.kind === 'photo' || held.att.kind === 'video') && !!held.att.file && held.att.state !== 'tampered' && <Row icon="download-outline" title="Save to device" note="Goes to your gallery, where other apps can see it" right={<View />} onPress={() => save(held.att!)} />}
        {held.kind === 'msg' && !!held.text && <Row icon="copy-outline" title="Copy text" right={<View />} onPress={() => { void Clipboard.setStringAsync(held.text); setHeld(null); }} />}
        {!!link && <Row icon="open-outline" title="Open link" right={<View />} onPress={() => { setHeld(null); setTimeout(() => openLink(link), 250); }} />}
        {!!held.mine && held.kind === 'msg' && <Row icon="information-circle-outline" title={STATE[held.state][1]} note={`${day(held.at)}, ${time(held.at)}`} />}
      </Group>
      <Group><Row icon="trash-outline" danger title="Delete for me" onPress={() => verb(() => engine.deleteForMe(held.id))} />
        {!!held.mine && held.kind === 'msg' && <Row icon="trash-bin-outline" danger title="Delete for both" note="Asks their app to delete it too. They may already have seen or saved it." onPress={() => verb(() => engine.deleteForEveryone(held.id))} />}</Group></>}</Sheet>
    <Sheet open={gifs} close={() => setGifs(false)}><T size={20} weight="700" accessibilityRole="header">GIFs</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: 8 }}>{GIFS.map((g) => <Pressable key={g.id} accessibilityRole="button" accessibilityLabel={`Send GIF ${g.name}`} onPress={attach(() => builtInGif(g.src))} style={({ pressed }) => ({ width: '33.33%', paddingHorizontal: 4, opacity: pressed ? 0.7 : 1 })}><Image source={g.src} contentFit="cover" style={{ width: '100%', aspectRatio: 1, borderRadius: 18 }} /></Pressable>)}</View>
      <Group note="These GIFs are part of Sotto, so nobody learns what you look for. To send others, choose a GIF from your phone."><Row icon="images-outline" title="GIF from your phone" onPress={attach(pickPhotoOrVideo)} /></Group></Sheet>
    <Forward m={passing} close={() => setPassing(null)} send={forward} />
  </Screen>;
}
function Forward({ m, close, send }: { m: Line | null; close: () => void; send: (m: Line, to: string) => void }) {
  const t = useTheme(); const list = useQuery(() => db.all<Chat>("SELECT * FROM chats WHERE state = 'accepted' ORDER BY coalesce(nick, username) COLLATE NOCASE"), []);
  return <Sheet open={!!m} close={close}><T size={20} weight="700" accessibilityRole="header">Forward to</T><Group>{(list ?? []).map((c) => <Row key={c.peer} title={nameOf(c)} note={c.nick ? c.username : undefined} right={<Ionicons name="send" size={18} color={t.accent} />} onPress={() => { if (m) send(m, c.peer); }} />)}</Group></Sheet>;
}
function Tile({ icon, title, tint, onPress }: { icon: Icon; title: string; tint: [string, string]; onPress: () => void }) {
  const t = useTheme(); return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, opacity: pressed ? 0.7 : 1 })}><View style={[{ width: 64, height: 64, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }, fill(`linear-gradient(145deg, ${tint[0]}, ${tint[1]})`)]}><Ionicons name={icon} size={28} color="#fff" /></View><T size={14} weight="500" style={{ textAlign: 'center' }}>{title}</T></Pressable>;
}
function Sheet({ open, close, children }: { open: boolean; close: () => void; children: ReactNode }) {
  const t = useTheme(); const { height } = useWindowDimensions(); const i = useSafeAreaInsets();
  const covered = useCallOnTop();
  return <Modal visible={open && !covered} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}><Pressable accessibilityRole="button" accessibilityLabel="Close" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: t.shade }} onPress={close} /><View pointerEvents="none" style={{ flex: 1 }} /><Animated.View entering={SlideInDown.springify().damping(24).stiffness(260)} accessibilityViewIsModal style={{ backgroundColor: t.bg, paddingHorizontal: 16, paddingTop: 10, gap: 14, paddingBottom: 18 + i.bottom, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderTopWidth: 1, borderColor: t.line, elevation: 24, maxHeight: height * 0.82 }}><View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.high, marginBottom: 4 }} /><ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>{children}</ScrollView></Animated.View></Modal>;
}
function Pulse() { const t = useTheme(); const o = useSharedValue(1); useEffect(() => { o.value = withRepeat(withTiming(0.25, { duration: 700 }), -1, true); }, [o]); const st = useAnimatedStyle(() => ({ opacity: o.value })); return <Animated.View style={[{ width: 11, height: 11, borderRadius: 6, backgroundColor: t.danger }, st]} />; }
function Composer({ input, send, busy, openSheet, camera, openGifs, sendVoice }: { input: RefObject<ComponentRef<typeof TextInput> | null>; send: (x: string) => Promise<boolean>; busy: boolean; openSheet: () => void; camera: () => void; openGifs: () => void; sendVoice: (uri: string, ms: number, wave: string) => void }) {
  // The text lives here, not in the screen, so typing redraws this bar and nothing else.
  const t = useTheme(); const [text, setText] = useState(''), [recording, setRecording] = useState(false);
  const go = () => { const x = text.trim(); if (!x) return; setText(''); void send(x).then((ok) => { if (!ok) setText((now) => now || x); }); };
  const begin = async () => { if (callUses('microphone')) return ask('You’re in a call', 'Voice notes can be recorded after it.'); try { if ((await requestRecordingPermissionsAsync()).granted) setRecording(true); else ask('Microphone is off', 'Allow microphone access in system settings to record a voice note.'); } catch { ask('Couldn’t start recording'); } };
  if (recording) return <Recorder done={(v) => { setRecording(false); if (v) sendVoice(v.uri, v.ms, v.wave); }} />;
  return <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}><View style={[PILL, { backgroundColor: t.raised, alignItems: 'flex-end' }]}>{busy ? <View style={{ width: 46, height: 50, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.accent} accessibilityLabel="Preparing file" /></View> : <View style={{ paddingVertical: 2 }}><IconButton name="add" size={27} color={t.dim} label="Attach" onPress={openSheet} /></View>}
    <TextInput ref={input} accessibilityLabel="Message" placeholder="Message" placeholderTextColor={t.dim} cursorColor={t.accent} selectionColor={t.accent + '66'} value={text} onChangeText={setText} multiline maxLength={8000} testID="message" style={{ flex: 1, minHeight: 50, maxHeight: 150, color: t.text, fontFamily: 'Figtree', paddingHorizontal: 6, paddingVertical: 13, fontSize: 17 }} />
    {!text && !busy && <View style={{ paddingVertical: 2, flexDirection: 'row' }}><Pressable accessibilityRole="button" accessibilityLabel="GIFs" onPress={openGifs} hitSlop={4} style={{ width: 40, height: 46, alignItems: 'center', justifyContent: 'center' }}><View style={{ borderWidth: 1.8, borderColor: t.dim, borderRadius: 7, paddingHorizontal: 4, paddingVertical: 1 }}><RNText allowFontScaling={false} style={{ fontFamily: 'Figtree', fontWeight: '700', fontSize: 11.5, color: t.dim }}>GIF</RNText></View></Pressable><IconButton name="camera-outline" color={t.dim} label="Take a photo" onPress={camera} /></View>}</View>
    {text.trim() ? <Main key="send" icon="send" label="Send" onPress={go} /> : <Main key="mic" icon="mic" label="Record a voice note" onPress={() => void begin()} off={busy} />}</View>;
}
const PILL = { flex: 1, minHeight: 50, borderRadius: 25, flexDirection: 'row', paddingHorizontal: 4 } as const;
function Main({ icon, label, onPress, off = false }: { icon: Icon; label: string; onPress: () => void; off?: boolean }) {
  const t = useTheme(); return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={off} onPress={onPress} style={({ pressed }) => [{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.5 : 1, transform: [{ scale: pressed ? 0.88 : 1 }] }, fill(t.sun)]}><Ionicons name={icon} size={23} color={t.onSun} /></Pressable>;
}
/** Exists only while recording: the recorder reports ten times a second, which would otherwise redraw the bar all the time. */
function Recorder({ done }: { done: (v: { uri: string; ms: number; wave: string } | null) => void }) {
  const t = useTheme(); const rec = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true }); const st = useAudioRecorderState(rec, 100); const levels = useRef<number[]>([]); const [recent, setRecent] = useState<number[]>([]); const ending = useRef(false); const talking = useTalking();
  // A recording must never run on into a call.
  useEffect(() => { if (talking) void end(false).then(() => ask('Recording stopped', 'It was discarded because of the call.')); }, [talking]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st.isRecording && st.metering !== undefined && levels.current.length < 36_000) { levels.current.push(st.metering); setRecent(levels.current.slice(-32)); } }, [st.durationMillis, st.isRecording, st.metering]);
  // Both calls name playsInSilentMode: leaving it out turns it off, and voice notes then stay silent on a phone set to vibrate.
  const quiet = () => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  useEffect(() => { let live = true; void (async () => { try { await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); if (!live) return; rec.record(); void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); } catch { if (live) { ask('Couldn’t start recording'); void quiet().catch(() => {}); done(null); } } })(); return () => { live = false; if (!ending.current) void quiet().catch(() => {}); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const end = async (keep: boolean) => { if (ending.current) return; ending.current = true; const ms = Math.round(st.durationMillis), wave = bars(levels.current); let uri: string | null = null; try { await rec.stop(); uri = rec.uri; await quiet(); } catch { uri = null; if (keep) ask('Couldn’t save the recording'); } done(uri && keep && ms > 500 ? { uri, ms, wave } : null); };
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={[PILL, { backgroundColor: t.raised, alignItems: 'center', gap: 10 }]}><IconButton name="trash-outline" label="Discard recording" color={t.danger} onPress={() => void end(false)} /><Pulse /><T weight="600" accessibilityLabel={`Recording ${clock(st.durationMillis)}`}>{clock(st.durationMillis)}</T>
    <View importantForAccessibility="no-hide-descendants" style={{ flex: 1, height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, overflow: 'hidden', marginRight: 14 }}>{recent.map((x, i) => <View key={i} style={{ width: 3, height: 4 + Math.min(1, Math.max(0, (x + 50) / 45)) * 26, borderRadius: 2, backgroundColor: t.accent }} />)}</View></View><Main icon="send" label="Send voice note" onPress={() => void end(true)} /></View>;
}

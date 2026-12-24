import Ionicons from '@expo/vector-icons/Ionicons';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Att, Chat, Msg } from '../../core/db.ts';
import { act, db, engine, useQuery } from '../../lib/app.ts';
import { MediaError, pickDocument, pickPhotoOrVideo, prepareVoice, takePhoto } from '../../lib/media.ts';
import { Bubble, type Line } from '../../ui/Bubble.tsx';
import { Avatar, Empty, IconButton, Loading, NetBanner, Notice, Row, Screen, T, clock, day, useTheme } from '../../ui/kit.tsx';

const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const PAGE = 60;
async function load(peer: string, n: number): Promise<Line[]> {
  const ms = (await db.all<Msg & { quoted: string | null; quotedMine: number | null }>(`SELECT m.*, CASE WHEN q.kind = 'msg' THEN coalesce(nullif(q.text, ''), 'Attachment') END quoted, q.mine quotedMine FROM messages m LEFT JOIN messages q ON q.id = m.reply_to AND q.peer = m.peer WHERE m.peer = ? ORDER BY m.at DESC, m.rowid DESC LIMIT ?`, peer, n)).reverse();
  const ids = JSON.stringify(ms.map((m) => m.id));
  const as = new Map((await db.all<Att>('SELECT * FROM attachments WHERE msg_id IN (SELECT value FROM json_each(?))', ids)).map((a) => [a.msg_id, a]));
  const rs = await db.all<{ target: string; mine: number; emoji: string }>('SELECT * FROM reactions WHERE target IN (SELECT value FROM json_each(?))', ids);
  return ms.map((m) => ({ ...m, att: as.get(m.id) ?? null, reactions: rs.filter((r) => r.target === m.id) }));
}
export default function ChatScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const t = useTheme(); const insets = useSafeAreaInsets();
  const [limit, setLimit] = useState(PAGE), [text, setText] = useState(''), [reply, setReply] = useState<Line | null>(null), [held, setHeld] = useState<Line | null>(null), [sheet, setSheet] = useState(false), [busy, setBusy] = useState(false);
  const chat = useQuery(() => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer), [peer], peer); const lines = useQuery(() => load(peer, limit), [peer, limit], peer);
  const seen = useCallback(() => { if (AppState.currentState === 'active') void act(() => engine.markRead(peer)); }, [peer]);
  // Stay at the newest message when one arrives or the keyboard opens, unless the user has scrolled up. Only their own scrolling changes this.
  const list = useRef<FlashListRef<Line | string>>(null), follow = useRef(true);
  const toEnd = useCallback(() => { if (follow.current) requestAnimationFrame(() => { void list.current?.scrollToEnd({ animated: false }); }); }, []);
  const scrolled = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => { const { contentOffset: o, contentSize: c, layoutMeasurement: v } = e.nativeEvent; follow.current = c.height - o.y - v.height < 120; }, []);
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => { if (focused && lines?.some((l) => !l.mine && !l.read)) seen(); const s = AppState.addEventListener('change', (x) => { if (x === 'active' && focused) seen(); }); return () => s.remove(); }, [lines, focused, seen]);
  const rows = useMemo(() => { const out: (Line | string)[] = []; let d = ''; for (const l of lines ?? []) { const x = day(l.at); if (x !== d) out.push((d = x)); out.push(l); } return out; }, [lines]);
  if (chat === undefined || !lines) return <Screen title=""><Loading /></Screen>;
  if (!chat) return <Screen title="Chat"><Empty icon="chatbubble-outline" title="This chat is gone" note="It may have been removed." /></Screen>;
  const send = () => { const x = text.trim(); if (!x) return; follow.current = true; setText(''); const r = reply?.id; setReply(null); void act(() => engine.sendText(peer, x.slice(0, 8000), r)).catch(() => { setText(x); Alert.alert('Couldn’t save your message'); }); };
  const attach = (f: () => Promise<Parameters<typeof engine.sendFile>[1] | null>) => async () => { setSheet(false); setBusy(true); try { const a = await f(); if (a) { follow.current = true; const r = reply?.id; setReply(null); await act(() => engine.sendFile(peer, a, '', r)); } } catch (e) { Alert.alert('Couldn’t attach that', e instanceof MediaError ? e.message : 'Try a different file.'); } finally { setBusy(false); } };
  const verb = (f: () => Promise<unknown>) => { setHeld(null); void act(f); };
  return <Screen title={chat.username} right={<><Avatar name={chat.username} size={36} /><IconButton name="ellipsis-vertical" label={`Details for ${chat.username}`} onPress={() => router.push(`/contact/${peer}`)} /></>}>
    <NetBanner />{!!chat.paused && <Notice onPress={() => router.push(`/verify/${peer}`)} action="Review">{chat.username}’s security key changed. Sending is paused until you review it.</Notice>}
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={insets.top}>
      {rows.length ? <FlashList ref={list} onLayout={toEnd} onContentSizeChange={toEnd} onScrollEndDrag={scrolled} onMomentumScrollEnd={scrolled} data={rows} keyExtractor={(x) => (typeof x === 'string' ? 'd' + x : x.id)} getItemType={(x) => (typeof x === 'string' ? 'day' : x.att ? x.att.kind : 'text')} maintainVisibleContentPosition={{ startRenderingFromBottom: true, autoscrollToBottomThreshold: 0.2 }} onStartReached={() => { if (lines.length >= limit) setLimit(limit + PAGE); }} keyboardDismissMode="interactive" contentContainerStyle={{ paddingVertical: 8 }}
        renderItem={({ item }) => typeof item === 'string' ? <T size={12} dim style={{ textAlign: 'center', marginVertical: 10 }}>{item}</T> : <Bubble m={item} onHold={setHeld} />} />
        : <Empty icon="lock-closed-outline" title={`You and ${chat.username}`} note="Messages here are encrypted on your phones. Compare safety numbers to confirm you’re really talking to each other." />}
      {chat.state === 'accepted' ? <View style={{ borderTopWidth: 1, borderColor: t.line, padding: 8, gap: 6 }}>
        {reply && <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 10 }}><View style={{ flex: 1, borderLeftWidth: 3, borderColor: t.calm, paddingLeft: 8 }}><T size={13} color={t.calm}>Replying to {reply.mine ? 'yourself' : chat.username}</T><T size={13} dim numberOfLines={1}>{reply.text || 'Attachment'}</T></View><IconButton name="close" label="Cancel reply" onPress={() => setReply(null)} /></View>}
        <Composer text={text} setText={setText} send={send} busy={busy} openSheet={() => setSheet(true)} sendVoice={(uri, ms) => attach(() => prepareVoice(uri, ms))()} />
      </View> : <Notice tone="plain">{chat.state === 'outgoing' ? `Waiting for ${chat.username} to accept your request.` : 'You can’t message this person any more.'}</Notice>}
    </KeyboardAvoidingView>
    <Sheet open={sheet} close={() => setSheet(false)}><Row icon="images-outline" title="Photo or video" note="Location data is removed" onPress={attach(pickPhotoOrVideo)} /><Row icon="camera-outline" title="Take a photo" onPress={attach(takePhoto)} /><Row icon="document-outline" title="Document" note="Sent unchanged. It may contain hidden details such as the author’s name." onPress={attach(pickDocument)} /></Sheet>
    <Sheet open={!!held} close={() => setHeld(null)}>{held && <>
      {held.kind === 'msg' && chat.state === 'accepted' && <><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{EMOJI.map((e) => { const on = held.reactions.some((r) => r.mine && r.emoji === e); return <Pressable key={e} accessibilityRole="button" accessibilityLabel={`React ${e}`} accessibilityState={{ selected: on }} onPress={() => verb(() => engine.react(peer, held.id, on ? '' : e))} style={{ padding: 8, borderRadius: 14, backgroundColor: on ? t.mine : 'transparent' }}><T size={26}>{e}</T></Pressable>; })}</View>
        <Row icon="arrow-undo-outline" title="Reply" onPress={() => { setReply(held); setHeld(null); }} /></>}
      <Row icon="trash-outline" title="Delete for me" onPress={() => verb(() => engine.deleteForMe(held.id))} />
      {!!held.mine && held.kind === 'msg' && <Row icon="trash-bin-outline" danger title="Delete for everyone" note="Asks their app to delete it too. They may already have seen or saved it." onPress={() => verb(() => engine.deleteForEveryone(held.id))} />}</>}</Sheet>
  </Screen>;
}
function Sheet({ open, close, children }: { open: boolean; close: () => void; children: React.ReactNode }) {
  const t = useTheme(); const i = useSafeAreaInsets();
  return <Modal visible={open} transparent animationType="slide" onRequestClose={close}><Pressable accessibilityRole="button" accessibilityLabel="Close" style={{ flex: 1, backgroundColor: '#0008' }} onPress={close} /><View accessibilityViewIsModal style={{ backgroundColor: t.bg, padding: 18, gap: 10, paddingBottom: 18 + i.bottom, borderTopLeftRadius: 26, borderTopRightRadius: 26 }}>{children}</View></Modal>;
}
function Composer({ text, setText, send, busy, openSheet, sendVoice }: { text: string; setText: (x: string) => void; send: () => void; busy: boolean; openSheet: () => void; sendVoice: (uri: string, ms: number) => void }) {
  const t = useTheme(); const rec = useAudioRecorder(RecordingPresets.HIGH_QUALITY); const st = useAudioRecorderState(rec, 250);
  const begin = async () => { try { if (!(await requestRecordingPermissionsAsync()).granted) return Alert.alert('Microphone is off', 'Allow microphone access in system settings to record a voice note.'); await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); rec.record(); } catch { Alert.alert('Couldn’t start recording'); } };
  const end = async (keep: boolean) => { const ms = Math.round(st.durationMillis); await rec.stop(); await setAudioModeAsync({ allowsRecording: false }); if (rec.uri && keep && ms > 500) sendVoice(rec.uri, ms); };
  if (st.isRecording) return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><IconButton name="trash-outline" label="Discard recording" color={t.danger} onPress={() => void end(false)} /><Ionicons name="radio-button-on" size={16} color={t.danger} /><T style={{ flex: 1 }} accessibilityLiveRegion="polite">Recording {clock(st.durationMillis)}</T><IconButton name="arrow-up" filled label="Send voice note" onPress={() => void end(true)} /></View>;
  return <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>{busy ? <View style={{ width: 46, height: 46, justifyContent: 'center' }}><ActivityIndicator color={t.accent} accessibilityLabel="Preparing file" /></View> : <IconButton name="add" label="Attach" onPress={openSheet} />}
    <TextInput accessibilityLabel="Message" placeholder="Message" placeholderTextColor={t.dim} cursorColor={t.accent} value={text} onChangeText={setText} multiline maxLength={8000} testID="message" style={{ flex: 1, minHeight: 46, maxHeight: 140, color: t.text, backgroundColor: t.raised, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 11, fontSize: 16 }} />
    {text.trim() ? <IconButton name="arrow-up" filled label="Send" onPress={send} /> : <IconButton name="mic-outline" label="Record a voice note" onPress={() => void begin()} disabled={busy} />}</View>;
}

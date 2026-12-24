import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import type { Att, Msg } from '../core/db.ts';
import { act, engine } from '../lib/app.ts';
import { openCopy, photoData } from '../lib/media.ts';
import { T, bytes, clock, time, useTheme } from './kit.tsx';

export type Line = Msg & { att: Att | null; reactions: { mine: number; emoji: string }[]; quoted: string | null; quotedMine: number | null };
const STATE = { queued: ['time-outline', 'Waiting to send'], sent: ['checkmark', 'Sent'], delivered: ['checkmark-done', 'Delivered'], read: ['checkmark-done', 'Read'], failed: ['alert-circle', 'Not sent'], expired: ['alert-circle-outline', 'Not delivered'], received: ['checkmark', ''] } as const;
const NOTE: Partial<Record<Att['state'], string>> = { queued: 'Waiting to upload', uploading: 'Uploading…', remote: 'Downloading…', failed: 'Couldn’t transfer. Tap to retry.', tampered: 'This file was altered on the way and was discarded.', gone: 'No longer available', cleared: 'Removed from this phone' };

export const Bubble = memo(function Bubble({ m, onHold }: { m: Line; onHold: (m: Line) => void }) {
  const t = useTheme(); const mine = !!m.mine;
  if (m.kind === 'key_changed' || m.kind === 'timer') return <View style={{ alignSelf: 'center', maxWidth: '86%', margin: 8, padding: 10, borderRadius: 12, backgroundColor: m.kind === 'timer' ? t.raised : t.warnBg }}><T size={13} style={{ textAlign: 'center' }}>{m.kind === 'timer' ? `${mine ? 'You' : 'They'} ${Number(m.text) ? `set messages to disappear after ${ttlName(Number(m.text))}` : 'turned off disappearing messages'}.` : 'This person’s security key changed. They may have a new phone, or someone may be intercepting messages. Compare safety numbers to be sure.'}</T></View>;
  const body = m.kind === 'deleted' ? 'Message deleted' : m.kind === 'unreadable' ? 'This message couldn’t be decrypted. Asking for it again.' : m.text;
  const st = STATE[m.state];
  return <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', paddingHorizontal: 12, paddingVertical: 3 }}>
    <Pressable onLongPress={() => onHold(m)} accessibilityHint="Hold for more actions" accessible={!m.att} accessibilityLabel={`${mine ? 'You' : 'They'}: ${body}. ${time(m.at)}. ${mine ? st[1] : ''}`}
      style={{ maxWidth: '82%', padding: 10, gap: 6, borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6, backgroundColor: mine ? t.mine : t.theirs, borderWidth: t.dark ? 0 : 1, borderColor: t.line }}>
      {m.reply_to && <View style={{ borderLeftWidth: 3, borderColor: t.calm, paddingLeft: 8 }}><T size={13} color={t.calm}>{m.quotedMine === null ? 'Reply' : m.quotedMine ? 'You' : 'Them'}</T><T size={13} dim numberOfLines={2}>{m.quoted ?? 'Original message not available'}</T></View>}
      {m.att && <Attachment a={m.att} />}
      {!!body && <T selectable={false} dim={m.kind !== 'msg'} style={m.kind !== 'msg' && { fontStyle: 'italic' }}>{body}</T>}
      <View style={{ flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4 }}>{m.ttl > 0 && <Ionicons name="timer-outline" size={13} color={t.dim} />}<T size={11} dim>{time(m.at)}</T>{mine && m.kind === 'msg' && <Ionicons name={st[0]} size={15} color={m.state === 'read' ? t.calm : m.state === 'failed' || m.state === 'expired' ? t.danger : t.dim} />}</View>
    </Pressable>
    {m.reactions.length > 0 && <View accessible accessibilityLabel={`Reactions: ${m.reactions.map((r) => r.emoji).join(' ')}`} style={{ flexDirection: 'row', marginTop: -6, marginHorizontal: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: t.raised, borderWidth: 1, borderColor: t.line }}><T size={14}>{m.reactions.map((r) => r.emoji).join(' ')}</T></View>}
    {m.state === 'failed' && !!m.mine && <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void act(() => engine.retry(m.id))}><T size={13} color={t.danger}>Not sent. Tap to retry.</T></Pressable>}
  </View>;
});
export const ttlName = (s: number) => ({ 60: '1 minute', 3600: '1 hour', 86400: '1 day', 604800: '1 week' } as Record<number, string>)[s] ?? `${s} seconds`;

function Attachment({ a }: { a: Att }) {
  const t = useTheme(); const local = !!a.file && a.state !== 'tampered'; const note = NOTE[a.state]; const [busy, setBusy] = useState(false);
  const retry = a.state === 'failed' ? () => void act(() => engine.retry(a.msg_id)) : undefined;
  if (a.kind === 'photo' || a.kind === 'video') {
    const ratio = Math.min(1.8, Math.max(0.6, (a.width ?? 4) / (a.height ?? 3)));
    return <Pressable accessibilityRole="button" accessibilityLabel={`${a.kind === 'photo' ? 'Photo' : `Video, ${clock(a.duration_ms ?? 0)}`}. ${note ?? 'Open'}`} onPress={local ? () => router.push(`/photo/${a.msg_id}`) : retry} style={{ width: 240, aspectRatio: ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
      <Picture a={a} />{a.kind === 'video' && local && <View style={{ backgroundColor: '#000A', borderRadius: 24, padding: 10 }}><Ionicons name="play" size={26} color="#fff" /></View>}
      {!!note && <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 6, backgroundColor: '#000B', flexDirection: 'row', gap: 6, alignItems: 'center' }}>{(a.state === 'uploading' || a.state === 'remote') && <ActivityIndicator size="small" color="#fff" />}<T size={12} color="#fff" style={{ flexShrink: 1 }}>{note}</T></View>}</Pressable>;
  }
  if (a.kind === 'voice' && local) return <Voice a={a} note={note} />;
  const open = async () => { setBusy(true); let c: Awaited<ReturnType<typeof openCopy>> | null = null; try { c = await openCopy(a); await Sharing.shareAsync(c.uri, { mimeType: a.mime }); } catch { Alert.alert('Couldn’t open this file'); } finally { setBusy(false); const x = c; if (x) setTimeout(() => x.close(), 60_000); } };
  const ask = () => Alert.alert('Open outside Sotto?', 'Another app will get a copy that Sotto can no longer protect.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Open', onPress: () => void open() }]);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${a.name ?? 'File'}, ${bytes(a.size)}. ${note ?? 'Open'}`} onPress={local ? ask : retry} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200 }}>{busy ? <ActivityIndicator color={t.calm} /> : <Ionicons name={a.kind === 'voice' ? 'mic' : 'document-outline'} size={28} color={t.calm} />}<View style={{ flexShrink: 1 }}><T numberOfLines={2}>{a.name ?? 'Voice note'}</T><T size={12} dim>{note ?? bytes(a.size)}</T></View></Pressable>;
}
/** The blurred preview shows at once; the real picture is decrypted into memory only, never to disk. */
function Picture({ a }: { a: Att }) {
  const [src, setSrc] = useState<string | null>(null); const show = a.kind === 'photo' && !!a.file;
  useEffect(() => { let live = true; setSrc(null); if (show) photoData(a).then((d) => { if (live) setSrc(d); }, () => {}); return () => { live = false; }; }, [a.msg_id, a.file]);
  const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
  // Not the "placeholder" option: it ignores cachePolicy and writes the decrypted preview to a disk cache.
  return <>{!!a.thumb && <Image source={{ uri: `data:image/jpeg;base64,${a.thumb}` }} cachePolicy="memory" contentFit="cover" blurRadius={src ? 0 : 3} style={fill} />}
    {src && <Image source={{ uri: src }} cachePolicy="memory" contentFit="cover" transition={150} style={fill} />}</>;
}
function Voice({ a, note }: { a: Att; note?: string }) {
  const t = useTheme(); const player = useAudioPlayer(null); const s = useAudioPlayerStatus(player); const [copy, setCopy] = useState<Awaited<ReturnType<typeof openCopy>> | null>(null);
  useEffect(() => () => copy?.close(), [copy]);
  useEffect(() => { if (s.didJustFinish) { player.pause(); void player.seekTo(0); } }, [s.didJustFinish]);
  const toggle = async () => { if (s.playing) return player.pause(); try { if (!copy) { const c = await openCopy(a); setCopy(c); player.replace({ uri: c.uri }); } player.play(); } catch { Alert.alert('Couldn’t play this voice note'); } };
  const total = a.duration_ms ?? 0; const at = s.playing || s.currentTime ? s.currentTime * 1000 : 0;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, width: 220 }}><Pressable accessibilityRole="button" accessibilityLabel={`${s.playing ? 'Pause' : 'Play'} voice note, ${clock(total)}`} onPress={toggle} hitSlop={6} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={s.playing ? 'pause' : 'play'} size={22} color={t.onAccent} /></Pressable>
    <View style={{ flex: 1, gap: 4 }}><View style={{ height: 4, borderRadius: 2, backgroundColor: t.line }}><View style={{ height: 4, borderRadius: 2, backgroundColor: t.calm, width: `${total ? Math.min(100, (at / total) * 100) : 0}%` }} /></View><T size={12} dim>{note ?? clock(at || total)}</T></View></View>;
}

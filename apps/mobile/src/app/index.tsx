import Ionicons from '@expo/vector-icons/Ionicons';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { type Chat, type Msg, nameOf } from '../core/db.ts';
import { act, api, db, useQuery } from '../lib/app.ts';
import { STATE } from '../ui/Bubble.tsx';
import { ask } from '../ui/Dialog.tsx';
import { Avatar, Button, Empty, type Icon, IconButton, Loading, NetBanner, Screen, T, day, time, useTheme } from '../ui/kit.tsx';
import { Logo } from '../ui/Logo.tsx';

type Item = Chat & Partial<Pick<Msg, 'text' | 'at' | 'mine'>> & { mkind: Msg['kind'] | null; mstate: Msg['state'] | null; akind: string | null; unread: number };
const FILE: Record<string, [Icon, string]> = { photo: ['image', 'Photo'], gif: ['happy', 'GIF'], video: ['videocam', 'Video'], document: ['document', 'Document'], voice: ['mic', 'Voice note'] };
export const preview = (m: { mkind: Msg['kind'] | null; text?: string | null; akind: string | null }) => m.mkind === 'deleted' ? 'Message deleted' : m.mkind === 'unreadable' ? 'Waiting for this message' : m.mkind === 'key_changed' ? 'Security key changed' : m.mkind === 'timer' ? 'Message timer changed' : m.text || FILE[m.akind ?? '']?.[1] || 'Say hello';

export default function Chats() {
  const t = useTheme(); const [find, setFind] = useState('');
  const all = useQuery(() => db.all<Item>(`SELECT c.*, m.text, m.at, m.mine, m.kind mkind, m.state mstate, CASE WHEN a.mime = 'image/gif' THEN 'gif' ELSE a.kind END akind, (SELECT count(*) FROM messages u WHERE u.peer = c.peer AND u.read = 0 AND u.mine = 0) unread
    FROM chats c LEFT JOIN messages m ON m.id = (SELECT id FROM messages x WHERE x.peer = c.peer ORDER BY x.at DESC, x.rowid DESC LIMIT 1) LEFT JOIN attachments a ON a.msg_id = m.id WHERE c.state <> 'blocked' ORDER BY c.state = 'incoming' DESC, m.at DESC NULLS LAST, c.username`), []);
  const list = all?.filter((c) => c.username.includes(find.trim().toLowerCase()) || !!c.nick?.toLowerCase().includes(find.trim().toLowerCase()));
  const go = (f: () => Promise<unknown>) => act(f).catch(() => ask('Couldn’t do that', 'Check your connection and try again.'));
  return <Screen back={false} header={<View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 10 }}><Logo size={38} /><T size={28} weight="700" accessibilityRole="header">Sotto</T></View>} right={<IconButton name="settings-outline" label="Settings" onPress={() => router.push('/settings')} />}>
    <NetBanner />
    {!all ? <Loading /> : !all.length ? <Empty title="It’s quiet in here" note="Add someone by their username to start talking."><Button icon="person-add" title="Add someone" onPress={() => router.push('/add')} /></Empty> : <>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 8, paddingLeft: 16, borderRadius: 24, minHeight: 48, backgroundColor: t.raised }}><Ionicons name="search" size={19} color={t.dim} /><TextInput accessibilityLabel="Search chats" placeholder="Search chats" placeholderTextColor={t.dim} cursorColor={t.accent} value={find} onChangeText={setFind} autoCapitalize="none" autoCorrect={false} style={{ flex: 1, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, fontFamily: 'Figtree', fontSize: 16.5, color: t.text }} />{!!find && <IconButton name="close-circle" color={t.dim} size={20} label="Clear search" onPress={() => setFind('')} />}</View>
      {!list!.length ? <Empty icon="search" title="No chats found" note={`Nobody in your chats matches “${find.trim()}”.`} /> : <FlashList data={list} keyExtractor={(c) => c.peer} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 110 }} renderItem={({ item: c }) => c.state === 'incoming' ? <Request c={c} go={go} /> : <ChatRow c={c} />} />}
      <Pressable accessibilityRole="button" accessibilityLabel="Add someone" onPress={() => router.push('/add')} style={({ pressed }) => ({ position: 'absolute', right: 20, bottom: 26, width: 62, height: 62, borderRadius: 24, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', elevation: 6, transform: [{ scale: pressed ? 0.94 : 1 }] })}><Ionicons name="person-add" size={25} color={t.onAccent} /></Pressable></>}
  </Screen>;
}
function Request({ c, go }: { c: Item; go: (f: () => Promise<unknown>) => void }) {
  const t = useTheme(); return <View style={{ marginHorizontal: 16, marginVertical: 6, padding: 16, gap: 14, borderRadius: 24, backgroundColor: t.raised }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><Avatar name={c.username} /><View style={{ flex: 1 }}><T size={17.5} weight="600">{c.username}</T><T size={14.5} dim>wants to message you</T></View></View>
    <View style={{ flexDirection: 'row', gap: 10 }}>{([['Decline', () => api.removeContact(c.peer)], ['Accept', () => api.acceptContact(c.peer)]] as const).map(([name, f]) => <Pressable key={name} accessibilityRole="button" accessibilityLabel={`${name} ${c.username}`} onPress={() => go(f)} style={({ pressed }) => ({ flex: 1, minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: name === 'Accept' ? t.accent : t.high, opacity: pressed ? 0.8 : 1 })}><T weight="600" color={name === 'Accept' ? t.onAccent : t.text}>{name}</T></Pressable>)}</View></View>;
}
function ChatRow({ c }: { c: Item }) {
  const t = useTheme(); const live = c.state === 'accepted'; const own = live && !!c.mine && c.mkind === 'msg'; const st = own && c.mstate ? STATE[c.mstate] : null; const file = live && c.mkind === 'msg' && !c.text ? FILE[c.akind ?? ''] : undefined; const fresh = c.unread > 0;
  const text = c.state === 'outgoing' ? 'Request sent' : c.state === 'removed' ? 'No longer a contact' : preview(c);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${nameOf(c)}. ${c.unread ? `${c.unread} unread. ` : ''}${text}`} onPress={() => router.push(`/chat/${c.peer}`)} android_ripple={{ color: t.line }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 11 }}>
    <Avatar name={c.username} size={56} /><View style={{ flex: 1, gap: 2 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><T size={17.5} weight="600" numberOfLines={1} style={{ flex: 1 }}>{nameOf(c)}</T>{!!c.at && <T size={13} weight={fresh ? '600' : '400'} color={fresh ? t.accent : t.dim}>{day(c.at) === 'Today' ? time(c.at) : day(c.at)}</T>}</View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>{st && <Ionicons name={st[0]} size={17} color={c.mstate === 'read' ? t.calm : c.mstate === 'failed' || c.mstate === 'expired' ? t.danger : t.dim} />}{file && <Ionicons name={file[0]} size={15} color={t.dim} />}<T size={15.5} dim={!fresh} weight={fresh ? '500' : '400'} numberOfLines={1} style={{ flex: 1 }}>{text.replace(/\s+/g, ' ')}</T>
        {fresh && <View style={{ minWidth: 23, minHeight: 23, borderRadius: 12, paddingHorizontal: 7, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}><T size={13} weight="700" color={t.onAccent}>{c.unread > 99 ? '99+' : c.unread}</T></View>}</View></View></Pressable>;
}

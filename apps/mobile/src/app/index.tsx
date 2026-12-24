import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { Alert, Pressable, View } from 'react-native';
import type { Chat, Msg } from '../core/db.ts';
import { act, api, db, useQuery } from '../lib/app.ts';
import { Avatar, Button, Empty, IconButton, Loading, NetBanner, Screen, T, day, time, useTheme } from '../ui/kit.tsx';

type Item = Chat & Partial<Pick<Msg, 'text' | 'at' | 'mine'>> & { mkind: Msg['kind'] | null; akind: string | null; unread: number };
export const preview = (m: { mkind: Msg['kind'] | null; text?: string | null; akind: string | null }) => m.mkind === 'deleted' ? 'Message deleted' : m.mkind === 'unreadable' ? 'Waiting for this message' : m.mkind === 'key_changed' ? 'Security key changed' : m.mkind === 'timer' ? 'Message timer changed' : m.text || ({ photo: 'Photo', video: 'Video', document: 'Document', voice: 'Voice note' } as Record<string, string>)[m.akind ?? ''] || 'Say hello';
export default function Chats() {
  const t = useTheme();
  const list = useQuery(() => db.all<Item>(`SELECT c.*, m.text, m.at, m.mine, m.kind mkind, a.kind akind, (SELECT count(*) FROM messages u WHERE u.peer = c.peer AND u.read = 0 AND u.mine = 0) unread
    FROM chats c LEFT JOIN messages m ON m.id = (SELECT id FROM messages x WHERE x.peer = c.peer ORDER BY x.at DESC, x.rowid DESC LIMIT 1) LEFT JOIN attachments a ON a.msg_id = m.id WHERE c.state <> 'blocked' ORDER BY c.state = 'incoming' DESC, m.at DESC NULLS LAST, c.username`), []);
  const go = (f: () => Promise<unknown>) => act(f).catch(() => Alert.alert('Couldn’t do that', 'Check your connection and try again.'));
  return <Screen title="Sotto" back={false} right={<><IconButton name="person-add-outline" label="Add someone" onPress={() => router.push('/add')} /><IconButton name="settings-outline" label="Settings" onPress={() => router.push('/settings')} /></>}>
    <NetBanner />
    {!list ? <Loading /> : !list.length ? <Empty icon="chatbubbles-outline" title="It’s quiet in here" note="Add someone by their username to start talking."><Button title="Add someone" onPress={() => router.push('/add')} /></Empty>
      : <FlashList data={list} keyExtractor={(c) => c.peer} renderItem={({ item: c }) => c.state === 'incoming'
        ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, margin: 12, padding: 14, borderRadius: 18, backgroundColor: t.raised, borderWidth: 1, borderColor: t.line }}><Avatar name={c.username} /><View style={{ flex: 1, minWidth: 120 }}><T bold>{c.username}</T><T size={14} dim>wants to message you</T></View>
            <IconButton name="close" label={`Decline ${c.username}`} onPress={() => go(() => api.removeContact(c.peer))} /><IconButton name="checkmark" filled label={`Accept ${c.username}`} onPress={() => go(() => api.acceptContact(c.peer))} /></View>
        : <Pressable accessibilityRole="button" accessibilityLabel={`${c.username}. ${c.unread ? `${c.unread} unread. ` : ''}${c.state === 'outgoing' ? 'Request sent' : preview(c)}`} onPress={() => router.push(`/chat/${c.peer}`)} android_ripple={{ color: t.line }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 12 }}>
            <Avatar name={c.username} /><View style={{ flex: 1 }}><T bold numberOfLines={1}>{c.username}</T><T size={15} dim numberOfLines={1}>{c.state === 'outgoing' ? 'Request sent' : c.state === 'removed' ? 'No longer a contact' : (c.mine && c.mkind === 'msg' ? 'You: ' : '') + preview(c)}</T></View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>{!!c.at && <T size={12} dim>{day(c.at) === 'Today' ? time(c.at) : day(c.at)}</T>}{c.unread > 0 && <View style={{ minWidth: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: t.accent, alignItems: 'center' }}><T size={13} bold color={t.onAccent}>{c.unread}</T></View>}</View></Pressable>} />}
  </Screen>;
}

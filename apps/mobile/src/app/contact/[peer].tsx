import { router, useLocalSearchParams } from 'expo-router';
import { Alert, View } from 'react-native';
import core from '../../../modules/secure-core';
import type { Chat } from '../../core/db.ts';
import { act, api, db, engine, useQuery } from '../../lib/app.ts';
import { ttlName } from '../../ui/Bubble.tsx';
import { Avatar, Empty, Loading, Row, Screen, T } from '../../ui/kit.tsx';

const sure = (title: string, msg: string, ok: string, f: () => void) => Alert.alert(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: ok, style: 'destructive', onPress: f }]);
export default function Contact() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const chat = useQuery(() => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer), [peer], peer); const id = useQuery(() => core.peer(peer), [peer], peer);
  if (chat === undefined) return <Screen title=""><Loading /></Screen>; if (!chat) return <Screen title="Details"><Empty icon="person-outline" title="Not found" note="This person was removed." /></Screen>;
  const go = (f: () => Promise<unknown>, home = true) => act(f).then(() => { if (home) router.dismissTo('/'); }, () => Alert.alert('Couldn’t do that', 'Check your connection and try again.'));
  const timer = () => Alert.alert('Disappearing messages', 'New messages are deleted from both phones after they are read. This relies on their app and can’t stop screenshots.', [{ text: '1 hour', onPress: () => go(() => engine.setTimer(peer, 3600), false) }, { text: '1 day', onPress: () => go(() => engine.setTimer(peer, 86400), false) }, { text: 'Off', onPress: () => go(() => engine.setTimer(peer, 0), false) }], { cancelable: true });
  const report = () => Alert.alert(`Report ${chat.username}?`, 'We receive only their username and your reason. Your messages stay private.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Spam', onPress: () => go(() => api.report(peer, 'spam'), false) }, { text: 'Harassment', onPress: () => go(() => api.report(peer, 'harassment'), false) }]);
  return <Screen title="Details" scroll><View style={{ alignItems: 'center', gap: 10 }}><Avatar name={chat.username} size={96} /><T size={24} bold>{chat.username}</T></View>
    <Row icon={id?.verified ? 'shield-checkmark-outline' : 'shield-outline'} title="Safety number" note={!id?.known ? 'Available after your first message' : id.changed ? 'Changed. Review it.' : id.verified ? 'Verified' : 'Not verified yet'} onPress={id?.known ? () => router.push(`/verify/${peer}`) : undefined} />
    {chat.state === 'accepted' && <Row icon="timer-outline" title="Disappearing messages" note={chat.ttl ? ttlName(chat.ttl) : 'Off'} onPress={timer} />}
    <Row icon="trash-outline" title="Clear chat" note="Only on this phone" onPress={() => sure('Clear this chat?', 'All messages and files in it are deleted from this phone.', 'Clear', () => void engine.clearChat(peer))} />
    <Row icon="flag-outline" title="Report" onPress={report} />
    <Row icon="ban-outline" danger title="Block" onPress={() => sure(`Block ${chat.username}?`, 'They can’t message you or see that you blocked them.', 'Block', () => go(() => api.block(peer)))} />
    {chat.state !== 'removed' && <Row icon="person-remove-outline" danger title="Remove contact" onPress={() => sure(`Remove ${chat.username}?`, 'Neither of you can send messages until one of you sends a new request.', 'Remove', () => go(() => api.removeContact(peer)))} />}
  </Screen>;
}

import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import core from '../../../modules/secure-core';
import { type Chat, nameOf } from '../../core/db.ts';
import { act, api, db, engine, useQuery } from '../../lib/app.ts';
import { ttlName } from '../../ui/Bubble.tsx';
import { ask, askText } from '../../ui/Dialog.tsx';
import { Avatar, Empty, Group, Loading, Row, Screen, T } from '../../ui/kit.tsx';

const sure = (title: string, msg: string, ok: string, f: () => void) => ask(title, msg, [{ text: 'Cancel', style: 'cancel' }, { text: ok, style: 'destructive', onPress: f }]);
export default function Contact() {
  const { peer } = useLocalSearchParams<{ peer: string }>(); const chat = useQuery(() => db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer), [peer], peer); const id = useQuery(() => core.peer(peer), [peer], peer);
  if (chat === undefined) return <Screen title=""><Loading /></Screen>; if (!chat) return <Screen title="Details"><Empty icon="person-outline" title="Not found" note="This person was removed." /></Screen>;
  const go = (f: () => Promise<unknown>, home = true) => act(f).then(() => { if (home) router.dismissTo('/'); }, () => ask('Couldn’t do that', 'Check your connection and try again.'));
  const timer = () => ask('Disappearing messages', 'New messages are deleted from both phones after they are read. This relies on their app and can’t stop screenshots.', [[0, 'Off'], [3600, '1 hour'], [86400, '1 day'], [604800, '1 week']].map(([n, name]) => ({ text: name as string, selected: chat.ttl === n, onPress: () => { if (chat.ttl !== n) void go(() => engine.setTimer(peer, n as number), false); } })));
  const sent = (why: string) => void act(() => api.report(peer, why)).then(() => ask('Report sent', 'Thank you. You can also block this person.'), () => ask('Couldn’t send the report', 'Check your connection and try again.'));
  const report = () => ask(`Report ${chat.username}?`, 'We receive only their username and your reason. Your messages stay private.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Spam', onPress: () => sent('spam') }, { text: 'Harassment', onPress: () => sent('harassment') }]);
  return <Screen title="Details" scroll><View style={{ alignItems: 'center', gap: 12, paddingVertical: 10 }}><Avatar name={chat.username} size={112} verified={id?.verified} /><View style={{ alignItems: 'center' }}><T size={27} weight="700" style={{ textAlign: 'center' }}>{nameOf(chat)}</T>{!!chat.nick && <T dim>{chat.username}</T>}<T dim>{chat.state === 'accepted' ? 'Your chat is end-to-end encrypted' : chat.state === 'outgoing' ? 'Request sent' : 'Not a contact'}</T></View></View>
    <Group title="Privacy">
      <Row icon={id?.verified ? 'shield-checkmark-outline' : 'shield-outline'} title="Safety number" note={!id?.known ? 'Available after your first message' : id.changed ? 'Changed. Review it.' : id.verified ? 'Verified' : 'Not verified yet'} onPress={id?.known ? () => router.push(`/verify/${peer}`) : undefined} />
      {chat.state === 'accepted' && <Row icon="timer-outline" title="Disappearing messages" note={chat.ttl ? ttlName(chat.ttl) : 'Off'} onPress={timer} />}
    </Group>
    <Group title="Chat">
      <Row icon="pencil-outline" title="Nickname" note={chat.nick ?? 'Only you will see it'} onPress={() => askText('Nickname', `A name for ${chat.username} that only you see. Leave it empty to remove it.`, chat.nick ?? '', (x) => void engine.setNick(peer, x))} />
      <Row icon="color-palette-outline" title="Chat background" onPress={() => router.push({ pathname: '/background', params: { peer } })} />
      <Row icon="trash-outline" title="Clear chat" note="Only on this phone" onPress={() => sure('Clear this chat?', 'All messages and files in it are deleted from this phone.', 'Clear', () => void engine.clearChat(peer))} />
    </Group>
    <Group title="Safety">
      <Row icon="flag-outline" title="Report" onPress={report} />
      <Row icon="ban-outline" danger title="Block" onPress={() => sure(`Block ${chat.username}?`, 'They can’t message you or see that you blocked them.', 'Block', () => go(() => api.block(peer)))} />
      {chat.state !== 'removed' && <Row icon="person-remove-outline" danger title="Remove contact" onPress={() => sure(`Remove ${chat.username}?`, 'Neither of you can send messages until one of you sends a new request.', 'Remove', () => go(() => api.removeContact(peer)))} />}
    </Group>
  </Screen>;
}

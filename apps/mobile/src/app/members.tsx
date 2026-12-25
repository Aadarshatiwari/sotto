import type { OwnerView } from '@sotto/protocol';
import { useCallback, useEffect, useState } from 'react';
import { Share } from 'react-native';
import { HttpError } from '../core/api.ts';
import { api, useApp } from '../lib/app.ts';
import { ask } from '../ui/Dialog.tsx';
import { Avatar, Button, Empty, Group, Loading, Row, Screen, T } from '../ui/kit.tsx';

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** For the owner of the server only. The list stays in memory and is never saved on the phone. */
export default function Members() {
  const { me } = useApp(); const [view, setView] = useState<OwnerView | null>(null); const [failed, setFailed] = useState<'offline' | 'other' | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { setFailed(null); try { setView(await api.ownerView()); } catch (e) { setFailed(e instanceof HttpError ? 'other' : 'offline'); } }, []);
  useEffect(() => { void load(); }, [load]);
  const change = async (f: () => Promise<OwnerView>) => { if (busy) return; setBusy(true); try { setView(await f()); } catch { ask('Couldn’t do that', 'Nothing was changed. Check your connection and try again.'); } finally { setBusy(false); } };
  if (failed) return <Screen title="Members"><Empty icon="cloud-offline-outline" title={failed === 'offline' ? 'You’re offline' : 'Can’t show this'} note={failed === 'offline' ? 'The list comes from the server. Check your connection.' : 'Only the owner of this Sotto can see who has joined.'}><Button title="Try again" onPress={() => void load()} /></Empty></Screen>;
  if (!view) return <Screen title="Members"><Loading /></Screen>;
  const code = view.code && `${view.code.slice(0, 4)}-${view.code.slice(4)}`;
  const remove = (p: OwnerView['people'][number]) => ask(`Remove ${p.username}?`, `Their account, contacts and waiting messages are deleted from the server, and they are signed out. Chats already on phones stay there.${view.inviteOnly ? ' The invite code changes too, so they can’t come back with the old one.' : ' They can join again unless you turn on “Only invited people”.'} This can’t be undone.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void change(() => api.removePerson(p.id)) }]);
  return <Screen title="Members" scroll>
    <Group title="Who can join" note={view.inviteOnly ? 'Send the code only to people you want here. It works until you make a new one.' : 'Right now anyone who can reach your server can create an account.'}>
      <Row icon="key-outline" title="Only invited people" note="New accounts need your invite code" on={view.inviteOnly} onPress={() => void change(() => api.setJoining(!view.inviteOnly))} />
      {code && <Row icon="ticket-outline" title="Invite code" value={code} note="Tap to share" onPress={() => void Share.share({ message: `Join me on Sotto. Your invite code: ${code}` }).catch(() => {})} />}
      {code && <Row icon="refresh-outline" title="Make a new code" note="The old one stops working" onPress={() => void change(() => api.setJoining(true, true))} />}
    </Group>
    <Group title={`${view.people.length} ${view.people.length === 1 ? 'person has' : 'people have'} joined`} note="Newest first. You see usernames and dates, never messages, and not who talks to whom.">
      {view.people.map((p) => <Row key={p.id} title={p.username} note={`Joined ${day(p.joined)}`} value={p.id === me?.accountId ? 'You' : undefined} right={<Avatar name={p.username} size={40} />} onPress={p.id === me?.accountId ? undefined : () => remove(p)} />)}
    </Group>
    <T size={13.5} dim style={{ marginLeft: 16 }}>Tap a person to remove them.</T>
  </Screen>;
}

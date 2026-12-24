import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { username as rule } from '@sotto/protocol';
import { HttpError } from '../core/api.ts';
import { act, api, useApp } from '../lib/app.ts';
import { ask } from '../ui/Dialog.tsx';
import { View } from 'react-native';
import { Avatar, Button, Field, Group, Row, Screen, T } from '../ui/kit.tsx';

export default function Add() {
  const { me } = useApp(); const [name, setName] = useState(''), [found, setFound] = useState<{ id: string; username: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<void>) => async () => { setBusy(true); setError(null); try { await f(); } catch (e) { setError(e instanceof HttpError && e.status === 404 ? 'Nobody has that username.' : e instanceof HttpError && e.status === 429 ? 'Too many searches. Wait a minute.' : 'Check your connection and try again.'); } finally { setBusy(false); } };
  const find = run(async () => { if (name === me?.username) return setError('That’s you.'); setFound(await api.findUser(name)); });
  return <Screen title="Add someone" scroll>
    <T dim>For privacy there is no directory and no contact upload. You need to know their exact username.</T>
    <Field label="Exact username" value={name} onChangeText={(x) => { setName(x.trim().toLowerCase()); setFound(null); setError(null); }} autoCapitalize="none" autoCorrect={false} error={error} onSubmitEditing={find} testID="find" />
    {!found ? <Button title="Find" onPress={find} busy={busy} disabled={!rule.safeParse(name).success} /> : <><View style={{ alignItems: 'center', gap: 10, paddingVertical: 14 }}><Avatar name={found.username} size={96} /><T size={24} weight="700">{found.username}</T><T dim style={{ textAlign: 'center' }}>They have to accept before you can message each other.</T></View><Button title="Send request" busy={busy} onPress={run(async () => { await act(() => api.requestContact(found.username)); router.back(); })} /></>}
    <Group title="Your username" note="Tap to copy it, then send it to a friend."><Row icon="at" title={me?.username ?? ''} right={<View />} onPress={() => { void Clipboard.setStringAsync(me?.username ?? ''); ask('Username copied'); }} /></Group>
  </Screen>;
}

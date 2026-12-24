import { router } from 'expo-router';
import { useState } from 'react';
import { username as rule } from '@sotto/protocol';
import { HttpError } from '../core/api.ts';
import { act, api, useApp } from '../lib/app.ts';
import { Avatar, Button, Field, Row, Screen, T } from '../ui/kit.tsx';

export default function Add() {
  const { me } = useApp(); const [name, setName] = useState(''), [found, setFound] = useState<{ id: string; username: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const run = (f: () => Promise<void>) => async () => { setBusy(true); setError(null); try { await f(); } catch (e) { setError(e instanceof HttpError && e.status === 404 ? 'Nobody has that username.' : e instanceof HttpError && e.status === 429 ? 'Too many searches. Wait a minute.' : 'Check your connection and try again.'); } finally { setBusy(false); } };
  const find = run(async () => { if (name === me?.username) return setError('That’s you.'); setFound(await api.findUser(name)); });
  return <Screen title="Add someone" scroll>
    <Field label="Exact username" value={name} onChangeText={(x) => { setName(x.trim().toLowerCase()); setFound(null); setError(null); }} autoCapitalize="none" autoCorrect={false} error={error} onSubmitEditing={find} testID="find" />
    {!found ? <Button title="Find" onPress={find} busy={busy} disabled={!rule.safeParse(name).success} /> : <><Row title={found.username} note="They have to accept before you can message each other." right={<Avatar name={found.username} />} /><Button title="Send request" busy={busy} onPress={run(async () => { await act(() => api.requestContact(found.username)); router.back(); })} /></>}
    <T size={14} dim>Your username is {me?.username}.</T>
  </Screen>;
}

import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Switch } from 'react-native';
import type { Chat } from '../core/db.ts';
import { act, api, db, eraseEverything, useApp, useQuery } from '../lib/app.ts';
import { Avatar, Button, Notice, Row, Screen, T, useTheme } from '../ui/kit.tsx';
import { type Choice, setLock, setTheme, useLock, useThemeChoice } from '../ui/state.ts';

const SOURCE = process.env.EXPO_PUBLIC_SOURCE_URL ?? '';
export default function Settings() {
  const { me, signedOutRemotely } = useApp(); const t = useTheme(); const lock = useLock(); const theme = useThemeChoice(); const [busy, setBusy] = useState(false);
  const blocked = useQuery(() => db.all<Chat>("SELECT * FROM chats WHERE state = 'blocked' ORDER BY username"), []) ?? [];
  const toggle = async (on: boolean) => { if (on && !(await LocalAuthentication.isEnrolledAsync()) && (await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return Alert.alert('Set a screen lock first', 'App lock uses your phone’s fingerprint, face or PIN.'); if ((await LocalAuthentication.authenticateAsync({ promptMessage: on ? 'Turn on app lock' : 'Turn off app lock' })).success) await setLock(on); };
  const next: Record<Choice, Choice> = { dark: 'light', light: 'system', system: 'dark' };
  const erase = (title: string, note: string, ok: string, f: () => Promise<unknown>) => Alert.alert(title, note, [{ text: 'Cancel', style: 'cancel' }, { text: ok, style: 'destructive', onPress: () => void (async () => { setBusy(true); try { await f(); await eraseEverything(); } catch { Alert.alert('Couldn’t do that', 'Nothing was deleted. Check your connection and try again.'); } finally { setBusy(false); } })() }]);
  return <Screen title="Settings" scroll>
    <Row title={me?.username ?? ''} note="Your username" right={<Avatar name={me?.username ?? '?'} size={40} />} />
    <Row icon="lock-closed-outline" title="App lock" note="Asks for your fingerprint, face or PIN, and hides Sotto in recent apps" right={<Switch accessibilityLabel="App lock" value={lock} onValueChange={(v) => void toggle(v)} trackColor={{ true: t.accent, false: t.line }} />} />
    <Row icon="contrast-outline" title="Appearance" note={{ dark: 'Dark', light: 'Light', system: 'Match phone' }[theme]} onPress={() => void setTheme(next[theme])} />
    <Row icon="folder-open-outline" title="Storage" note="See and clear files" onPress={() => router.push('/storage')} />
    {blocked.map((c) => <Row key={c.peer} icon="ban-outline" title={c.username} note="Blocked. Tap to unblock." onPress={() => void act(() => api.unblock(c.peer)).catch(() => Alert.alert('Check your connection and try again.'))} />)}
    <Notice>Your history is only on this phone and is not backed up. If you lose the phone, it’s gone.</Notice>
    <Row icon="code-slash-outline" title="Source code and licences" note={SOURCE || 'AGPL-3.0. The source link is added when Sotto is published.'} onPress={SOURCE ? () => void Linking.openURL(SOURCE) : undefined} />
    <T size={14} dim>Sotto encrypts messages end to end. Our server can still see who messages whom and when. It has not yet had an independent security audit.</T>
    {signedOutRemotely && <Button kind="danger" busy={busy} title="Erase this phone and sign in again" onPress={() => erase('Erase this phone?', 'Your history on this phone will be deleted.', 'Erase', async () => {})} />}
    {!signedOutRemotely && <Button kind="danger" busy={busy} title="Delete account" onPress={() => erase('Delete your account?', 'Your username, contacts, waiting messages and files are deleted from the server, and everything is erased from this phone. This can’t be undone. Messages others already received stay on their phones.', 'Delete', () => api.deleteAccount())} />}
  </Screen>;
}

import Constants from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import type { Chat } from '../core/db.ts';
import { act, api, db, eraseEverything, getSetting, setSetting, useApp, useQuery } from '../lib/app.ts';
import { ask } from '../ui/Dialog.tsx';
import { Avatar, Button, Group, Row, Screen, T, fill, useTheme } from '../ui/kit.tsx';
import { type Choice, setLock, setTheme, useLock, useThemeChoice } from '../ui/state.ts';

const SOURCE = process.env.EXPO_PUBLIC_SOURCE_URL ?? '';
export default function Settings() {
  const { me, signedOutRemotely } = useApp(); const t = useTheme(); const lock = useLock(); const theme = useThemeChoice(); const [busy, setBusy] = useState(false); const relay = useQuery(() => getSetting('relay'), []);
  const blocked = useQuery(() => db.all<Chat>("SELECT * FROM chats WHERE state = 'blocked' ORDER BY username"), []) ?? [];
  const toggle = async (on: boolean) => { if (on && !(await LocalAuthentication.isEnrolledAsync()) && (await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return ask('Set a screen lock first', 'App lock uses your phone’s fingerprint, face or PIN.'); if ((await LocalAuthentication.authenticateAsync({ promptMessage: on ? 'Turn on app lock' : 'Turn off app lock' })).success) await setLock(on); };
  const erase = (title: string, note: string, ok: string, f: () => Promise<unknown>) => ask(title, note, [{ text: 'Cancel', style: 'cancel' }, { text: ok, style: 'destructive', onPress: () => void (async () => { setBusy(true); try { await f(); await eraseEverything(); } catch { ask('Couldn’t do that', 'Nothing was deleted. Check your connection and try again.'); } finally { setBusy(false); } })() }]);
  return <Screen title="Settings" scroll>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: 26, backgroundColor: t.raised }}><Avatar name={me?.username ?? '?'} size={68} /><View style={{ flex: 1 }}><T size={22} weight="700" numberOfLines={1}>{me?.username}</T><T size={14.5} dim>People find you by this username</T></View></View>
    {signedOutRemotely && <Button title="Sign in again" onPress={() => router.push('/signin')} />}
    <Group title="Privacy"><Row icon="lock-closed-outline" title="App lock" note="Asks for your fingerprint, face or PIN, and hides Sotto in recent apps" on={lock} onPress={() => void toggle(!lock)} />
      <Row icon="eye-off-outline" title="Hide my IP address in calls" note="Calls go through the relay, which can’t see or hear them. Quality may be lower." on={relay === '1'} onPress={() => void setSetting('relay', relay === '1' ? '0' : '1')} /></Group>
    {!!blocked.length && <Group title="Blocked">{blocked.map((c) => <Row key={c.peer} icon="ban-outline" title={c.username} note="Tap to unblock" onPress={() => void act(() => api.unblock(c.peer)).catch(() => ask('Couldn’t unblock', 'Check your connection and try again.'))} />)}</Group>}
    <View style={{ gap: 8 }}><T size={13.5} weight="600" dim accessibilityRole="header" style={{ marginLeft: 16 }}>Appearance</T><View accessibilityRole="radiogroup" style={{ flexDirection: 'row', padding: 5, gap: 4, borderRadius: 24, backgroundColor: t.raised }}>{([['dark', 'Dark'], ['light', 'Light'], ['system', 'Match phone']] as [Choice, string][]).map(([c, name]) => <Pressable key={c} accessibilityRole="radio" accessibilityState={{ checked: theme === c }} accessibilityLabel={name} onPress={() => void setTheme(c)} style={{ flex: 1, minHeight: 44, paddingHorizontal: 6, borderRadius: 19, alignItems: 'center', justifyContent: 'center', ...(theme === c ? fill(t.sun) : {}) }}><T size={15} weight="600" color={theme === c ? t.onSun : t.dim} style={{ textAlign: 'center' }}>{name}</T></Pressable>)}</View></View>
    <Group title="Chats"><Row icon="color-palette-outline" title="Chat background" onPress={() => router.push('/background')} /></Group>
    <Group title="Data" note="Your history is only on this phone and is not backed up. If you lose the phone, it’s gone."><Row icon="folder-open-outline" title="Storage" note="See and clear files" onPress={() => router.push('/storage')} /></Group>
    <Group title="About" note="Sotto encrypts messages end to end. Our server can still see who messages whom and when. It has not yet had an independent security audit.">
      <Row icon="code-slash-outline" title="Source code and licences" note={SOURCE || 'AGPL-3.0. The source link is added when Sotto is published.'} onPress={SOURCE ? () => void Linking.openURL(SOURCE) : undefined} /><Row icon="information-circle-outline" title="Version" value={Constants.expoConfig?.version ?? ''} /></Group>
    {signedOutRemotely ? <Button kind="danger" busy={busy} title="Erase this phone" onPress={() => erase('Erase this phone?', 'Your history on this phone will be deleted.', 'Erase', async () => {})} />
      : <Button kind="danger" busy={busy} title="Delete account" onPress={() => erase('Delete your account?', 'Your username, contacts, waiting messages and files are deleted from the server, and everything is erased from this phone. This can’t be undone. Messages others already received stay on their phones.', 'Delete', () => api.deleteAccount())} />}
  </Screen>;
}

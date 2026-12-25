import '../lib/push.ts';
import * as LocalAuthentication from 'expo-local-authentication';
import { Stack } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import core from '../../modules/secure-core';
import { boot, useApp } from '../lib/app.ts';
import { clearNotifications, enablePush } from '../lib/push.ts';
import { tidyBackgrounds } from '../ui/Backdrop.tsx';
import { CallBar, CallHost } from '../ui/CallScreen.tsx';
import { DialogHost } from '../ui/Dialog.tsx';
import { Button, Empty, Loading, Screen } from '../ui/kit.tsx';
import { useLock, usePrefsLoaded } from '../ui/state.ts';
import { ThemeProvider, useChosenTheme } from '../ui/theme.ts';
import { KeyboardProvider } from 'react-native-keyboard-controller';

export default function Layout() {
  const { phase, me } = useApp(); const t = useChosenTheme(); const prefs = usePrefsLoaded(); const lock = useLock();
  const [open, setOpen] = useState(false); const left = useRef(0);
  useEffect(() => { void boot(); }, []);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(t.bg); }, [t]);
  useEffect(() => { if (phase === 'ready') { void enablePush(); void clearNotifications(); void tidyBackgrounds().catch(() => {}); } }, [phase, me?.session]);
  useEffect(() => { void core.hideInRecents(lock); }, [lock]);
  useEffect(() => { const s = AppState.addEventListener('change', (x) => {
    if (x === 'background') left.current = Date.now();
    if (x === 'active') { void clearNotifications(); if (lock && left.current && Date.now() - left.current > 30_000) setOpen(false); }
  }); return () => s.remove(); }, [lock]);
  const ready = phase === 'signedOut' || (phase === 'ready' && prefs);
  return <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}><SafeAreaProvider><KeyboardProvider><ThemeProvider value={t}><StatusBar style={t.dark ? 'light' : 'dark'} /><NavigationBar style={t.dark ? 'light' : 'dark'} />
    {phase === 'broken' ? <Screen><Empty icon="alert-circle-outline" title="Sotto can’t open its secure storage" note="Your messages were not opened without encryption. Restart your phone and try again. If this keeps happening, clear the app’s data in system settings. That erases your history." /></Screen>
      : !ready ? <Screen><Loading label="Opening Sotto" /></Screen>
      : phase === 'ready' && lock && !open ? <Locked onOpen={() => setOpen(true)} />
      : <View style={{ flex: 1 }}><CallBar />{/* Measures from below the bar, so screens leave no second gap for the clock. */}<SafeAreaProvider style={{ flex: 1 }}><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: 'ios_from_right' }}>
          <Stack.Protected guard={phase === 'ready'}>{/* Every private screen must be listed: a route that is not listed here is reachable while signed out. */}
            <Stack.Screen name="index" />{['add', 'signin', 'settings', 'members', 'storage', 'background', 'chat/[peer]', 'contact/[peer]', 'verify/[peer]'].map((n) => <Stack.Screen key={n} name={n} />)}<Stack.Screen name="photo/[id]" options={{ animation: 'fade' }} /></Stack.Protected>
          <Stack.Protected guard={phase === 'signedOut'}><Stack.Screen name="welcome" /></Stack.Protected>
        </Stack></SafeAreaProvider></View>}
  {!(phase === 'ready' && lock && !open) && <><CallHost /><DialogHost /></>}</ThemeProvider></KeyboardProvider></SafeAreaProvider></GestureHandlerRootView>;
}
function Locked({ onOpen }: { onOpen: () => void }) {
  const ask = useCallback(async () => { if ((await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Sotto' })).success) onOpen(); }, [onOpen]);
  useEffect(() => { void ask(); }, [ask]);
  return <Screen><Empty title="Sotto is locked" note="Use your fingerprint, face or screen lock."><View style={{ alignSelf: 'stretch' }}><Button icon="finger-print" title="Unlock" onPress={ask} /></View></Empty></Screen>;
}

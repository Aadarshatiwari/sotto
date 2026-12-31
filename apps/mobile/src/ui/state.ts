import { Appearance } from 'react-native';
import { useEffect, useSyncExternalStore } from 'react';
import { getSetting, setSetting, useApp } from '../lib/app.ts';
export { useApp };
export type Choice = 'dark' | 'light' | 'system';
let choice: Choice = 'light', lock = false, loaded = false;
/** Keeps system parts, such as the keyboard and pickers, in the same theme. */
const native = () => Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
const subs = new Set<() => void>(); const emit = () => subs.forEach((f) => f()); const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useThemeChoice = () => useSyncExternalStore(sub, () => choice);
export const useLock = () => useSyncExternalStore(sub, () => lock);
export const usePrefsLoaded = () => { const { phase } = useApp(); useEffect(() => { if (phase === 'ready' && !loaded) void (async () => { choice = ((await getSetting('theme')) as Choice | null) ?? 'light'; lock = (await getSetting('lock')) === '1'; loaded = true; native(); emit(); })(); if (phase === 'signedOut') { loaded = false; lock = false; } }, [phase]); return useSyncExternalStore(sub, () => loaded); };
export async function setTheme(c: Choice) { choice = c; native(); emit(); await setSetting('theme', c); }
export async function setLock(v: boolean) { lock = v; emit(); await setSetting('lock', v ? '1' : '0'); }

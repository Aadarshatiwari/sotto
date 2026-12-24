import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text as RNText, TextInput, type TextInputProps, type TextProps, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp, useThemeChoice } from './state.ts';

const dark = { bg: '#0E1116', raised: '#171C24', line: '#262E3A', text: '#F6F1E7', dim: '#A3ADBC', accent: '#F2B880', onAccent: '#23160A', calm: '#7FD1C1', mine: '#3A2C1F', theirs: '#1B222C', danger: '#FF8F85', warnBg: '#33261A', dark: true };
const light: typeof dark = { bg: '#FBF8F2', raised: '#FFFFFF', line: '#E3DCCF', text: '#1B1F27', dim: '#5B6472', accent: '#8F4E12', onAccent: '#FFFFFF', calm: '#0F6B5C', mine: '#FBE3C8', theirs: '#FFFFFF', danger: '#B3261E', warnBg: '#FDEFD9', dark: false };
export type Theme = typeof dark;
/** Dark unless the user picks light or "match phone". */
export function useTheme(): Theme { const c = useThemeChoice(); const sys = useColorScheme(); return (c === 'system' ? sys !== 'light' : c === 'dark') ? dark : light; }

type Icon = ComponentProps<typeof Ionicons>['name'];
export function T({ size = 16, dim, bold, color, style, ...p }: TextProps & { size?: number; dim?: boolean; bold?: boolean; color?: string }) {
  const t = useTheme(); return <RNText {...p} style={[{ color: color ?? (dim ? t.dim : t.text), fontSize: size, lineHeight: size * 1.4, fontWeight: bold ? '600' : '400' }, style]} />;
}
export function Screen({ title, right, back = true, children, scroll }: { title?: string; right?: ReactNode; back?: boolean; children: ReactNode; scroll?: boolean }) {
  const t = useTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top', 'bottom', 'left', 'right']}>
    {title !== undefined && <View style={s.header}>{back && <IconButton name="chevron-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
      <T size={back ? 19 : 28} bold accessibilityRole="header" numberOfLines={1} style={{ flex: 1, marginLeft: back ? 4 : 12 }}>{title}</T>{right}</View>}
    {scroll ? <ScrollView contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
  </SafeAreaView>;
}
export function IconButton({ name, label, onPress, color, filled, disabled }: { name: Icon; label: string; onPress: () => void; color?: string; filled?: boolean; disabled?: boolean }) {
  const t = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4} android_ripple={{ color: t.line, borderless: true }}
    style={[s.icon, filled && { backgroundColor: t.accent }, disabled && { opacity: 0.4 }]}><Ionicons name={name} size={22} color={color ?? (filled ? t.onAccent : t.text)} /></Pressable>;
}
export function Button({ title, onPress, kind = 'main', busy, disabled }: { title: string; onPress: () => void; kind?: 'main' | 'quiet' | 'danger'; busy?: boolean; disabled?: boolean }) {
  const t = useTheme(); const fg = kind === 'main' ? t.onAccent : kind === 'danger' ? t.danger : t.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }} disabled={busy || disabled} onPress={onPress}
    style={({ pressed }) => [s.button, kind === 'main' ? { backgroundColor: t.accent } : { borderWidth: 1, borderColor: kind === 'danger' ? t.danger : t.line }, (pressed || disabled) && { opacity: 0.6 }]}>
    {busy ? <ActivityIndicator color={fg} /> : <T bold color={fg}>{title}</T>}</Pressable>;
}
export function Field({ label, error, ...p }: TextInputProps & { label: string; error?: string | null }) {
  const t = useTheme();
  return <View style={{ gap: 6 }}><T size={14} dim>{label}</T>
    <TextInput accessibilityLabel={label} placeholderTextColor={t.dim} cursorColor={t.accent} {...p} style={[s.input, { color: t.text, backgroundColor: t.raised, borderColor: error ? t.danger : t.line }]} />
    {!!error && <T size={14} color={t.danger} accessibilityLiveRegion="polite">{error}</T>}</View>;
}
export function Row({ icon, title, note, onPress, danger, right, on }: { icon?: Icon; title: string; note?: string; onPress?: () => void; danger?: boolean; right?: ReactNode; /** Makes the whole row a switch. */ on?: boolean }) {
  const t = useTheme();
  return <Pressable accessibilityRole={on !== undefined ? 'switch' : onPress ? 'button' : undefined} accessibilityState={on !== undefined ? { checked: on } : undefined} accessibilityLabel={note ? `${title}. ${note}` : title} disabled={!onPress} onPress={onPress} android_ripple={{ color: t.line }} style={[s.row, { backgroundColor: t.raised, borderColor: t.line }]}>
    {icon && <Ionicons name={icon} size={22} color={danger ? t.danger : t.calm} />}<View style={{ flex: 1 }}><T color={danger ? t.danger : undefined}>{title}</T>{!!note && <T size={14} dim>{note}</T>}</View>{right}
    {on !== undefined && <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><Switch value={on} trackColor={{ true: t.accent, false: t.line }} /></View>}</Pressable>;
}
/** A colour and initial derived from the name, so chats are easy to tell apart. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, borderRadius: size * 0.34, backgroundColor: `hsl(${h}, 34%, 32%)`, alignItems: 'center', justifyContent: 'center' }}><RNText allowFontScaling={false} style={{ color: '#fff', fontSize: size * 0.42, fontWeight: '600' }}>{name[0]?.toUpperCase()}</RNText></View>;
}
export function Empty({ icon, title, note, children }: { icon: Icon; title: string; note: string; children?: ReactNode }) {
  const t = useTheme(); return <View style={s.empty}><Ionicons name={icon} size={44} color={t.calm} /><T size={20} bold style={{ textAlign: 'center' }}>{title}</T><T dim style={{ textAlign: 'center' }}>{note}</T>{children}</View>;
}
export function Loading({ label = 'Loading' }: { label?: string }) { const t = useTheme(); return <View style={s.empty} accessible accessibilityLabel={label}><ActivityIndicator size="large" color={t.accent} /></View>; }
export function Notice({ children, tone = 'warn', onPress, action }: { children: ReactNode; tone?: 'warn' | 'plain'; onPress?: () => void; action?: string }) {
  const t = useTheme(); return <View accessibilityLiveRegion="polite" style={[s.notice, { backgroundColor: tone === 'warn' ? t.warnBg : t.raised, borderColor: t.line }]}><T size={14} style={{ flexShrink: 1 }}>{children}</T>{onPress && <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}><T size={14} bold color={t.accent}>{action}</T></Pressable>}</View>;
}
export function NetBanner() {
  const { net, signedOutRemotely } = useApp(); const [late, setLate] = useState(false);
  useEffect(() => { if (net !== 'offline') { setLate(false); return; } const x = setTimeout(() => setLate(true), 1200); return () => clearTimeout(x); }, [net]);
  if (signedOutRemotely) return <Notice action="Sign in again" onPress={() => router.push('/signin')}>This phone was signed out. You can read your history but not send or receive.</Notice>;
  return late ? <Notice tone="plain">You’re offline. Messages will be sent when you reconnect.</Notice> : null;
}
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
export const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
export const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const day = (at: number) => { const d = new Date(at), n = new Date(); if (d.toDateString() === n.toDateString()) return 'Today'; n.setDate(n.getDate() - 1); return d.toDateString() === n.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: 8, gap: 4 }, icon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 10 }, input: { minHeight: 52, borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 16, borderWidth: 1 }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  notice: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginHorizontal: 12, marginVertical: 6, padding: 12, borderRadius: 14, borderWidth: 1 },
});

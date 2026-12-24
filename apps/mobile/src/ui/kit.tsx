import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Children, type ComponentProps, Fragment, type ReactNode, isValidElement, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text as RNText, TextInput, type TextInputProps, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Logo } from './Logo.tsx';
import { useApp } from './state.ts';
import { T } from './T.tsx';
import { fill, useTheme } from './theme.ts';
export { T, fill, useTheme };

export type Icon = ComponentProps<typeof Ionicons>['name'];
export const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function Screen({ title, right, back = true, children, scroll, header, plain }: { title?: string; right?: ReactNode; back?: boolean; children: ReactNode; scroll?: boolean; /** Replaces the title. */ header?: ReactNode; /** Without the coloured glow at the top. */ plain?: boolean }) {
  const t = useTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top', 'bottom', 'left', 'right']}>{!plain && <Glow />}
    {(title !== undefined || header) && <View style={s.header}>{back && <IconButton name="arrow-back" label="Back" onPress={goBack} />}
      {header ?? <T size={back ? 20 : 30} weight="700" accessibilityRole="header" numberOfLines={1} style={{ flex: 1, marginLeft: back ? 6 : 12 }}>{title}</T>}{right}</View>}
    {scroll ? <KeyboardAvoidingView automaticOffset behavior="padding" style={{ flex: 1 }}><ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, gap: 18, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">{children}</ScrollView></KeyboardAvoidingView> : children}
  </SafeAreaView>;
}
export function IconButton({ name, label, onPress, color, filled, disabled, size = 23 }: { name: Icon; label: string; onPress: () => void; color?: string; filled?: boolean; disabled?: boolean; size?: number }) {
  const t = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4} android_ripple={{ color: t.line, borderless: true, radius: 24 }}
    style={({ pressed }) => [s.icon, filled && fill(t.sun), filled && pressed && { transform: [{ scale: 0.94 }] }, disabled && { opacity: 0.4 }]}><Ionicons name={name} size={size} color={color ?? (filled ? t.onSun : t.text)} /></Pressable>;
}
export function Button({ title, onPress, kind = 'main', busy, disabled, icon }: { title: string; onPress: () => void; kind?: 'main' | 'quiet' | 'danger'; busy?: boolean; disabled?: boolean; icon?: Icon }) {
  const t = useTheme(); const off = !!disabled && !busy; const fg = off ? t.dim : kind === 'main' ? t.onSun : kind === 'danger' ? t.danger : t.text;
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }} disabled={busy || disabled} onPress={onPress}
    style={({ pressed }) => [s.button, off || kind !== 'main' ? { backgroundColor: !off && kind === 'danger' ? t.dangerBg : t.high } : fill(t.sun), pressed && { opacity: 0.85, transform: [{ scale: 0.97 }] }]}>
    {busy ? <ActivityIndicator color={fg} /> : <>{icon && <Ionicons name={icon} size={20} color={fg} />}<T size={16.5} weight="600" color={fg}>{title}</T></>}</Pressable>;
}
export function Field({ label, error, onFocus, onBlur, ...p }: TextInputProps & { label: string; error?: string | null }) {
  const t = useTheme(); const [on, setOn] = useState(false);
  return <View style={{ gap: 8 }}><T size={14} weight="500" dim>{label}</T>
    <TextInput accessibilityLabel={label} placeholderTextColor={t.dim} cursorColor={t.accent} selectionColor={t.accent + '66'} {...p} onFocus={(e) => { setOn(true); onFocus?.(e); }} onBlur={(e) => { setOn(false); onBlur?.(e); }}
      style={[s.input, { color: t.text, backgroundColor: t.raised, borderColor: error ? t.danger : on ? t.accent : t.line }]} />
    {!!error && <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Ionicons name="alert-circle" size={16} color={t.danger} /><T size={14} color={t.danger} accessibilityLiveRegion="polite" style={{ flexShrink: 1 }}>{error}</T></View>}</View>;
}
/** Rows that belong together, on one surface with hairlines between them. */
export function Group({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const t = useTheme(); const list = Children.toArray(children).filter(isValidElement);
  if (!list.length) return null;
  return <View style={{ gap: 8 }}>{title && <T size={13.5} weight="600" dim accessibilityRole="header" style={{ marginLeft: 16 }}>{title}</T>}
    <View style={{ borderRadius: 22, backgroundColor: t.raised, overflow: 'hidden' }}>{list.map((c, i) => <Fragment key={c.key}>{i > 0 && <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 66, backgroundColor: t.line }} />}{c}</Fragment>)}</View>
    {note && <T size={13.5} dim style={{ marginHorizontal: 16 }}>{note}</T>}</View>;
}
export function Row({ icon, title, note, onPress, danger, right, on, value }: { icon?: Icon; title: string; note?: string; onPress?: () => void; danger?: boolean; right?: ReactNode; value?: string; /** Makes the whole row a switch. */ on?: boolean }) {
  const t = useTheme(); const label = [title, value, note].filter(Boolean).join('. ');
  return <Pressable accessibilityRole={on !== undefined ? 'switch' : onPress ? 'button' : undefined} accessibilityState={on !== undefined ? { checked: on } : undefined} accessibilityLabel={label} disabled={!onPress} onPress={onPress} android_ripple={{ color: t.line }} style={s.row}>
    {icon && <View style={{ width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: danger ? t.dangerBg : t.calmBg }}><Ionicons name={icon} size={20} color={danger ? t.danger : t.calm} /></View>}
    <View style={{ flex: 1, gap: 1 }}><T weight="500" color={danger ? t.danger : undefined}>{title}</T>{!!note && <T size={14} dim>{note}</T>}</View>{!!value && <T size={15} dim>{value}</T>}{right}
    {on !== undefined ? <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><Switch value={on} thumbColor={on ? t.onAccent : t.dark ? t.text : '#FFFFFF'} trackColor={{ true: t.accent, false: t.dim + '66' }} /></View> : onPress && !danger && !right && <Ionicons name="chevron-forward" size={18} color={t.dim} />}</Pressable>;
}
/** Soft light in the app's colours behind the top of a screen. */
export function Glow() {
  const t = useTheme(); const a = (x: number) => Math.round(x * t.glow * 255).toString(16).padStart(2, '0');
  return <View pointerEvents="none" renderToHardwareTextureAndroid style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: 380 }, fill(`radial-gradient(circle at 12% 0%, #FF7A70${a(1)} 0%, #FF7A7000 58%), radial-gradient(circle at 92% 6%, #9B6BFF${a(0.95)} 0%, #9B6BFF00 56%), radial-gradient(circle at 55% 0%, #FFC861${a(0.45)} 0%, #FFC86100 50%)`)]} />;
}
/** Colours and an initial derived from the name, so chats are easy to tell apart. The name is always written beside it. */
const HUES = [['#F0503C', '#C2247A'], ['#C2247A', '#7434D6'], ['#7A4BE8', '#3A56D8'], ['#2F7BE8', '#0E8C9C'], ['#0B8F86', '#137A4A'], ['#D9551E', '#B3261E'], ['#B0349E', '#5A3FD0'], ['#3E8E2E', '#0C7F78'], ['#E0457B', '#B8472A'], ['#4668E0', '#8A35C4']] as const;
export function Avatar({ name, size = 52, verified, ring }: { name: string; size?: number; verified?: boolean; /** Draws a ring around it, bright when there is something new. */ ring?: 'new' | 'quiet' }) {
  const t = useTheme(); let h = 0; for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; h = (h ^ (h >>> 15)) >>> 0;
  const [a, b] = HUES[h % HUES.length]!;
  const face = <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ width: size, height: size, borderRadius: size * 0.38, alignItems: 'center', justifyContent: 'center' }, fill(`linear-gradient(145deg, ${a}, ${b})`)]}><RNText allowFontScaling={false} style={{ fontFamily: 'Figtree', color: '#fff', fontSize: size * 0.42, fontWeight: '700' }}>{name[0]?.toUpperCase()}</RNText>
    {verified && <View style={{ position: 'absolute', right: -3, bottom: -3, padding: 1.5, borderRadius: 20, backgroundColor: t.bg }}><Ionicons name="shield-checkmark" size={size * 0.27} color={t.calm} /></View>}</View>;
  if (!ring) return face;
  return <View style={[{ padding: 3, borderRadius: size * 0.38 + 6 }, ring === 'new' ? fill('linear-gradient(135deg, #FFC861, #FF6B7A 50%, #A56BFF)') : { backgroundColor: t.line }]}><View style={{ padding: 3, borderRadius: size * 0.38 + 3, backgroundColor: t.bg }}>{face}</View></View>;
}
export function Empty({ icon, title, note, children }: { icon?: Icon; title: string; note: string; children?: ReactNode }) {
  const t = useTheme(); return <View style={s.empty}>{icon ? <View style={{ width: 84, height: 84, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: t.calmBg }}><Ionicons name={icon} size={38} color={t.calm} /></View> : <Logo size={120} alive />}<T size={23} weight="700" style={{ textAlign: 'center' }}>{title}</T><T dim style={{ textAlign: 'center', maxWidth: 320 }}>{note}</T>{children && <View style={{ alignSelf: 'stretch', marginTop: 8 }}>{children}</View>}</View>;
}
export function Loading({ label = 'Loading' }: { label?: string }) { return <View style={s.empty} accessible accessibilityLabel={label}><Logo size={72} alive /></View>; }
export function Notice({ children, tone = 'warn', onPress, action, icon }: { children: ReactNode; tone?: 'warn' | 'plain'; onPress?: () => void; action?: string; icon?: Icon }) {
  const t = useTheme(); return <View accessibilityLiveRegion="polite" style={[s.notice, { backgroundColor: tone === 'warn' ? t.warnBg : t.raised }]}><Ionicons name={icon ?? (tone === 'warn' ? 'alert-circle-outline' : 'information-circle-outline')} size={20} color={tone === 'warn' ? t.accent : t.dim} style={{ marginTop: 1 }} /><View style={{ flex: 1, gap: 6 }}><T size={14.5}>{children}</T>{onPress && <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}><T size={14.5} weight="700" color={t.accent}>{action}</T></Pressable>}</View></View>;
}
export function NetBanner() {
  const { net, signedOutRemotely } = useApp(); const [late, setLate] = useState(false);
  useEffect(() => { if (net !== 'offline') { setLate(false); return; } const x = setTimeout(() => setLate(true), 1200); return () => clearTimeout(x); }, [net]);
  if (signedOutRemotely) return <Notice action="Sign in again" onPress={() => router.push('/signin')}>This phone was signed out. You can read your history but not send or receive.</Notice>;
  return late ? <Notice tone="plain" icon="cloud-offline-outline">You’re offline. Messages will be sent when you reconnect.</Notice> : null;
}
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
export const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
export const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const day = (at: number) => { const d = new Date(at), n = new Date(); if (d.toDateString() === n.toDateString()) return 'Today'; n.setDate(n.getDate() - 1); return d.toDateString() === n.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: 8, gap: 2 }, icon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  button: { flexDirection: 'row', gap: 10, minHeight: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 12 }, input: { fontFamily: 'Figtree', minHeight: 56, borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 12, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingHorizontal: 14, paddingVertical: 11 }, empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  notice: { flexDirection: 'row', gap: 10, marginHorizontal: 12, marginVertical: 6, padding: 14, borderRadius: 18 },
});

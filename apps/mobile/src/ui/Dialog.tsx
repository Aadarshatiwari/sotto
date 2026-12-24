import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useCallOnTop } from '../lib/calls.ts';
import { T } from './T.tsx';
import { fill, useTheme } from './theme.ts';

export type Choice = { text: string; style?: 'cancel' | 'destructive'; selected?: boolean; onPress?: () => void };
type Ask = { title: string; note?: string; choices: Choice[]; input?: { value: string; save: (x: string) => void } };
let queue: Ask[] = [];
const subs = new Set<() => void>(); const emit = () => subs.forEach((f) => f());

/** The app's own dialog, called like React Native's Alert.alert. Several wait their turn. */
export function ask(title: string, note?: string, choices: Choice[] = [{ text: 'OK' }]): void { queue = [...queue, { title, note, choices }]; emit(); }

export function askText(title: string, note: string, value: string, save: (x: string) => void): void { queue = [...queue, { title, note, choices: [{ text: 'Cancel', style: 'cancel' }, { text: 'Save' }], input: { value, save } }]; emit(); }

export function DialogHost() {
  const t = useTheme(); const d = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => queue[0]);
  const [text, setText] = useState(''); useEffect(() => { setText(d?.input?.value ?? ''); }, [d]);
  const covered = useCallOnTop();
  if (!d || covered) return null;
  const close = (c?: Choice) => { queue = queue.slice(1); emit(); if (d.input && c && c.style !== 'cancel') d.input.save(text); c?.onPress?.(); };
  const cancel = d.choices.find((c) => c.style === 'cancel'); const picks = d.choices.some((c) => c.selected !== undefined);
  return <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close(cancel)}>
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'center', padding: 28 }}>
      <Pressable accessible={false} importantForAccessibility="no" onPress={() => { if (cancel || d.choices.length === 1 || picks) close(cancel); }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: t.shade }} />
      <View accessibilityViewIsModal accessibilityRole="alert" style={{ alignSelf: 'center', width: '100%', maxWidth: 400, maxHeight: '86%', borderRadius: 28, backgroundColor: t.raised, overflow: 'hidden' }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 10 }} bounces={false} keyboardShouldPersistTaps="handled"><T size={21} weight="700">{d.title}</T>{!!d.note && <T size={15.5} dim>{d.note}</T>}
          {d.input && <TextInput autoFocus testID="dialog-text" accessibilityLabel={d.title} value={text} onChangeText={setText} maxLength={40} cursorColor={t.accent} style={{ marginTop: 6, minHeight: 52, borderRadius: 18, borderWidth: 1.5, borderColor: t.accent, paddingHorizontal: 16, color: t.text, fontFamily: 'Figtree', fontSize: 17 }} />}</ScrollView>
        <View style={picks ? { paddingHorizontal: 12, paddingBottom: 14 } : { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, padding: 16, paddingTop: 0 }}>
          {d.choices.map((c) => picks
            ? <Pressable key={c.text} accessibilityRole="radio" accessibilityState={{ checked: !!c.selected }} accessibilityLabel={c.text} onPress={() => close(c)} android_ripple={{ color: t.line }} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 12, borderRadius: 14, overflow: 'hidden' }}><Ionicons name={c.selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={c.selected ? t.accent : t.dim} /><T style={{ flexShrink: 1 }}>{c.text}</T></Pressable>
            : <Pressable key={c.text} accessibilityRole="button" accessibilityLabel={c.text} onPress={() => close(c)} android_ripple={{ color: t.line }} style={{ minHeight: 46, minWidth: 72, paddingHorizontal: 18, borderRadius: 23, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', ...(c.style === 'destructive' ? { backgroundColor: t.dangerBg } : c.style === 'cancel' ? {} : fill(t.sun)) }}><T weight="600" color={c.style === 'destructive' ? t.danger : c.style === 'cancel' ? t.dim : t.onSun}>{c.text}</T></Pressable>)}
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { type Chat, nameOf } from '../core/db.ts';
import { db, useQuery } from '../lib/app.ts';
import { MediaError, pickBackground } from '../lib/media.ts';
import { Backdrop, type Bg, PRESETS, setBackground, useBackground } from '../ui/Backdrop.tsx';
import { ask } from '../ui/Dialog.tsx';
import { Button, Screen, T, fill, useTheme } from '../ui/kit.tsx';

/** For one chat when opened from its details, otherwise for all chats. */
export default function Background() {
  const { peer } = useLocalSearchParams<{ peer?: string }>(); const t = useTheme(); const bg = useBackground(peer); const [busy, setBusy] = useState(false);
  const chat = useQuery(async () => (peer ? db.get<Chat>('SELECT * FROM chats WHERE peer = ?', peer) : null), [peer]); const own = !!bg && 'file' in bg;
  const use = (b: Bg) => void setBackground(b, peer).catch(() => ask('Couldn’t change the background'));
  const photo = async () => { setBusy(true); try { const f = await pickBackground(); if (f) await setBackground(f, peer); } catch (e) { ask('Couldn’t use that photo', e instanceof MediaError ? e.message : 'Try a different one.'); } finally { setBusy(false); } };
  const box = (on: boolean) => ({ width: '100%', aspectRatio: 0.72, borderRadius: 20, overflow: 'hidden', borderWidth: on ? 3 : 1, borderColor: on ? t.accent : t.line, alignItems: 'center', justifyContent: 'center', backgroundColor: t.raised } as const);
  return <Screen title="Chat background" scroll>
    <View style={{ height: 240, borderRadius: 26, overflow: 'hidden', justifyContent: 'flex-end', padding: 14, gap: 6 }} importantForAccessibility="no-hide-descendants"><Backdrop bg={bg} />
      <View style={{ alignSelf: 'flex-start', maxWidth: '78%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderBottomLeftRadius: 4, backgroundColor: t.theirs }}><T>How does this look?</T></View><View style={{ alignSelf: 'flex-end', maxWidth: '78%', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderBottomRightRadius: 4, ...fill(t.sun) }}><T color={t.onSun}>Just right.</T></View></View>
    <T dim>{peer ? `Only for your chat with ${chat ? nameOf(chat) : 'this person'}, and only on this phone.` : 'For all chats, and only on this phone. You can also pick one for a single chat in its details.'}</T>
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, rowGap: 14 }}>
      {PRESETS.map((p) => { const on = !own && (bg as { p?: string } | undefined)?.p === p.id; return <Pressable key={p.id} accessibilityRole="radio" accessibilityLabel={p.name} accessibilityState={{ checked: on }} onPress={() => use({ p: p.id })} style={{ width: '33.33%', paddingHorizontal: 6, gap: 6 }}><View style={box(on)}><Backdrop bg={{ p: p.id }} />{on && <Check />}</View><T size={14} weight="500" style={{ textAlign: 'center' }}>{p.name}</T></Pressable>; })}
      <Pressable accessibilityRole="button" accessibilityLabel="Your photo" accessibilityState={{ selected: own }} disabled={busy} onPress={() => void photo()} style={{ width: '33.33%', paddingHorizontal: 6, gap: 6 }}><View style={box(own)}>{own && <Backdrop bg={bg} />}{busy ? <ActivityIndicator color={t.accent} /> : own ? <Check /> : <Ionicons name="image-outline" size={30} color={t.calm} />}</View><T size={14} weight="500" style={{ textAlign: 'center' }}>Your photo</T></Pressable></View>
    {!!peer && <Button kind="quiet" title="Use this for all chats" onPress={() => { if (bg) void setBackground(bg).then(() => ask('Used for all chats'), () => ask('Couldn’t change the background')); }} />}
  </Screen>;
}
function Check() { const t = useTheme(); return <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={21} color={t.onAccent} /></View>; }

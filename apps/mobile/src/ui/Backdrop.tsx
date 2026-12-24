import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { db, getSetting, mediaFile, setSetting, useQuery } from '../lib/app.ts';
import { photoData } from '../lib/media.ts';
import { useTheme } from './theme.ts';

/** What is behind the messages: one of the colours below, or a photo stored encrypted like any other file. */
export type Bg = { p: string } | { file: string; key: string };
export const PRESETS: { id: string; name: string; dark: [string, string]; light: [string, string] }[] = [
  { id: 'quiet', name: 'Quiet', dark: ['#0A0D11', '#0A0D11'], light: ['#F3EDE1', '#F3EDE1'] }, { id: 'ember', name: 'Ember', dark: ['#2A1710', '#0E0B0C'], light: ['#FFE6CC', '#F9D3C2'] },
  { id: 'lagoon', name: 'Lagoon', dark: ['#0C2A2E', '#090F18'], light: ['#D3F0EA', '#CBE1F2'] }, { id: 'dusk', name: 'Dusk', dark: ['#251B3D', '#0D0E1A'], light: ['#E6DCF7', '#F8D9E0'] },
  { id: 'forest', name: 'Forest', dark: ['#13281B', '#0A100D'], light: ['#DDEFD6', '#EFEFD0'] }, { id: 'rose', name: 'Rose', dark: ['#33141F', '#110B10'], light: ['#FCDCE4', '#FBE9DA'] },
  { id: 'ocean', name: 'Ocean', dark: ['#0F2340', '#080C14'], light: ['#D2E4FB', '#DDF3F5'] }, { id: 'graphite', name: 'Graphite', dark: ['#23262B', '#121417'], light: ['#E9EAEC', '#D9DCE0'] },
];
const parse = (v: string | null): Bg | null => { try { return v ? (JSON.parse(v) as Bg) : null; } catch { return null; } };
/** A chat's own background, or the one for all chats. */
export const useBackground = (peer?: string) => useQuery(async () => (peer ? parse(await getSetting('bg:' + peer)) : null) ?? parse(await getSetting('bg')) ?? { p: 'quiet' }, [peer]);
export async function setBackground(bg: Bg, peer?: string): Promise<void> {
  // Choosing one for all chats replaces the ones set for single chats.
  if (!peer) await db.run("DELETE FROM settings WHERE k LIKE 'bg:%'");
  await setSetting(peer ? 'bg:' + peer : 'bg', JSON.stringify(bg));
  await tidyBackgrounds();
}
/** Deletes background photos that no chat uses any more, and settings of chats that are gone. */
export async function tidyBackgrounds(): Promise<void> {
  await db.run("DELETE FROM settings WHERE k LIKE 'bg:%' AND substr(k, 4) NOT IN (SELECT peer FROM chats)");
  const used = (await db.all<{ v: string }>("SELECT v FROM settings WHERE k = 'bg' OR k LIKE 'bg:%'")).map((x) => parse(x.v)).flatMap((x) => (x && 'file' in x ? [x.file] : []));
  const known = parse(await getSetting('bgfiles')) as unknown as string[] | null; const files = new Set([...(known ?? []), ...used]);
  for (const f of files) if (!used.includes(f)) { const x = mediaFile(f); if (x.exists) x.delete(); }
  await setSetting('bgfiles', JSON.stringify(used));
}
export function Backdrop({ bg }: { bg: Bg | undefined }) {
  const t = useTheme(); const file = bg && 'file' in bg ? bg : null; const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let live = true; setSrc(null); if (file) photoData({ ...file, mime: 'image/jpeg' }).then((d) => { if (live) setSrc(d); }, () => {}); return () => { live = false; }; }, [file?.file, file?.key]);
  const p = PRESETS.find((x) => bg && 'p' in bg && x.id === bg.p) ?? PRESETS[0]!; const [a, b] = t.dark ? p.dark : p.light;
  const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={[fill, { backgroundColor: b, overflow: 'hidden' }]}>
    {file ? src && <><Image source={{ uri: src }} cachePolicy="memory" contentFit="cover" style={fill} />{t.dark && <View style={[fill, { backgroundColor: '#00000059' }]} />}</>
      : <View style={[fill, { experimental_backgroundImage: `linear-gradient(170deg, ${a}, ${b})` }]}><Pattern /></View>}</View>;
}
/** The quiet background: the app's own mark, small and faint. */
function Pattern() {
  const t = useTheme(); const [box, setBox] = useState({ w: 0, h: 0 }); const S = 240; const n = Math.ceil(box.w / S) * Math.ceil(box.h / S); const tiles = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  return <View onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox((b) => (w === b.w && h <= b.h ? b : { w, h: Math.max(h, b.h) })); }} style={{ flex: 1, opacity: t.patternOpacity }}>
    <View style={{ width: Math.ceil(box.w / S) * S, flexDirection: 'row', flexWrap: 'wrap' }}>{tiles.map((i) => <Image key={i} source={require('../../assets/quiet.png')} tintColor={t.pattern} style={{ width: S, height: S }} />)}</View></View>;
}

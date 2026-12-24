import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { db, getSetting, mediaFile, setSetting, useQuery } from '../lib/app.ts';
import { photoData } from '../lib/media.ts';
import { useTheme } from './theme.ts';

/** What is behind the messages: one of the colours below, or a photo stored encrypted like any other file. */
export type Bg = { p: string } | { file: string; key: string };
export const PRESETS: { id: string; name: string; dark: [string, string]; light: [string, string] }[] = [
  { id: 'quiet', name: 'Aurora', dark: ['#2A1338', '#0B0912'], light: ['#FFF0E6', '#F6F0FF'] }, { id: 'ember', name: 'Sunrise', dark: ['#5A2418', '#1A0B1C'], light: ['#FFE3B0', '#FFC9C2'] },
  { id: 'lagoon', name: 'Lagoon', dark: ['#0B4A50', '#0B1330'], light: ['#BFF3E6', '#C3DEFF'] }, { id: 'dusk', name: 'Dusk', dark: ['#43237A', '#150C2A'], light: ['#DCCBFF', '#FFD0E6'] },
  { id: 'forest', name: 'Garden', dark: ['#1C5236', '#0A1A18'], light: ['#CFF5C4', '#F3F3B8'] }, { id: 'rose', name: 'Rose', dark: ['#6B1D45', '#1E0A1C'], light: ['#FFC9DC', '#FFE2CC'] },
  { id: 'ocean', name: 'Ocean', dark: ['#17418C', '#0A0F28'], light: ['#BBD9FF', '#C8F4F6'] }, { id: 'graphite', name: 'Plain', dark: ['#0B0912', '#0B0912'], light: ['#FCFAFF', '#FCFAFF'] },
];
const parse = (v: string | null): Bg | null => { try { return v ? (JSON.parse(v) as Bg) : null; } catch { return null; } };
/** A chat's own background, or the one for all chats. */
export const useBackground = (peer?: string) => useQuery(async () => (peer ? parse(await getSetting('bg:' + peer)) : null) ?? parse(await getSetting('bg')) ?? { p: 'quiet' }, [peer], undefined, 'bg:' + (peer ?? ''));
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
  return <View pointerEvents="none" renderToHardwareTextureAndroid importantForAccessibility="no-hide-descendants" style={[fill, { backgroundColor: b, overflow: 'hidden' }]}>
    {file ? src && <><Image source={{ uri: src }} cachePolicy="memory" contentFit="cover" style={fill} />{t.dark && <View style={[fill, { backgroundColor: '#00000059' }]} />}</>
      : <View style={[fill, { experimental_backgroundImage: `linear-gradient(170deg, ${a}, ${b})` }]}><Pattern /></View>}</View>;
}
/** The quiet background: the app's own mark, small and faint. */
function Pattern() {
  const t = useTheme(); const [box, setBox] = useState({ w: 0, h: 0 }); const S = 240; const n = Math.ceil(box.w / S) * Math.ceil(box.h / S); const tiles = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  return <View onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox((b) => (w === b.w && h <= b.h ? b : { w, h: Math.max(h, b.h) })); }} style={{ flex: 1, opacity: t.patternOpacity }}>
    <View style={{ width: Math.ceil(box.w / S) * S, flexDirection: 'row', flexWrap: 'wrap' }}>{tiles.map((i) => <Image key={i} source={require('../../assets/quiet.png')} tintColor={t.pattern} style={{ width: S, height: S }} />)}</View></View>;
}

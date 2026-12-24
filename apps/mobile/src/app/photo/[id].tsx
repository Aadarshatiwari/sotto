import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import { useLocalSearchParams } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { Att } from '../../core/db.ts';
import { db, useQuery } from '../../lib/app.ts';
import { openCopy, photoData } from '../../lib/media.ts';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import type { Msg } from '../../core/db.ts';
import { ask } from '../../ui/Dialog.tsx';
import { Empty, IconButton, Loading, Screen, T, day, goBack, time } from '../../ui/kit.tsx';

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>(); const a = useQuery(() => db.get<Att>('SELECT * FROM attachments WHERE msg_id = ?', id), [id]); const [src, setSrc] = useState<string | null>(null), [bad, setBad] = useState(false);
  useEffect(() => { if (!a?.file) return; let live = true, close = () => {}; (async () => { if (a.kind === 'photo') { const d = await photoData(a); if (live) setSrc(d); } else { const c = await openCopy(a); close = c.close; if (live) setSrc(c.uri); else c.close(); } })().catch(() => setBad(true)); return () => { live = false; close(); }; }, [a?.file]);
  const save = () => ask('Save to gallery?', 'The copy will be outside Sotto. Other apps can see it, and it may be backed up to the cloud.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Save', onPress: () => void (async () => { let c; try { c = await openCopy(a!); if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw 0; await MediaLibrary.Asset.create(c.uri); ask('Saved to your gallery'); } catch { ask('Couldn’t save it'); } finally { c?.close(); } })() }]);
  const m = useQuery(() => db.get<Msg & { username: string }>('SELECT m.*, c.username FROM messages m JOIN chats c ON c.peer = m.peer WHERE m.id = ?', id), [id]);
  if (bad || a === null || (a && !a.file)) return <Screen title=""><Empty icon="image-outline" title="Can’t show this" note="The file is missing or damaged." /></Screen>;
  // Always black, in both themes, so the picture is all there is.
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}><StatusBar style="light" /><NavigationBar style="light" />
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: 8, gap: 6 }}><IconButton name="arrow-back" color="#fff" label="Back" onPress={goBack} /><View style={{ flex: 1 }}>{m && <><T size={17} weight="600" color="#fff" numberOfLines={1}>{m.mine ? 'You' : m.username}</T><T size={13} color="#C9CDD3">{day(m.at)}, {time(m.at)}</T></>}</View>{src && <IconButton name="download-outline" color="#fff" label="Save to gallery" onPress={save} />}</View>
    {!src || !a ? <Loading /> : a.kind === 'photo' ? <Zoom uri={src} /> : <Player uri={src} />}</SafeAreaView>;
}
function Player({ uri }: { uri: string }) { const p = useVideoPlayer({ uri }, (x) => x.play()); return <VideoView player={p} style={{ flex: 1 }} contentFit="contain" accessibilityLabel="Video" />; }
function Zoom({ uri }: { uri: string }) {
  const { width, height } = useWindowDimensions(); const k = useSharedValue(1), k0 = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), x0 = useSharedValue(0), y0 = useSharedValue(0);
  const reset = () => { 'worklet'; k.value = withTiming(1); x.value = withTiming(0); y.value = withTiming(0); };
  const pinch = Gesture.Pinch().onStart(() => { k0.value = k.value; }).onUpdate((e) => { k.value = Math.min(6, Math.max(0.8, k0.value * e.scale)); }).onEnd(() => { if (k.value <= 1.05) reset(); });
  const pan = Gesture.Pan().onStart(() => { x0.value = x.value; y0.value = y.value; }).onUpdate((e) => { if (k.value > 1) { const mx = (width * (k.value - 1)) / 2, my = (height * (k.value - 1)) / 2; x.value = Math.min(mx, Math.max(-mx, x0.value + e.translationX)); y.value = Math.min(my, Math.max(-my, y0.value + e.translationY)); } else if (k.value === 1 && e.numberOfPointers === 1) y.value = Math.max(0, e.translationY); })
    .onEnd((e) => { if (k.value !== 1) return; if (y.value > 140 || e.velocityY > 1200) runOnJS(goBack)(); else y.value = withTiming(0); });
  const twice = Gesture.Tap().numberOfTaps(2).onEnd(() => { if (k.value > 1) reset(); else k.value = withTiming(2.5); });
  const st = useAnimatedStyle(() => ({ opacity: k.value > 1 ? 1 : interpolate(y.value, [0, 400], [1, 0.4], 'clamp'), transform: [{ translateX: x.value }, { translateY: y.value }, { scale: k.value }] }));
  return <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, twice)}><View style={{ flex: 1, overflow: 'hidden' }}><Animated.View style={[{ flex: 1 }, st]}><Image source={{ uri }} cachePolicy="memory" contentFit="contain" accessibilityLabel="Photo" style={{ flex: 1 }} /></Animated.View></View></GestureDetector>;
}

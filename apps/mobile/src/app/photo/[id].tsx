import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import { useLocalSearchParams } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { Alert, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import type { Att } from '../../core/db.ts';
import { db, useQuery } from '../../lib/app.ts';
import { openCopy, photoData } from '../../lib/media.ts';
import { Empty, IconButton, Loading, Screen } from '../../ui/kit.tsx';

export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>(); const a = useQuery(() => db.get<Att>('SELECT * FROM attachments WHERE msg_id = ?', id), [id]); const [src, setSrc] = useState<string | null>(null), [bad, setBad] = useState(false);
  useEffect(() => { if (!a?.file) return; let live = true, close = () => {}; (async () => { if (a.kind === 'photo') { const d = await photoData(a); if (live) setSrc(d); } else { const c = await openCopy(a); close = c.close; if (live) setSrc(c.uri); else c.close(); } })().catch(() => setBad(true)); return () => { live = false; close(); }; }, [a?.file]);
  const save = () => Alert.alert('Save to gallery?', 'The copy will be outside Sotto. Other apps can see it, and it may be backed up to the cloud.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Save', onPress: () => void (async () => { let c; try { c = await openCopy(a!); if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw 0; await MediaLibrary.Asset.create(c.uri); Alert.alert('Saved to your gallery'); } catch { Alert.alert('Couldn’t save it'); } finally { c?.close(); } })() }]);
  return <Screen title="" right={src ? <IconButton name="download-outline" label="Save to gallery" onPress={save} /> : undefined}>{bad || a === null || (a && !a.file) ? <Empty icon="image-outline" title="Can’t show this" note="The file is missing or damaged." /> : !src || !a ? <Loading /> : a.kind === 'photo' ? <Zoom uri={src} /> : <Player uri={src} />}</Screen>;
}
function Player({ uri }: { uri: string }) { const p = useVideoPlayer({ uri }, (x) => x.play()); return <VideoView player={p} style={{ flex: 1 }} contentFit="contain" accessibilityLabel="Video" />; }
function Zoom({ uri }: { uri: string }) {
  const { width, height } = useWindowDimensions(); const k = useSharedValue(1), k0 = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), x0 = useSharedValue(0), y0 = useSharedValue(0);
  const reset = () => { 'worklet'; k.value = withTiming(1); x.value = withTiming(0); y.value = withTiming(0); };
  const pinch = Gesture.Pinch().onStart(() => { k0.value = k.value; }).onUpdate((e) => { k.value = Math.min(6, Math.max(0.8, k0.value * e.scale)); }).onEnd(() => { if (k.value <= 1.05) reset(); });
  const pan = Gesture.Pan().onStart(() => { x0.value = x.value; y0.value = y.value; }).onUpdate((e) => { if (k.value > 1) { const mx = (width * (k.value - 1)) / 2, my = (height * (k.value - 1)) / 2; x.value = Math.min(mx, Math.max(-mx, x0.value + e.translationX)); y.value = Math.min(my, Math.max(-my, y0.value + e.translationY)); } });
  const twice = Gesture.Tap().numberOfTaps(2).onEnd(() => { if (k.value > 1) reset(); else k.value = withTiming(2.5); });
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: k.value }] }));
  return <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, twice)}><View style={{ flex: 1, overflow: 'hidden' }}><Animated.View style={[{ flex: 1 }, st]}><Image source={{ uri }} cachePolicy="memory" contentFit="contain" accessibilityLabel="Photo" style={{ flex: 1 }} /></Animated.View></View></GestureDetector>;
}

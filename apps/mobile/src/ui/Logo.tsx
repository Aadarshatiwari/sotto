import { Image } from 'expo-image';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useTheme } from './theme.ts';

const A = require('../../assets/mark-a.png'), B = require('../../assets/mark-b.png'), DOT = require('../../assets/mark-dot.png');
const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;
/** The mark: two voices around a quiet centre. With `alive`, the arcs breathe; the phone's reduced-motion setting stops that. */
export function Logo({ size = 96, alive }: { size?: number; alive?: boolean }) {
  const t = useTheme(); const a = useSharedValue(0), b = useSharedValue(0);
  useEffect(() => {
    if (!alive) return; const wave = withRepeat(withSequence(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.quad) })), -1, false, undefined, ReduceMotion.System);
    a.value = wave; b.value = withDelay(450, wave);
  }, [alive, a, b]);
  const sa = useAnimatedStyle(() => ({ transform: [{ translateX: -a.value * size * 0.035 }], opacity: 1 - a.value * 0.18 })), sb = useAnimatedStyle(() => ({ transform: [{ translateX: b.value * size * 0.035 }], opacity: 1 - b.value * 0.18 }));
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
    <Animated.View style={[fill, sa]}><Image source={A} tintColor={t.accent} style={fill} /></Animated.View><Animated.View style={[fill, sb]}><Image source={B} tintColor={t.calm} style={fill} /></Animated.View><Image source={DOT} tintColor={t.text} style={fill} /></View>;
}

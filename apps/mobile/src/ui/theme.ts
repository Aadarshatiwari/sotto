import { useColorScheme } from 'react-native';
import { useThemeChoice } from './state.ts';

/** Every text and background pair here was measured at 4.5:1 or better (scripts/art/contrast.py). */
const dark = {
  bg: '#0D1014', chat: '#0A0D11', raised: '#171C23', high: '#212832', line: '#252D38', text: '#F6F1E7', dim: '#A3ADBC', accent: '#F2B880', onAccent: '#23160A', calm: '#7FD1C1', calmBg: '#15302E',
  mine: '#46331F', mineDim: '#D2BFA9', theirs: '#1C232C', danger: '#FF8F85', dangerBg: '#3A1E1E', warnBg: '#33261A', pattern: '#FFFFFF', patternOpacity: 0.035, shade: '#000000A6', dark: true,
};
const light: typeof dark = {
  bg: '#FBF8F2', chat: '#F3EDE1', raised: '#FFFFFF', high: '#EFE8DA', line: '#E6DFD1', text: '#1B1F27', dim: '#59616E', accent: '#8F4E12', onAccent: '#FFFFFF', calm: '#0F6B5C', calmBg: '#DDF0EB',
  mine: '#FBDDBB', mineDim: '#6B4F31', theirs: '#FFFFFF', danger: '#B3261E', dangerBg: '#FBE3E0', warnBg: '#FDEFD9', pattern: '#6B4A20', patternOpacity: 0.07, shade: '#1B1F2773', dark: false,
};
export type Theme = typeof dark;
/** Dark unless the user picks light or "match phone". */
export function useTheme(): Theme { const c = useThemeChoice(); const sys = useColorScheme(); return (c === 'system' ? sys !== 'light' : c === 'dark') ? dark : light; }

import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';
import { useThemeChoice } from './state.ts';

/** Sunrise: the app's signature gradient, for your own messages and main buttons. Text on it is dark, never white. */
const sun = { sunA: '#FFC861', sunB: '#FF8A70', onSun: '#2A1206', sun: 'linear-gradient(135deg, #FFC861, #FF8A70)', mineDim: '#5A2A12', mineLink: '#083C38', mineBad: '#7A0C0C' };
/** Every text and background pair here was measured at 4.5:1 or better (scripts/art/contrast.py). */
const dark = {
  ...sun, bg: '#16131F', chat: '#14111D', raised: '#231F31', high: '#322D45', line: '#38334D', text: '#FBF8FF', dim: '#B0AAC4', accent: '#FFB06B', onAccent: '#2A1206', calm: '#5EE6CF', calmBg: '#12352F',
  theirs: '#2E2942', danger: '#FF9AA0', dangerBg: '#4A1F2D', warnBg: '#3A2717', pattern: '#FFFFFF', patternOpacity: 0.04, shade: '#05030CB8', glow: 0.34, dark: true,
};
const light: typeof dark = {
  ...sun, bg: '#FFFFFF', chat: '#FCFAFF', raised: '#F6F2FB', high: '#EBE5F5', line: '#E7E0F1', text: '#17121F', dim: '#605970', accent: '#B2380C', onAccent: '#FFFFFF', calm: '#00645A', calmBg: '#D5F5EE',
  theirs: '#EFE9F8', danger: '#B3182C', dangerBg: '#FFE3E6', warnBg: '#FFEEDB', pattern: '#7A4BB0', patternOpacity: 0.07, shade: '#17121F80', glow: 0.34, dark: false,
};
export type Theme = typeof dark;
/** Light unless the user picks dark or "match phone". */
export function useChosenTheme(): Theme { const c = useThemeChoice(); const sys = useColorScheme(); return (c === 'system' ? sys !== 'light' : c === 'dark') ? dark : light; }
/** Worked out once at the top of the app. Hundreds of texts and buttons read it, so it must cost nothing. */
const Current = createContext<Theme>(light);
export const ThemeProvider = Current.Provider;
export const useTheme = () => useContext(Current);
/** A gradient background. React Native draws it natively, so it costs no extra view. */
export const fill = (css: string) => ({ experimental_backgroundImage: css });

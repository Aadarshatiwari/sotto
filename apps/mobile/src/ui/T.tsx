import { Text as RNText, type TextProps } from 'react-native';
import { useTheme } from './theme.ts';

export type TProps = TextProps & { size?: number; dim?: boolean; bold?: boolean; weight?: '400' | '500' | '600' | '700'; color?: string };
export function T({ size = 16, dim, bold, weight, color, style, ...p }: TProps) {
  const t = useTheme();
  return <RNText {...p} style={[{ fontFamily: 'Figtree', color: color ?? (dim ? t.dim : t.text), fontSize: size, lineHeight: Math.round(size * (size > 22 ? 1.2 : 1.36)), fontWeight: weight ?? (bold ? '600' : '400') }, size > 22 && { letterSpacing: -0.4 }, style]} />;
}

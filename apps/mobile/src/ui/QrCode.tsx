import qrcode from 'qrcode-generator';
import { memo, useMemo } from 'react';
import { PixelRatio, View } from 'react-native';

/** Draws each run of dark modules as one plain view, sized to whole pixels so the edges stay sharp. */
export const QrCode = memo(function QrCode({ value, size }: { value: string; size: number }) {
  const { n, runs } = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(value, 'Byte'); q.make(); const n = q.getModuleCount(); const runs: [number, number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (!q.isDark(r, c)) continue; let w = 1; while (c + w < n && q.isDark(r, c + w)) w++; runs.push([r, c, w]); c += w; }
    return { n, runs };
  }, [value]);
  const m = Math.floor((size * PixelRatio.get()) / n) / PixelRatio.get();
  return <View style={{ width: m * n, height: m * n, backgroundColor: '#fff' }}>{runs.map(([r, c, w]) => <View key={`${r}.${c}`} style={{ position: 'absolute', top: r * m, left: c * m, width: w * m, height: m, backgroundColor: '#000' }} />)}</View>;
});

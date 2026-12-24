/** Photos that were just on screen, decrypted, in memory only. Without this every photo is decrypted again each time it scrolls into view. */
const kept = new Map<string, string>(); const MAX = 24 * 1024 * 1024; let size = 0;
export const peekPhoto = (file: string | null | undefined): string | null => (file ? kept.get(file) ?? null : null);
export function keepPhoto(file: string, data: string): string {
  dropPhoto(file); if (data.length > MAX / 3) return data;
  kept.set(file, data); size += data.length;
  for (const [f] of kept) { if (size <= MAX) break; dropPhoto(f); }
  return data;
}
export function dropPhoto(file: string): void { const d = kept.get(file); if (d !== undefined) { size -= d.length; kept.delete(file); } }
export function dropPhotos(): void { kept.clear(); size = 0; }

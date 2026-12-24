/** Splits text into plain parts and web links. Only http and https count, so a message cannot open other apps. */
export type Part = { text: string; url?: string };
const LINK = /\bhttps?:\/\/[^\s<>"']+/gi;
export function parts(text: string): Part[] {
  const out: Part[] = []; let at = 0;
  for (const m of text.matchAll(LINK)) {
    let u = m[0].replace(/[.,!?;:…]+$/, ''); if (u.endsWith(')') && !u.includes('(')) u = u.slice(0, -1);
    try { new URL(u); } catch { continue; }
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: u, url: u }); at = m.index + u.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
/** One to three emoji on their own are shown large. */
export const onlyEmoji = (s: string) => /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*\s?){1,3}$/u.test(s.trim());

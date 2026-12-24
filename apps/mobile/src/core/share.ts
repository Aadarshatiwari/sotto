/**
 * Returns `next`, but keeps every part of `old` that has not changed, so the screen redraws only what did.
 * List items are matched by id, because a new message moves all the others along.
 */
export function share<T>(old: unknown, next: T): T {
  if (Object.is(old, next)) return next;
  if (Array.isArray(old) && Array.isArray(next)) {
    const key = (x: unknown): unknown => (x && typeof x === 'object' ? ((x as { id?: unknown }).id ?? (x as { peer?: unknown }).peer) : undefined);
    const byKey = new Map(old.map((x) => [key(x), x])); byKey.delete(undefined);
    const out = next.map((x, i) => share(byKey.get(key(x)) ?? old[i], x));
    return (out.length === old.length && out.every((x, i) => Object.is(x, old[i])) ? old : out) as T;
  }
  if (!plain(old) || !plain(next)) return next;
  const keys = Object.keys(next); const out: Record<string, unknown> = {}; let same = keys.length === Object.keys(old).length;
  for (const k of keys) { out[k] = share(old[k], next[k]); if (!(k in old) || !Object.is(out[k], old[k])) same = false; }
  return (same ? old : out) as T;
}
const plain = (x: unknown): x is Record<string, unknown> => { if (!x || typeof x !== 'object') return false; const p = Object.getPrototypeOf(x) as unknown; return p === Object.prototype || p === null; };

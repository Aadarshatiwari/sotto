import { expect, test } from 'vitest';
import { share } from '../src/core/share.ts';

const line = (id: string, state = 'sent') => ({ id, state, att: { w: 1 }, reactions: [{ emoji: 'x' }] });
test('unchanged data keeps its identity', () => { const a = [line('1'), line('2')]; expect(share(a, [line('1'), line('2')])).toBe(a); });
test('only the changed message is new, also when a new one moves the others', () => {
  const a = [line('1'), line('2'), line('3')]; const next = [line('2'), line('3', 'read'), line('4')]; const r = share(a, next);
  expect(r).toEqual(next); expect(r[0]).toBe(a[1]); expect(r[1]).not.toBe(a[2]); expect(r[1]!.att).toBe(a[2]!.att);
});
test('the result always equals the new data', () => {
  for (const [a, b] of [[[1, 2], [1]], [{ a: 1, b: 2 }, { a: 1 }], [{ a: 1 }, { a: 1, b: undefined }], [null, { a: 1 }], [{ a: 1 }, null], [[], [line('1')]], [[line('1')], []]] as const) expect(share(a, b)).toStrictEqual(b);
});

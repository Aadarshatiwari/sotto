import { expect, test } from 'vitest';
import { onlyEmoji, parts } from '../src/ui/text.ts';

test('links are found without trailing punctuation, and nothing else is a link', () => {
  expect(parts('see https://a.example/x?y=1, ok')).toEqual([{ text: 'see ' }, { text: 'https://a.example/x?y=1', url: 'https://a.example/x?y=1' }, { text: ', ok' }]);
  expect(parts('(https://a.example)').find((p) => p.url)?.url).toBe('https://a.example');
  for (const s of ['javascript:alert(1)', 'intent://x', 'tel:123', 'file:///etc', 'plain', '']) expect(parts(s).some((p) => p.url)).toBe(false);
  const long = 'https://a.example/' + 'a'.repeat(8000); expect(parts(long).map((p) => p.text).join('')).toBe(long);
});
test('only short emoji messages are enlarged', () => {
  for (const s of ['👍', '❤️', '👩‍💻 🎉', '👍🏽']) expect(onlyEmoji(s), s).toBe(true);
  for (const s of ['1', 'ok 👍', '👍👍👍👍', '', '#']) expect(onlyEmoji(s), s).toBe(false);
});

import { expect, it } from 'vitest';

import { MAX_TEXT_LENGTH, validateExample } from './validation';

function form(text?: string | File) {
  const data = new FormData();
  if (text !== undefined) data.set('text', text);
  return data;
}

it('removes the spaces around the text', () => {
  expect(validateExample(form('  hello '))).toEqual({ text: 'hello' });
});

it('accepts the longest text and rejects one more character', () => {
  const longest = 'a'.repeat(MAX_TEXT_LENGTH);
  expect(validateExample(form(longest))).toEqual({ text: longest });
  expect(validateExample(form(`${longest}a`))).toHaveProperty('error');
});

it.each([
  ['no field', undefined],
  ['only spaces', '   '],
  ['a file in place of a text', new File(['hello'], 'hello.txt')],
])('rejects %s', (_name, text) => {
  expect(validateExample(form(text))).toEqual({ error: 'Enter a text.' });
});

import { expect, it } from 'vitest';

import { submitExample } from './actions';

function form(text: string) {
  const data = new FormData();
  data.set('text', text);
  return data;
}

it('answers with the text', async () => {
  expect(await submitExample({}, form(' hello '))).toEqual({ message: 'Received: hello' });
});

it('answers with the error and not with the text when the text is wrong', async () => {
  expect(await submitExample({}, form(' '))).toEqual({ error: 'Enter a text.' });
});

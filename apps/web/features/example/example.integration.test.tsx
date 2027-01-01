import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';

import { ExamplePanel } from './components/example-panel';

/* The query, the form, the server action and the validation together, with nothing replaced. */

beforeEach(async () => {
  render(await ExamplePanel());
});

async function send(text: string) {
  await userEvent.type(screen.getByLabelText('Text'), text);
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
}

it('answers a correct text', async () => {
  expect(screen.getByRole('heading')).toHaveTextContent('Example');
  await send(' hello ');
  expect(await screen.findByText('Received: hello')).toBeVisible();
});

it('explains a wrong text', async () => {
  await send('   ');
  expect(await screen.findByText('Enter a text.')).toBeVisible();
});

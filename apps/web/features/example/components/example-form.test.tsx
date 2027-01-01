import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { submitExample } from '../actions';

import { ExampleForm } from './example-form';

vi.mock('../actions', () => ({ submitExample: vi.fn() }));

async function send(text: string) {
  render(<ExampleForm />);
  await userEvent.type(screen.getByLabelText('Text'), text);
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
}

it('sends the text to the server action and shows the answer', async () => {
  vi.mocked(submitExample).mockResolvedValue({ message: 'It works' });
  await send('hello');

  expect(vi.mocked(submitExample).mock.lastCall?.[1].get('text')).toBe('hello');
  const answer = await screen.findByText('It works');
  expect(answer).toHaveRole('status');
  // The answer repeats the typed text, and a session recording must not show it.
  expect(answer).toHaveClass('ph-no-capture');
});

it('shows the error from the server', async () => {
  vi.mocked(submitExample).mockResolvedValue({ error: 'It is wrong' });
  await send('hello');

  expect(await screen.findByText('It is wrong')).toHaveRole('status');
});

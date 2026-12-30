import { render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import GlobalError from './global-error';

it('offers a retry and keeps the privacy policy link after an error', async () => {
  const retry = vi.fn();
  // This component renders <html>, so it needs the whole document.
  render(<GlobalError retry={retry} />, { container: document });
  const page = within(document.body);

  expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
  expect(page.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
  await userEvent.click(page.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

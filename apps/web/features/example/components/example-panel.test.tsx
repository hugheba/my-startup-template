import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { ExamplePanel } from './example-panel';

vi.mock('../queries', () => ({ getExampleTitle: async () => 'A title from the query' }));

it('shows the data of the query and the form', async () => {
  render(await ExamplePanel());

  expect(screen.getByRole('heading')).toHaveTextContent('A title from the query');
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
});

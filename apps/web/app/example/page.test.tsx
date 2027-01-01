import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import Page, { metadata } from './page';

// The real panel is a server component, which only Next.js can render inside a page.
vi.mock('@/features/example/components/example-panel', () => ({
  ExamplePanel: () => <p>The panel</p>,
}));

it('shows its name and the feature', () => {
  render(<Page />);

  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Example');
  expect(screen.getByText('The panel')).toBeVisible();
  expect(metadata.title).toBe('Example');
});

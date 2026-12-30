import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { AnalyticsBanner, AnalyticsSwitch } from './analytics-consent';

import type { AnalyticsState } from '@/lib/analytics';

/** Stands in for lib/analytics.ts. The integration test uses the real one. */
const analytics = vi.hoisted(() => ({
  state: 'unavailable' as AnalyticsState,
  listeners: new Set<() => void>(),
  choose: vi.fn(),
}));
vi.mock('@/lib/analytics', () => ({
  analyticsState: () => analytics.state,
  onAnalyticsChange: (callback: () => void) => {
    analytics.listeners.add(callback);
    return () => analytics.listeners.delete(callback);
  },
  chooseAnalytics: (choice: 'on' | 'off' | undefined) => {
    analytics.choose(choice);
    analytics.state = choice ?? 'undecided';
    analytics.listeners.forEach((callback) => callback());
  },
}));

const show = (state: AnalyticsState) => {
  analytics.state = state;
  return render(
    <>
      <AnalyticsBanner />
      <div id="content" tabIndex={-1} />
      <AnalyticsSwitch />
    </>,
  );
};
const banner = () => screen.queryByRole('region', { name: 'Analytics choice' });

beforeEach(() => {
  analytics.choose.mockClear();
});

// The browser test (e2e/privacy.e2e.ts) has test values, so only this one covers
// a new copy of the template: no analytics variables, no question, no control.
it('shows nothing when analytics is not configured', () => {
  show('unavailable');
  expect(banner()).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each([
  ['Accept', 'on', 'Analytics is on.'],
  ['Reject', 'off', 'Analytics is off.'],
])(
  '%s stores "%s", closes the banner and moves the focus to the page',
  async (name, choice, status) => {
    const { container } = show('undecided');
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );

    await userEvent.click(screen.getByRole('button', { name }));

    expect(analytics.choose).toHaveBeenCalledExactlyOnceWith(choice);
    expect(banner()).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(status);
    // The pressed button is gone. Without this, a keyboard user starts again at the top.
    expect(container.querySelector('#content')).toHaveFocus();
  },
);

it('turns analytics off with one press', async () => {
  show('on');
  await userEvent.click(screen.getByRole('button', { name: 'Turn off analytics' }));
  expect(analytics.choose).toHaveBeenCalledExactlyOnceWith('off');
  expect(screen.getByRole('status')).toHaveTextContent('Analytics is off.');
});

// Nobody may accept without the explanation in the banner.
it('asks again through the banner before analytics can go on', async () => {
  show('off');
  await userEvent.click(screen.getByRole('button', { name: 'Change analytics choice' }));
  expect(analytics.choose).toHaveBeenCalledExactlyOnceWith(undefined);
  await vi.waitFor(() => expect(banner()).toHaveFocus());
});

it('explains why there is no choice under Global Privacy Control', () => {
  show('gpc');
  expect(banner()).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Global Privacy Control');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('follows a change that was made in another tab', () => {
  show('on');
  analytics.state = 'off';
  act(() => analytics.listeners.forEach((callback) => callback()));
  expect(screen.getByRole('status')).toHaveTextContent('Analytics is off.');
});

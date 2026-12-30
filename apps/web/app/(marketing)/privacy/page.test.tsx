import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { POLICY_VERSION } from '@/lib/privacy-policy';

/** The page reads the analytics settings once, when it loads. */
async function show(settings: { token: string; host: string }) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', settings.token);
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', settings.host);
  const { default: Page } = await import('./page');
  return render(<Page />).container;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// The policy must say what the site really does, in both cases.
describe('the privacy policy', () => {
  it('says that there is no analytics when there is none', async () => {
    const page = await show({ token: '', host: '' });
    expect(page).toHaveTextContent('This website uses no analytics.');
    expect(page).toHaveTextContent('This website stores nothing in your browser.');
    expect(page).not.toHaveTextContent('PostHog');
  });

  it('names PostHog, what it stores and how to stop it when analytics is configured', async () => {
    const page = await show({ token: 'phc_test', host: 'https://posthog.invalid' });
    expect(screen.getByRole('link', { name: 'PostHog' })).toBeInTheDocument();
    expect(page).toHaveTextContent('analytics-consent');
    expect(page).toHaveTextContent('Turn off analytics');
    expect(page).not.toHaveTextContent('uses no analytics');
  });

  it('shows the date of the policy', async () => {
    expect(await show({ token: '', host: '' })).toHaveTextContent(POLICY_VERSION);
  });
});

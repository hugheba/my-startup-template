import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/* An integration test: our own parts work together, with nothing of ours replaced.
 *
 *   banner and footer -> lib/analytics.ts -> browser storage -> the real PostHog package
 *
 * Only the network is false, because it is outside this repository. To copy this for
 * another feature, keep that rule: replace the outside service, never your own module. */

const HOST = 'https://posthog.invalid';
const network = vi.fn<typeof fetch>(async () => Response.json({}));
const events = () => network.mock.calls.filter(([url]) => url === `${HOST}/e/`).length;

/** Opens another page, and gives PostHog time to send it. */
async function visit(path: string) {
  window.history.pushState({}, '', path);
  await new Promise((resolve) => setTimeout(resolve, 200));
}

beforeEach(async () => {
  network.mockClear();
  localStorage.clear();
  vi.stubGlobal('fetch', network);
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', HOST);
  vi.resetModules();
  // Next.js runs this file before the page.
  await import('./instrumentation-client');
  const { AnalyticsBanner } = await import('./components/analytics-consent');
  const { SiteFooter } = await import('./components/site-footer');
  render(
    <>
      <AnalyticsBanner />
      <SiteFooter />
    </>,
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('sends nothing until Accept, and stops and deletes its data after "Turn off analytics"', async () => {
  await visit('/one');
  expect(network).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
  await vi.waitFor(() => expect(events()).toBeGreaterThan(0), 5000);
  // PostHog notices this visit, so the silence after "Turn off" below means something.
  network.mockClear();
  await visit('/two');
  await vi.waitFor(() => expect(events()).toBeGreaterThan(0), 5000);
  // PostHog writes its cookie with a delay.
  await vi.waitFor(() => expect(document.cookie).toContain('ph_phc_test_posthog'), 5000);

  await userEvent.click(screen.getByRole('button', { name: 'Turn off analytics' }));
  await vi.waitFor(() => expect(document.cookie).not.toContain('ph_'));
  expect(Object.keys(localStorage)).toEqual(['analytics-consent']);
  network.mockClear();
  await visit('/three');
  expect(network).not.toHaveBeenCalled();
});

it('sends nothing after Reject, and stores only the choice', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
  await visit('/one');
  expect(network).not.toHaveBeenCalled();
  expect(Object.keys(localStorage)).toEqual(['analytics-consent']);
});

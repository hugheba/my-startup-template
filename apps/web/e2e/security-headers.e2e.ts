import { expect, test } from '@playwright/test';

import { watchPolicy } from './csp';

/* `pnpm test:e2e` runs this file on two production builds: without PostHog and with it.
 * privacy.e2e.ts looks for reports while PostHog runs. */

const posthog = process.env.NEXT_PUBLIC_POSTHOG_HOST
  ? ` ${process.env.NEXT_PUBLIC_POSTHOG_HOST}`
  : '';
const HEADERS = {
  'strict-transport-security': 'max-age=86400',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'content-security-policy-report-only': [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${posthog}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self'${posthog}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

test('a page, a missing page and a script have the security headers', async ({ page }) => {
  const script = page.waitForResponse((response) => response.url().includes('/_next/static/'));
  const answers = [
    { response: await page.goto('/'), status: 200 },
    { response: await script, status: 200 },
    { response: await page.goto('/no-such-page'), status: 404 },
  ];
  for (const { response, status } of answers) {
    expect(response?.status()).toBe(status);
    expect(response?.headers()).toMatchObject(HEADERS);
  }
});

test('the browser reports nothing on the pages of the site', async ({ page }) => {
  const reports = watchPolicy(page);
  for (const path of ['/', '/example', '/privacy', '/no-such-page']) {
    await page.goto(path, { waitUntil: 'networkidle' });
  }
  expect(reports).toEqual([]);

  // Without this, the check above would also pass if the browser never reported anything.
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.src = 'https://other.invalid/a.js';
    document.body.append(script);
  });
  await expect.poll(() => reports.join()).toContain('https://other.invalid/a.js');
});

test('no page can show the site in a frame', async ({ page }) => {
  await page.goto('/');
  const refused = page.waitForEvent('console', (message) =>
    message.text().includes("in a frame because it set 'X-Frame-Options' to 'deny'"),
  );
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.src = '/privacy';
    document.body.append(frame);
  });
  await refused;
});

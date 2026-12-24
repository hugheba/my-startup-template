import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

import { CONSENT_VERSION, POLICY_VERSION } from '../lib/privacy-policy';

/* The build under test has a made-up PostHog token and host (the test:e2e
 * script in package.json). The stub below answers for that host, so nothing
 * reaches a real service. */

const POSTHOG = 'https://posthog.invalid';
const CHOICE_KEY = 'analytics-consent';
/** In PostHog's own code and not in ours, so it shows that the script was loaded. */
const LIBRARY_MARK = '$pageleave';
const RECORDER = readFileSync(
  createRequire(import.meta.url).resolve('posthog-js/dist/lazy-recorder.js'),
);

/** PostHog sends JSON, compressed or not, with compressed recordings inside it. */
function unpack(body: Buffer): string {
  if (body[0] === 0x1f && body[1] === 0x8b) return unpack(gunzipSync(body));
  const text = body.toString();
  if (text.startsWith('data=')) return atob(decodeURIComponent(text.slice('data='.length)));
  return JSON.stringify(JSON.parse(text), (_key, value) =>
    typeof value === 'string' && value.startsWith('\u001f\u008b')
      ? gunzipSync(Buffer.from(value, 'latin1')).toString()
      : value,
  );
}

/** Answers for PostHog, and collects everything the browser loads or sends for it. */
async function watchPostHog(page: Page) {
  const seen = { requests: [] as string[], bodies: [] as string[], libraryLoaded: false };
  // PostHog drops the events of a browser that says it is automated.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { value: false });
    Object.defineProperty(navigator, 'userAgentData', { value: undefined });
  });
  page.on('response', async (response) => {
    if (response.request().resourceType() !== 'script') return;
    if (new URL(response.url()).origin === POSTHOG) return;
    const code = await response.text().catch(() => '');
    if (code.includes(LIBRARY_MARK)) seen.libraryLoaded = true;
  });
  await page.route(`${POSTHOG}/**`, (route) => {
    const request = route.request();
    seen.requests.push(request.url());
    const body = request.postDataBuffer();
    if (body) seen.bodies.push(unpack(body));

    const headers = { 'access-control-allow-origin': '*' };
    const { pathname } = new URL(request.url());
    if (pathname.endsWith('recorder.js')) {
      return route.fulfill({ body: RECORDER, contentType: 'text/javascript', headers });
    }
    // The project settings, with session replay and click capture on.
    const settings = { sessionRecording: { endpoint: '/s/' }, autocapture_opt_out: false };
    return route.fulfill({ json: settings, headers });
  });
  return seen;
}

/** Everything the site has stored in this browser. */
async function stored(page: Page) {
  const storage = await page.evaluate(() => [
    ...Object.entries(localStorage),
    ...Object.entries(sessionStorage),
  ]);
  return { storage, cookies: await page.context().cookies() };
}

/** Page views in the same document and in a new one, and a click: PostHog would record these. */
async function lookAround(page: Page) {
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page).toHaveURL('/privacy');
  await page.goto('/');
  await page.getByRole('button', { name: 'Primary' }).click();
  // Longer than PostHog waits before it writes to storage or sends a recording.
  await page.waitForTimeout(3000);
}

const banner = (page: Page) => page.getByRole('region', { name: 'Analytics choice' });
const footer = (page: Page) => page.getByRole('contentinfo');

test('without a choice, nothing is loaded, sent or stored', async ({ page }) => {
  const seen = await watchPostHog(page);
  await page.goto('/');
  await lookAround(page);

  await expect(banner(page)).toBeVisible();
  expect(seen).toEqual({ requests: [], bodies: [], libraryLoaded: false });
  expect(await stored(page)).toEqual({ storage: [], cookies: [] });
});

test('Reject and Accept look the same, and neither is selected', async ({ page }) => {
  await watchPostHog(page);
  await page.goto('/');
  const [reject, accept] = await Promise.all(
    ['Reject', 'Accept'].map((name) =>
      banner(page)
        .getByRole('button', { name })
        .evaluate((button) => ({
          className: button.className,
          height: button.getBoundingClientRect().height,
          focused: button === document.activeElement,
        })),
    ),
  );
  expect(reject).toEqual(accept);
  expect(reject?.focused).toBe(false);
});

test('after Reject, nothing is loaded or sent, and only the choice is stored', async ({ page }) => {
  const seen = await watchPostHog(page);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Reject' }).click();
  await lookAround(page);

  await expect(banner(page)).toBeHidden();
  await expect(footer(page)).toContainText('Analytics is off.');
  expect(seen).toEqual({ requests: [], bodies: [], libraryLoaded: false });
  const { storage, cookies } = await stored(page);
  expect(cookies).toEqual([]);
  expect(storage.map(([key]) => key)).toEqual([CHOICE_KEY]);
  // The proof of the choice: what, when, and under which policy.
  const record = JSON.parse(storage[0]?.[1] ?? '');
  expect(record).toEqual({
    choice: 'off',
    date: expect.any(String),
    policyVersion: POLICY_VERSION,
  });
  expect(Math.abs(Date.now() - Date.parse(record.date))).toBeLessThan(60_000);
});

test('after Accept, PostHog runs; off again stops it and deletes its data', async ({ page }) => {
  const seen = await watchPostHog(page);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await lookAround(page);

  // Without these, the tests above would also pass if the stub never matched.
  expect(seen.libraryLoaded).toBe(true);
  expect(seen.bodies.join()).toContain('$pageview');
  expect(seen.bodies.join()).toContain('$snapshot');
  const during = await stored(page);
  expect(during.cookies).not.toEqual([]);
  expect(during.storage.length).toBeGreaterThan(1);

  await footer(page).getByRole('button', { name: 'Turn off analytics' }).click();
  await expect(footer(page)).toContainText('Analytics is off.');
  // What PostHog recorded before the press may still be on its way.
  await page.waitForTimeout(500);
  seen.requests.length = 0;
  await lookAround(page);

  expect(seen.requests).toEqual([]);
  const after = await stored(page);
  expect(after.cookies).toEqual([]);
  expect(after.storage.map(([key]) => key)).toEqual([CHOICE_KEY]);

  // On again goes through the banner.
  await footer(page).getByRole('button', { name: 'Change analytics choice' }).click();
  await expect(banner(page)).toBeFocused();
  expect(seen.requests).toEqual([]);
});

test('the not-found page and the error page have the policy link and the control', async ({
  page,
}) => {
  await watchPostHog(page);
  const expectControls = async () => {
    await expect(footer(page).getByRole('link', { name: 'Privacy policy' })).toBeVisible();
    await footer(page).getByRole('button', { name: 'Turn off analytics' }).click();
    await expect(footer(page)).toContainText('Analytics is off.');
    expect((await stored(page)).cookies).toEqual([]);
  };
  const accept = async () => {
    await banner(page).getByRole('button', { name: 'Accept' }).click();
    await expect.poll(async () => (await stored(page)).cookies).not.toEqual([]);
  };

  expect((await page.goto('/no-such-page'))?.status()).toBe(404);
  await accept();
  await expectControls();

  // The template has no page that fails, so put a server error in the place of a heading.
  await page.route('**/privacy?_rsc=*', async (route) => {
    // This request comes from Node, which does not know the mapped host name.
    const url = new URL(route.request().url());
    url.hostname = 'localhost';
    const response = await route.fetch({ url: url.href });
    const body = (await response.text()).replace(
      '"children":"Privacy policy"',
      '"children":"$Lfff"',
    );
    await route.fulfill({ response, body: `${body}fff:E{"digest":"e2e"}\n` });
  });
  await page.goto('/');
  await footer(page).getByRole('button', { name: 'Change analytics choice' }).click();
  await accept();
  await footer(page).getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await expectControls();
});

test('turning analytics off in one tab stops the other tab', async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()];
  const seen = await watchPostHog(first);
  await watchPostHog(second);
  await first.goto('/');
  await banner(first).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => seen.bodies.join()).toContain('$pageview');

  await second.goto('/');
  await footer(second).getByRole('button', { name: 'Turn off analytics' }).click();
  await expect(footer(first)).toContainText('Analytics is off.');
  await first.waitForTimeout(500);
  seen.requests.length = 0;
  await first.getByRole('button', { name: 'Primary' }).click();
  await first.waitForTimeout(3000);
  expect(seen.requests).toEqual([]);
  expect((await stored(first)).cookies).toEqual([]);
});

test('Global Privacy Control keeps analytics off, also after an earlier Accept', async ({
  page,
}) => {
  const seen = await watchPostHog(page);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(async () => (await stored(page)).cookies).not.toEqual([]);

  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true });
  });
  await page.goto('/');
  // PostHog is not loaded now, so our own code must delete what the earlier visit left.
  Object.assign(seen, { requests: [], bodies: [], libraryLoaded: false });
  await lookAround(page);

  await expect(banner(page)).toBeHidden();
  await expect(footer(page)).toContainText('your browser sends Global Privacy Control');
  expect(seen).toEqual({ requests: [], bodies: [], libraryLoaded: false });
  const { storage, cookies } = await stored(page);
  expect(cookies).toEqual([]);
  expect(storage.map(([key]) => key)).toEqual([CHOICE_KEY]);
});

test('a choice made before the last new tracker or purpose is asked again', async ({ page }) => {
  const seen = await watchPostHog(page);
  await page.goto('/');
  const choose = (policyVersion: string) =>
    page.evaluate(([key, record]) => localStorage.setItem(key, record), [
      CHOICE_KEY,
      JSON.stringify({ choice: 'on', policyVersion }),
    ] as const);

  await choose('2000-01-01');
  await page.reload();
  await expect(banner(page)).toBeVisible();
  expect(seen.requests).toEqual([]);

  await choose(CONSENT_VERSION);
  await page.reload();
  await expect(footer(page)).toContainText('Analytics is on.');
  await expect(banner(page)).toBeHidden();
});

test('no personal data leaves in addresses, titles, link texts or replay', async ({ page }) => {
  const seen = await watchPostHog(page);
  await page.goto('/?email=secret-query@example.com#secret-hash');
  // The template has no form, so the test adds one.
  await page.evaluate(() => {
    document.title = 'secret-title';
    document.getElementById('content')?.insertAdjacentHTML(
      'beforeend',
      `<form>
        <input aria-label="Name"><textarea aria-label="Message"></textarea>
        <select aria-label="Plan"><option>-</option><option>secret-option</option></select>
        <div contenteditable role="textbox" aria-label="Note"></div>
        <button type="button" data-user="secret-attribute">Hello secret-user</button>
      </form>`,
    );
  });
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => seen.requests.join()).toContain('recorder.js');
  await page.getByLabel('Name').fill('secret-name');
  await page.getByLabel('Message').fill('secret-message');
  await page.getByLabel('Plan').selectOption('secret-option');
  await page.getByLabel('Note').fill('secret-note');
  await page.getByRole('button', { name: 'Hello secret-user' }).click();
  await page.evaluate(() => document.getElementById('content')?.append('after-typing'));

  const bodies = (replay: boolean) =>
    seen.bodies.filter((body) => body.includes('"$snapshot"') === replay).join();
  // Replay shows the page as the visitor sees it, but not the form entries and the full address.
  await expect.poll(() => bodies(true).includes('after-typing')).toBe(true);
  expect(bodies(true)).toContain('Hello secret-user');
  expect(bodies(true)).not.toMatch(/secret-(name|message|option|note|query|hash)/);
  expect(bodies(false)).toContain('$autocapture');
  expect(bodies(false)).not.toContain('secret');
});

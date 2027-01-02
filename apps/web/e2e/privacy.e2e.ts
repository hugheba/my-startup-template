import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { expect, test, type Page, type Route } from '@playwright/test';

import { CONSENT_VERSION, POLICY_VERSION } from '../lib/privacy-policy';

import { watchPolicy } from './csp';

/* The build under test has a made-up PostHog token and host (the test:e2e
 * script in package.json). The stub below answers for that host, so nothing
 * reaches a real service. */

const POSTHOG = 'https://posthog.invalid';
const CHOICE_KEY = 'analytics-consent';
/** In PostHog's own code and not in ours, so it shows that the script was loaded. */
const LIBRARY_MARK = '$pageleave';
/** The scripts that PostHog loads later: the recorder, surveys, logs and so on. */
const SCRIPTS = dirname(createRequire(import.meta.url).resolve('posthog-js/dist/main.js'));
/** The project settings, with session replay and click capture on. */
const SETTINGS = { sessionRecording: { endpoint: '/s/' }, autocapture_opt_out: false };
/** The same, with everything on that somebody can turn on there. */
const EVERYTHING_ON = {
  ...SETTINGS,
  siteApps: [{ id: 1, url: '/site_app/1/e2e/' }],
  sessionRecording: {
    endpoint: '/s/',
    consoleLogRecordingEnabled: true,
    recordCanvas: true,
    canvasFps: 4,
    canvasQuality: '0.4',
    networkPayloadCapture: { recordBody: true, recordHeaders: true, capturePerformance: true },
    masking: { maskAllInputs: false },
  },
  capturePerformance: { network_timing: true, web_vitals: true },
  heatmaps: true,
  captureDeadClicks: true,
  autocaptureExceptions: true,
  hasFeatureFlags: true,
  logs: { captureConsoleLogs: true },
  surveys: true,
  productTours: true,
  conversations: { enabled: true, widgetEnabled: true, token: 'e2e' },
};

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
async function watchPostHog(page: Page, settings: object = SETTINGS) {
  const seen = { requests: [] as string[], bodies: [] as string[], libraryLoaded: false };
  // The clock runs as usual, and a test can also move it: PostHog has timers of many minutes.
  await page.clock.install();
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
    const script = join(SCRIPTS, basename(pathname));
    if (pathname.startsWith('/static/') && existsSync(script)) {
      return route.fulfill({ path: script, contentType: 'text/javascript', headers });
    }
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

/** 40 seconds. In steps, because a request needs real time, and PostHog aborts it after 60 seconds. */
async function passTime(page: Page) {
  for (let step = 0; step < 4; step++) {
    await page.clock.runFor(10_000);
    await page.waitForTimeout(250);
  }
}

/** The replay is sent after the first click that follows its script. */
async function waitForReplay(page: Page, bodies: string[]) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Primary' }).click();
    expect(bodies.join()).toContain('$snapshot');
  }).toPass();
}

const banner = (page: Page) => page.getByRole('region', { name: 'Analytics choice' });
const footer = (page: Page) => page.getByRole('contentinfo');

test('without a choice, nothing is loaded, sent or stored', async ({ page }) => {
  const seen = await watchPostHog(page);
  const reports = watchPolicy(page);
  await page.goto('/');
  await lookAround(page);
  expect(reports).toEqual([]);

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
  const reports = watchPolicy(page);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Reject' }).click();
  await lookAround(page);
  expect(reports).toEqual([]);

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
  const reports = watchPolicy(page);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await lookAround(page);
  expect(reports).toEqual([]);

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
  const reports = watchPolicy(page);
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
  expect(reports).toEqual([]);
});

for (const where of ['this tab', 'another tab']) {
  test(`after off in ${where}, an open tab sends nothing more, not even a retry`, async ({
    context,
  }) => {
    const page = await context.newPage();
    const seen = await watchPostHog(page);
    await page.goto('/');
    await banner(page).getByRole('button', { name: 'Accept' }).click();
    await waitForReplay(page, seen.bodies);

    // PostHog keeps an event that fails, and tries again later.
    await page.route(`${POSTHOG}/e/**`, (route) => {
      seen.requests.push('failed');
      return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } });
    });
    await page.getByRole('button', { name: 'Primary' }).click();
    await expect.poll(() => seen.requests).toContain('failed');

    let other = page;
    if (where === 'another tab') {
      other = await context.newPage();
      await watchPostHog(other);
      await other.goto('/');
    }
    await footer(other).getByRole('button', { name: 'Turn off analytics' }).click();
    await expect(footer(page)).toContainText('Analytics is off.');
    // What was already on its way.
    await page.waitForTimeout(500);
    seen.requests.length = 0;

    await page.getByRole('button', { name: 'Primary' }).click();
    // Longer than the first waits before a retry, and then than the timer for feature flags.
    await passTime(page);
    await page.clock.runFor('31:00');
    // Reject after Accept.
    await footer(page).getByRole('button', { name: 'Change analytics choice' }).click();
    await banner(page).getByRole('button', { name: 'Reject' }).click();
    await page.waitForTimeout(500);
    // PostHog also sends when the page closes.
    await page.reload();
    await lookAround(page);

    expect(seen.requests).toEqual([]);
    const { storage, cookies } = await stored(page);
    expect(cookies).toEqual([]);
    expect(storage.map(([key]) => key)).toEqual([CHOICE_KEY]);
  });
}

test('on again after off starts with a new identifier', async ({ page }) => {
  const seen = await watchPostHog(page);
  const identifier = () => /"distinct_id":"([^"]+)"/.exec(seen.bodies.join())?.[1];
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(identifier).toBeTruthy();
  const deleted = identifier() ?? '';

  await footer(page).getByRole('button', { name: 'Turn off analytics' }).click();
  await page.waitForTimeout(500);
  seen.bodies.length = 0;
  await footer(page).getByRole('button', { name: 'Change analytics choice' }).click();
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await waitForReplay(page, seen.bodies);
  expect(seen.bodies.join()).toContain('$autocapture');
  expect(seen.bodies.join()).not.toContain(deleted);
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

test('the settings of the PostHog project cannot turn on more than the code allows', async ({
  page,
}) => {
  const seen = await watchPostHog(page, EVERYTHING_ON);
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await waitForReplay(page, seen.bodies);
  await page.evaluate(async () => {
    console.warn('secret-console');
    void Promise.reject(new Error('secret-error'));
    const canvas = document.createElement('canvas');
    document.getElementById('content')?.append(canvas);
    canvas.getContext('2d')?.fillRect(0, 0, 9, 9);
    await fetch('/privacy', {
      method: 'POST',
      body: 'secret-body',
      headers: { 'x-test': 'secret-header' },
    });
  });
  await page.locator('#content').click({ position: { x: 3, y: 3 } });
  // Longer than any of these features waits before it sends.
  await passTime(page);

  const paths = seen.requests.map((url) => new URL(url).pathname.replace(/^\/static\/.*\//, ''));
  const allowed = ['/array/phc_e2e/config', '/e/', '/s/', 'lazy-recorder.js'];
  expect(paths.filter((path) => !allowed.includes(path))).toEqual([]);
  const sent = seen.bodies.join();
  const events = [...sent.matchAll(/"event":"([^"]+)"/g)].map(([, name]) => name ?? '');
  // $rageclick: several fast clicks on one place.
  const allowedEvents = ['$pageview', '$autocapture', '$rageclick', '$snapshot'];
  expect(events.filter((name) => !allowedEvents.includes(name))).toEqual([]);
  expect(sent).not.toMatch(/secret|rrweb\/|data:image/);
});

test('no personal data leaves in addresses, titles, link texts or replay', async ({ page }) => {
  const seen = await watchPostHog(page, EVERYTHING_ON);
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

test('no address in a recording has a query or a fragment', async ({ page }) => {
  const seen = await watchPostHog(page, EVERYTHING_ON);
  const replay = () => seen.bodies.filter((body) => body.includes('"$snapshot"')).join();
  const events = () => seen.bodies.filter((body) => !body.includes('"$snapshot"')).join();
  const address = (path: string, name: string) =>
    `${path}?email=marker-${name}-query@example.com#marker-${name}-hash`;
  // In the page before the first snapshot, and added while it records.
  const addAddresses = (when: string) =>
    page.evaluate(
      ([html]) => document.getElementById('content')?.insertAdjacentHTML('beforeend', html),
      [
        `<p>shown-${when}</p>
        <a href="${address('/privacy', `${when}-link`)}">Link ${when}</a>
        <a href="?email=marker-${when}-bare-query">x</a><a href="#marker-${when}-bare-hash">x</a>
        <form action="${address('/privacy', `${when}-action`)}">
          <button type="button" formaction="${address('search', `${when}-formaction`)}">x</button>
        </form>
        <img alt="" src="${address('/a.png', `${when}-src`)}"
          srcset="${address('/b.png', `${when}-srcset`)} 1x">
        <iframe title="x" src="${address('https://frame.invalid/', `${when}-frame`)}"></iframe>
        <p style="background: url('${address('https://image.invalid/a.png', `${when}-style`)}')"
          data-share="${address('https://share.invalid/', `${when}-data`)}"></p>
        <p data-share="${address('/relative-share', `${when}-relative`)}"></p>
        <p data-share="${address('//protocol.invalid/', `${when}-protocol`)}"></p>
        <p data-share="${address('HTTPS://upper.invalid/', `${when}-upper`)}"></p>
        <p data-share="${address('mailto:team@example.com', `${when}-mail`)}"></p>
        <a href="${address('mailto:team@example.com', `${when}-mail-link`)}">x</a>
        <p style="background: url('${address('//style.invalid/a.png', `${when}-protocol-style`)}')"
          title="Is this right? #1 ${when}"></p>
        <svg><use href="#icon-${when}"></use></svg>`,
      ] as const,
    );

  await page.goto(address('/', 'first'));
  await addAddresses('before');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await waitForReplay(page, seen.bodies);
  await addAddresses('during');
  await page.evaluate(() =>
    document.querySelector('a')?.setAttribute('href', '/privacy?email=marker-changed'),
  );

  // Navigation inside the app, as a Next.js link does it.
  await page.evaluate(
    (url) =>
      (window as unknown as { next: { router: { push(url: string): void } } }).next.router.push(
        url,
      ),
    address('/privacy', 'inside'),
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await addAddresses('second');
  await page.getByRole('link', { name: 'Link second' }).click();
  await page.waitForURL(/marker-second-link-query/);
  await page.waitForLoadState();
  await expect
    .poll(() => seen.requests.filter((url) => url.includes('recorder.js')).length)
    .toBe(2);
  await addAddresses('last');
  // PostHog sends a recording a few seconds after the last change.
  await expect(async () => {
    await page.locator('#content').click({ position: { x: 3, y: 3 } });
    expect(replay()).toContain('shown-last');
  }).toPass();

  // The recording has the elements, the page views and the paths, so the check below means something.
  for (const part of [
    'shown-before',
    'shown-during',
    'shown-second',
    '/privacy',
    '/a.png',
    '/b.png',
    'frame.invalid',
    'image.invalid',
    'share.invalid',
    '/relative-share',
    '//protocol.invalid/',
    'HTTPS://upper.invalid/',
    'mailto:team@example.com',
    '//style.invalid/a.png',
    'Is this right? #1 before',
    '#icon-before',
    '$pageview',
  ]) {
    expect(replay()).toContain(part);
  }
  expect(events()).toContain('$pageview');
  const markers = (text: string) => [...new Set(text.match(/marker-[a-z-]+/g))].sort();
  expect(markers(events())).toEqual([]);
  expect(markers(replay())).toEqual([]);
  expect(seen.requests.join()).not.toContain('marker-');
});

for (const failure of ['a server error', 'no answer']) {
  test(`after ${failure}, off and a quick new Accept, the old event stays away`, async ({
    page,
  }) => {
    const seen = await watchPostHog(page);
    const identifiers = (body: string) =>
      [...body.matchAll(/"uuid":"([^"]+)"/g)].map(([, uuid]) => uuid ?? '');
    await page.goto('/');
    await banner(page).getByRole('button', { name: 'Accept' }).click();
    await waitForReplay(page, seen.bodies);

    const failed: string[] = [];
    const fail = (route: Route) => {
      failed.push(...identifiers(unpack(route.request().postDataBuffer() ?? Buffer.from('{}'))));
      return failure === 'no answer'
        ? route.abort()
        : route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' } });
    };
    await page.route(/posthog\.invalid\/[es]\//, fail);
    await page.getByRole('button', { name: 'Primary' }).click();
    await expect.poll(() => failed.length).toBeGreaterThan(0);
    await footer(page).getByRole('button', { name: 'Turn off analytics' }).click();
    await footer(page).getByRole('button', { name: 'Change analytics choice' }).click();
    // What was already on its way.
    await page.waitForTimeout(500);
    await page.unroute(/posthog\.invalid\/[es]\//, fail);
    seen.bodies.length = 0;
    await banner(page).getByRole('button', { name: 'Accept' }).click();

    // Longer than the first waits before a retry.
    await passTime(page);
    await page.getByRole('button', { name: 'Primary' }).click();
    // A new event arrives, so an old one could have arrived too.
    await expect.poll(() => seen.bodies.join()).toContain('$autocapture');
    const arrived = seen.bodies.flatMap(identifiers);
    expect(arrived.filter((uuid) => failed.includes(uuid))).toEqual([]);
  });
}

test('the PostHog project can choose the recorder, but no other script', async ({ page }) => {
  const settings = (script: string) => ({
    ...SETTINGS,
    sessionRecording: { ...SETTINGS.sessionRecording, scriptConfig: { script } },
  });
  const seen = await watchPostHog(page, settings('posthog-recorder'));
  await page.goto('/');
  await banner(page).getByRole('button', { name: 'Accept' }).click();
  await waitForReplay(page, seen.bodies);
  expect(seen.requests.join()).toContain('/posthog-recorder.js');

  const other = await page.context().newPage();
  const seenThere = await watchPostHog(other, settings('surveys'));
  // PostHog keeps the last settings, so the first visit can still use the old ones.
  for (let visit = 0; visit < 2; visit++) {
    await other.goto('/');
    await expect.poll(() => seenThere.bodies.join()).toContain('$pageview');
    await other.waitForTimeout(1000);
  }
  expect(seenThere.requests.filter((url) => url.includes('/surveys.js'))).toEqual([]);
});

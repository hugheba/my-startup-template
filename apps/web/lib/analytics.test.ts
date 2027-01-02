import type { CaptureResult, PostHogConfig } from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONSENT_VERSION, POLICY_VERSION } from './privacy-policy';

const KEY = 'analytics-consent';

/** Stands in for the PostHog package. The browser test uses the real one. */
const posthog = {
  __loaded: false,
  init: vi.fn((_token: string, _config: Partial<PostHogConfig>) => {
    posthog.__loaded = true;
  }),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  reset: vi.fn(),
};
/** Runs when lib/analytics.ts imports PostHog. */
const onLoad = vi.fn();

/** A new page load: the module reads its settings and keeps its state per load. */
async function loadPage({ token = 'phc_test', host = 'https://posthog.invalid' } = {}) {
  vi.resetModules();
  // Here and not with vi.mock, which would run its function for the first page load only.
  vi.doMock('posthog-js', () => {
    onLoad();
    return { default: posthog };
  });
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', token);
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', host);
  return import('./analytics');
}

const store = (record: unknown) => localStorage.setItem(KEY, JSON.stringify(record));

beforeEach(() => {
  vi.clearAllMocks();
  onLoad.mockReset();
  posthog.__loaded = false;
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'globalPrivacyControl');
});

describe('analyticsState', () => {
  it.each([
    { token: '', host: 'https://posthog.invalid' },
    { token: 'phc_test', host: '' },
  ])('is unavailable while a setting is missing: %o', async (settings) => {
    const analytics = await loadPage(settings);
    store({ choice: 'on', policyVersion: POLICY_VERSION });

    expect(analytics.analyticsConfigured).toBe(false);
    expect(analytics.analyticsState()).toBe('unavailable');
    await analytics.syncAnalytics();
    expect(onLoad).not.toHaveBeenCalled();
  });

  // Each of these must ask again. To read one as "on" is tracking without consent.
  it.each([
    ['no choice', null],
    ['a choice from before the last new tracker', '{"choice":"on","policyVersion":"2000-01-01"}'],
    ['a choice without a policy version', '{"choice":"on"}'],
    ['an unknown choice', `{"choice":"yes","policyVersion":"${POLICY_VERSION}"}`],
    ['text that is not JSON', 'on'],
    ['an empty JSON value', 'null'],
  ])('is undecided for %s', async (_name, value) => {
    const { analyticsState } = await loadPage();
    if (value !== null) localStorage.setItem(KEY, value);
    expect(analyticsState()).toBe('undecided');
  });

  it('accepts a choice made under the policy that last added a tracker', async () => {
    const { analyticsState } = await loadPage();
    store({ choice: 'on', policyVersion: CONSENT_VERSION });
    expect(analyticsState()).toBe('on');
  });

  it('lets Global Privacy Control overrule an earlier Accept', async () => {
    const { analyticsState } = await loadPage();
    store({ choice: 'on', policyVersion: POLICY_VERSION });
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
    expect(analyticsState()).toBe('gpc');
  });
});

describe('chooseAnalytics', () => {
  it('stores what was chosen, when, and under which policy', async () => {
    const { chooseAnalytics } = await loadPage();
    const before = Date.now();
    chooseAnalytics('off');

    const record = JSON.parse(localStorage.getItem(KEY) ?? '');
    expect(record).toEqual({
      choice: 'off',
      date: expect.any(String),
      policyVersion: POLICY_VERSION,
    });
    expect(Date.parse(record.date)).toBeGreaterThanOrEqual(before);
  });

  it('deletes the choice when the visitor is asked again', async () => {
    const { analyticsState, chooseAnalytics } = await loadPage();
    chooseAnalytics('on');
    chooseAnalytics(undefined);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(analyticsState()).toBe('undecided');
  });

  // Without this, a visitor who blocks storage could press Reject and see the banner stay.
  it('keeps the choice for this page when the browser blocks storage', async () => {
    const { analyticsState, chooseAnalytics } = await loadPage();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    chooseAnalytics('off');
    expect(analyticsState()).toBe('off');
  });
});

describe('onAnalyticsChange', () => {
  it('reports a change in this tab and in another tab, until it is stopped', async () => {
    const { chooseAnalytics, onAnalyticsChange } = await loadPage();
    const callback = vi.fn();
    const stop = onAnalyticsChange(callback);

    chooseAnalytics('off');
    expect(callback).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    expect(callback).toHaveBeenCalledTimes(2);
    // All storage was cleared.
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(callback).toHaveBeenCalledTimes(3);
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    expect(callback).toHaveBeenCalledTimes(3);

    stop();
    chooseAnalytics('on');
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    expect(callback).toHaveBeenCalledTimes(3);
  });
});

describe('syncAnalytics', () => {
  it('does not load PostHog before the visitor accepts', async () => {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    await syncAnalytics();
    chooseAnalytics('off');
    await syncAnalytics();
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('starts PostHog once after Accept, opted out until our own opt-in', async () => {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    chooseAnalytics('on');
    await syncAnalytics();
    await syncAnalytics();

    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({
        api_host: 'https://posthog.invalid',
        opt_out_capturing_by_default: true,
      }),
    );
    expect(posthog.opt_in_capturing).toHaveBeenCalled();
    expect(posthog.reset).not.toHaveBeenCalled();
  });

  it('does not start PostHog when the visitor rejects while it loads', async () => {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    chooseAnalytics('on');
    onLoad.mockImplementation(() => chooseAnalytics('off'));
    await syncAnalytics();
    expect(onLoad).toHaveBeenCalled();
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it('stops PostHog and deletes only its data when analytics is turned off', async () => {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    chooseAnalytics('on');
    await syncAnalytics();
    localStorage.setItem('ph_phc_test_posthog', 'x');
    localStorage.setItem('__ph_opt_in_out_phc_test', 'x');
    sessionStorage.setItem('ph_phc_test_window_id', 'x');
    localStorage.setItem('graph_ph_', 'ours');
    document.cookie = 'ph_phc_test_posthog=x; path=/';
    document.cookie = 'theme=dark; path=/';

    chooseAnalytics('off');
    await syncAnalytics();

    // PostHog checks this flag before each request, also before a retry.
    expect(posthog.__loaded).toBe(false);
    expect(posthog.opt_out_capturing).toHaveBeenCalled();
    expect(Object.keys(localStorage).sort()).toEqual([KEY, 'graph_ph_']);
    expect(Object.keys(sessionStorage)).toEqual([]);
    expect(document.cookie).toBe('theme=dark');
  });

  it('takes a new identifier when analytics is turned on again', async () => {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    for (const choice of ['on', 'off', 'on'] as const) {
      chooseAnalytics(choice);
      await syncAnalytics();
    }
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.reset).toHaveBeenCalledExactlyOnceWith(true);
    expect(posthog.__loaded).toBe(true);
  });

  it('does not fail when the browser blocks storage', async () => {
    const { syncAnalytics } = await loadPage();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await expect(syncAnalytics()).resolves.toBeUndefined();
  });
});

describe('what may leave the browser', () => {
  async function settings() {
    const { chooseAnalytics, syncAnalytics } = await loadPage();
    chooseAnalytics('on');
    await syncAnalytics();
    const config = posthog.init.mock.calls[0]?.[1];
    if (!config) throw new Error('PostHog was not started');
    return config;
  }
  const event = (name: string, properties: object) =>
    ({ uuid: '1', event: name, properties }) as CaptureResult;

  it('removes the parameters from every address in an event', async () => {
    const { before_send } = await settings();
    if (typeof before_send !== 'function') throw new Error('before_send is not set');

    const sent = before_send(
      event('$pageview', {
        $current_url: 'https://example.com/search?email=a@example.com#name',
        nested: { $referrer: 'https://example.com/#secret' },
        count: 1,
      }),
    );
    expect(sent?.properties).toEqual({
      $current_url: 'https://example.com/search',
      nested: { $referrer: 'https://example.com/' },
      count: 1,
    });
  });

  it('leaves replay data as it is, and masks the addresses of its requests', async () => {
    const { before_send, session_recording } = await settings();
    if (typeof before_send !== 'function') throw new Error('before_send is not set');

    const snapshot = event('$snapshot', { $snapshot_data: 'https://example.com/?a=1' });
    expect(before_send(snapshot)).toBe(snapshot);
    expect(snapshot.properties).toEqual({ $snapshot_data: 'https://example.com/?a=1' });

    const mask = session_recording?.maskCapturedNetworkRequestFn;
    const request = { name: 'https://example.com/api?token=secret' };
    expect(mask?.(request as Parameters<typeof mask>[0])).toMatchObject({
      name: 'https://example.com/api',
    });
  });

  it('removes the parameters from the addresses in a recorded page, and nothing else', async () => {
    const { session_recording } = await settings();
    const mask = (name: string, value: string, tag = 'a') =>
      session_recording?.maskAttributeFn?.(name, value, document.createElement(tag));

    expect(mask('href', 'https://example.com/a?email=a@example.com#name')).toBe(
      'https://example.com/a',
    );
    expect(mask('href', '?q=secret')).toBe('');
    expect(mask('xlink:href', '#secret')).toBe('');
    expect(mask('formaction', 'search?q=secret', 'button')).toBe('search');
    expect(mask('srcset', 'https://a.test/1.png?a=1 1x, https://a.test/2.png?a=2 2x')).toBe(
      'https://a.test/1.png 1x, https://a.test/2.png 2x',
    );
    // The rest of a style sheet without spaces must stay, or the replay loses its style.
    expect(mask('_cssText', 'a{background:url(https://a.test/a.png?b=1)}b{color:#fff}')).toBe(
      'a{background:url(https://a.test/a.png)}b{color:#fff}',
    );
    expect(mask('class', 'bg-[#fff] what?')).toBe('bg-[#fff] what?');
    expect(mask('href', '#icon', 'use')).toBe('#icon');
  });

  // `marker` is the invented personal data: no form of address may keep it.
  it.each([
    ['data-share', '/privacy?email=marker@example.com#marker', '/privacy'],
    ['data-share', '/privacy#marker', '/privacy'],
    ['data-share', '../privacy?marker', '../privacy'],
    ['data-share', 'privacy?email=marker', 'privacy'],
    ['data-share', '?email=marker', ''],
    ['data-share', '//share.test/a?email=marker#marker', '//share.test/a'],
    ['data-share', 'HTTPS://share.test/a?email=marker#marker', 'HTTPS://share.test/a'],
    ['data-share', 'app://open?email=marker', 'app://open'],
    ['data-share', 'mailto:a@example.com?subject=Hello marker', 'mailto:a@example.com'],
    ['data-share', "https://share.test/it's?name=(x)'marker marker", "https://share.test/it's"],
    ['data-share', '{"url":"/a?q=marker","n":1}', '{"url":"/a","n":1}'],
    [
      'title',
      'See HTTPS://share.test/a?q=marker or /b?q=marker now',
      'See HTTPS://share.test/a or /b now',
    ],
    [
      'srcset',
      'https://a.test/1.png?a=(marker 1x, //a.test/2.png?marker 2x',
      'https://a.test/1.png 1x, //a.test/2.png 2x',
    ],
    ['srcset', '/1.png?a=marker, /2.png#marker 2x', '/1.png, /2.png 2x'],
    [
      'style',
      'background: url("//a.test/a.png?n=o\'marker(marker"); color: red',
      'background: url("//a.test/a.png"); color: red',
    ],
    [
      'style',
      'background: url(HTTPS://a.test/a.png?marker); color: red',
      'background: url(HTTPS://a.test/a.png); color: red',
    ],
    [
      '_cssText',
      "a{background:url('/a.png?n=marker')}b{color:#fff}",
      "a{background:url('/a.png')}b{color:#fff}",
    ],
    ['poster', 'a.png#marker', 'a.png'],
  ])('removes the parameters in %s="%s"', async (name, value, expected) => {
    const { session_recording } = await settings();
    const element = document.createElement('p');
    expect(session_recording?.maskAttributeFn?.(name, value, element)).toBe(expected);
  });

  it.each([
    ['title', 'Is this right? #1'],
    ['title', 'and/or? #1'],
    ['title', 'Note: what? a=b'],
    ['title', 'Use / or //? #1'],
    ['class', 'hover:bg-[#fff] w-1/2 [&>a]:p-1'],
    ['fill', '#fff'],
    ['fill', 'url(#gradient)'],
    ['style', 'color: #fff; grid-area: 1 / 2; fill: url("#gradient")'],
    ['_cssText', 'a{color:#fff}a[href="?"]{color:#000}'],
    ['_cssText', 'a{background:url("data:image/svg+xml,%3Csvg fill=\'%23fff\'/%3E")}b{color:#fff}'],
  ])('keeps %s="%s"', async (name, value) => {
    const { session_recording } = await settings();
    const element = document.createElement('p');
    expect(session_recording?.maskAttributeFn?.(name, value, element)).toBe(value);
  });

  it('never lets PostHog try a failed request again', async () => {
    const { on_request_error } = await settings();
    // No answer at all is 0.
    for (const statusCode of [0, 500]) {
      const response = { statusCode };
      on_request_error?.(response);
      expect(response.statusCode).toBe(400);
    }
  });

  it('loads the recorder of PostHog and no other script', async () => {
    const { prepare_external_dependency_script } = await settings();
    const prepare = (src: string) => {
      const script = Object.assign(document.createElement('script'), { src });
      return prepare_external_dependency_script?.(script) === script;
    };
    expect(prepare('https://posthog.test/static/1.2.3/lazy-recorder.js')).toBe(true);
    expect(prepare('https://posthog.test/static/posthog-recorder.js?v=1.2.3')).toBe(true);
    expect(prepare('https://posthog.test/static/1.2.3/logs.js')).toBe(false);
    expect(prepare('https://posthog.test/static/toolbar.js?v=/lazy-recorder.js')).toBe(false);
  });

  it('drops every console log', async () => {
    const { logs } = await settings();
    if (typeof logs?.beforeSend !== 'function') throw new Error('logs.beforeSend is not set');
    expect(logs.beforeSend({ body: 'secret' } as Parameters<typeof logs.beforeSend>[0])).toBeNull();
  });
});

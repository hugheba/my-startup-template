import type { CaptureResult, PostHog } from 'posthog-js';

import { CONSENT_VERSION, POLICY_VERSION } from '@/lib/privacy-policy';

/* Analytics consent: the only module that may load PostHog.
 *
 * PostHog is imported and started only after the visitor accepts. Its own
 * consent settings are not enough: init() already makes network requests. */

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
/** The privacy page describes analytics only if this is true. */
export const analyticsConfigured = Boolean(token && host);

/** Named on the privacy page; change both together. */
const STORAGE_KEY = 'analytics-consent';
const CHANGE_EVENT = 'analytics-consent-change';

type Choice = 'on' | 'off';
/** `gpc`: the browser sends Global Privacy Control, which overrules any choice.
 *  `unavailable`: PostHog is not configured, so there is nothing to ask. */
export type AnalyticsState = Choice | 'undecided' | 'gpc' | 'unavailable';

let posthog: PostHog | undefined;
/** Used only when the browser blocks localStorage; lasts for this page load. */
let unsavedChoice: Choice | undefined;

function readChoice(): Choice | 'undecided' {
  if (unsavedChoice) return unsavedChoice;
  try {
    const { choice, policyVersion } = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if ((choice === 'on' || choice === 'off') && policyVersion >= CONSENT_VERSION) return choice;
  } catch {
    // Storage is blocked, or the value is not ours.
  }
  return 'undecided';
}

export function analyticsState(): AnalyticsState {
  if (!token || !host) return 'unavailable';
  if ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl) return 'gpc';
  return readChoice();
}

/** Calls back when the choice changes, in this tab or another one. */
export function onAnalyticsChange(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    // A null key means all storage was cleared.
    if (event.key === STORAGE_KEY || event.key === null) callback();
  };
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

/** Stores the choice with its date and the policy it was made under. `undefined` asks again. */
export function chooseAnalytics(choice: Choice | undefined): void {
  try {
    if (choice) {
      const record = { choice, date: new Date().toISOString(), policyVersion: POLICY_VERSION };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
    unsavedChoice = undefined;
  } catch {
    unsavedChoice = choice;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Makes PostHog match the current choice. Safe to call at any time. */
export async function syncAnalytics(): Promise<void> {
  if (!token || !host) return;

  if (analyticsState() !== 'on') {
    if (posthog) {
      // The opt-out stops new events only: PostHog still sends what waits for a retry.
      // It checks this flag before every request, so from here on nothing leaves.
      posthog.__loaded = false;
      posthog.opt_out_capturing();
    }
    removePostHogStorage();
    return;
  }

  const loaded = (await import('posthog-js')).default;
  // The visitor may have changed the choice while the script was loading.
  if (analyticsState() !== 'on') return;
  if (!posthog) {
    posthog = loaded;
    posthog.init(token, {
      api_host: host,
      defaults: '2026-08-30',
      // Without these, deleting PostHog's stored opt-out would read as "no
      // answer yet", which PostHog treats as permission.
      opt_out_capturing_by_default: true,
      opt_out_persistence_by_default: true,
      // Batched events are still sent after an opt-out.
      request_batching: false,
      // PostHog tries a failed request again later, also after an opt-out and a new opt-in,
      // but never after a 4xx answer. The cost: a network failure loses the event.
      // shortcut: an answer from 201 to 399 is still tried again, because PostHog does not
      // report it here; look at this again if a proxy in front of PostHog gives such answers.
      on_request_error: (response) => {
        response.statusCode = 400;
      },
      // A cookie for this host only, so that removePostHogStorage can delete it.
      cross_subdomain_cookie: false,

      // No personal data. These win over the settings of the PostHog project.
      before_send: withoutUrlParameters,
      // The feature flag request does not go through before_send, and it holds the full address.
      advanced_disable_feature_flags: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      mask_personal_data_properties: true,
      // Page titles can hold a name; the keyword is what a visitor typed in a search engine.
      property_denylist: ['title', 'ph_keyword', '$session_entry_ph_keyword'],
      person_profiles: 'never',
      // Error and console messages can repeat what a visitor typed.
      capture_exceptions: false,
      enable_recording_console_log: false,
      // The settings of the PostHog project can load other scripts; only the recorder may.
      prepare_external_dependency_script: (script) =>
        /\/(lazy|posthog)-recorder\.js$/.test(new URL(script.src).pathname) ? script : null,
      // These ask the visitor for text.
      disable_surveys: true,
      disable_conversations: true,
      // Without an answer here, the settings of the PostHog project can turn these on.
      capture_performance: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      // For console logs the project setting wins over `false`, so drop every entry.
      logs: { beforeSend: () => null },
      session_recording: {
        maskAllInputs: true,
        // maskAllInputs leaves out file names, checked boxes and editable elements.
        blockSelector: 'input, textarea, select, [contenteditable]',
        recordHeaders: false,
        recordBody: false,
        captureCanvas: { recordCanvas: false },
        maskCapturedNetworkRequestFn: (request) => ({
          ...request,
          name: request.name?.replace(/[?#].*$/, ''),
        }),
        // The function above sees the address of the page and of requests, not those in the page.
        maskAttributeFn: withoutAddressParameters,
      },
    });
  } else if (!posthog.__loaded) {
    posthog.__loaded = true;
    // PostHog still has the deleted identifier in memory. A reset right after the
    // opt-out could send a request, so it waits until here.
    posthog.reset(true);
  }
  posthog.opt_in_capturing({ captureEventName: false });
}

/** Removes the query and the fragment from every address in an event: they can
 *  hold an email address or a search text. Replay data has its own masking. */
function withoutUrlParameters(event: CaptureResult | null): CaptureResult | null {
  if (!event || event.event === '$snapshot') return event;
  const json = JSON.stringify(event.properties);
  event.properties = JSON.parse(json.replace(/(https?:\/\/[^\s"\\?#]*)[?#][^\s"\\]*/g, '$1'));
  return event;
}

/** The same for replay, which calls this for every attribute of every element. Even `#top` in a
 *  link holds the full page address there: the recorder makes addresses absolute first. Other
 *  attributes, such as `data-share`, arrive as they are written. */
function withoutAddressParameters(name: string, value: string, element?: Element): string {
  // `use` names an icon in the page by its fragment.
  if (ADDRESS_ATTRIBUTE.test(name) && element?.localName !== 'use') {
    return value.replace(/[?#].*$/s, '');
  }
  // A space ends each address here, and a quote or a bracket does not.
  if (name.endsWith('srcset')) return value.replace(/[?#]\S*?(?=,?(?:\s|$))/g, '');
  return (
    WHOLE_ADDRESS.exec(value)?.[0] ??
    value.replace(QUOTED_ADDRESS, '$1$2').replace(ADDRESS_IN_TEXT, '$1')
  );
}

const ADDRESS_ATTRIBUTE = /(href|src|action)$|^(poster|cite|background|ping|data)$/;
/** The value is one address: `https://…`, `//…`, `/…`, `../…`, `mailto:…` or `page?name=…`.
 *  Matches the part to keep. Text such as "Is this right? #1" has a space first. */
const WHOLE_ADDRESS =
  /^\s*(?:(?:[a-z][a-z\d+.-]*:\/\/|(?:mailto|sms|tel):|\.{0,2}\/)[^\s?#]*(?=[?#]\S)|[^\s?#=&:"'(){}<>]*(?=\?[^\s=&]+=))/i;
/** In quotes, for example in `url("…")` or JSON: the address ends at the same quote. */
const QUOTED_ADDRESS =
  /(["'])((?:[a-z][a-z\d+.-]*:\/\/|(?:mailto|sms|tel):|\.{0,2}\/)(?:(?!\1)[^\s?#"<>{}])*)[?#](?:\\.|(?!\1).)*/gis;
/** In other text, for example `url(…)` in a style sheet: stop at a space, a quote or a bracket. */
const ADDRESS_IN_TEXT =
  /((?::\/\/|(?:^|[\s"'(,=])(?:(?:mailto|sms|tel):|\.{0,2}\/))[^\s"'()?#]*)[?#][^\s"'()]+/gi;

/** Every name that PostHog stores starts with `ph_` or `__ph_`. */
function removePostHogStorage() {
  const isPostHog = (name: string) => /^(__)?ph_/.test(name);
  try {
    for (const storage of [localStorage, sessionStorage]) {
      Object.keys(storage)
        .filter(isPostHog)
        .forEach((key) => storage.removeItem(key));
    }
  } catch {
    // Storage is blocked, so there is nothing in it.
  }
  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.split('=')[0] ?? '';
    if (isPostHog(name)) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

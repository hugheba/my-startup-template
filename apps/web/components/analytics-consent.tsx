'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { analyticsState, chooseAnalytics, onAnalyticsChange } from '@/lib/analytics';

const BANNER_ID = 'analytics-choice';

/** The server cannot know the choice, so it renders nothing. */
const useAnalyticsState = () =>
  useSyncExternalStore(onAnalyticsChange, analyticsState, () => 'unavailable' as const);

/* In the page flow, not fixed over the page: it can never cover the content. */
export function AnalyticsBanner() {
  if (useAnalyticsState() !== 'undecided') return null;

  const choose = (choice: 'on' | 'off') => {
    // The pressed button is about to disappear and would take the focus with it.
    document.getElementById('content')?.focus({ preventScroll: true });
    chooseAnalytics(choice);
  };

  return (
    <section
      id={BANNER_ID}
      aria-label="Analytics choice"
      tabIndex={-1}
      className="flex flex-wrap items-center justify-center gap-4 border-b p-4 text-sm"
    >
      <p className="max-w-2xl">
        May we use analytics? If you accept, PostHog sets a cookie and records the pages you view,
        your clicks, and a replay of your visit with form entries hidden. The site works the same if
        you reject.{' '}
        <Link href="/privacy" className="underline">
          Privacy policy
        </Link>
      </p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => choose('off')}>
          Reject
        </Button>
        <Button variant="outline" onClick={() => choose('on')}>
          Accept
        </Button>
      </div>
    </section>
  );
}

/** The footer control. One press turns analytics off. Turning it on goes back
 *  through the banner, so nobody accepts without the explanation. */
export function AnalyticsSwitch() {
  const state = useAnalyticsState();
  if (state === 'unavailable') return null;
  if (state === 'gpc') {
    return (
      <span role="status">Analytics is off because your browser sends Global Privacy Control.</span>
    );
  }

  const askAgain = () => {
    chooseAnalytics(undefined);
    // After React has rendered the banner.
    requestAnimationFrame(() => document.getElementById(BANNER_ID)?.focus());
  };

  return (
    <span className="flex flex-wrap items-center gap-2">
      <span role="status">Analytics is {state === 'on' ? 'on' : 'off'}.</span>
      {state !== 'undecided' && (
        // ph-no-capture: PostHog would otherwise record the press that ends it.
        <Button
          variant="outline"
          size="sm"
          className="ph-no-capture"
          onClick={() => (state === 'on' ? chooseAnalytics('off') : askAgain())}
        >
          {state === 'on' ? 'Turn off analytics' : 'Change analytics choice'}
        </Button>
      )}
    </span>
  );
}

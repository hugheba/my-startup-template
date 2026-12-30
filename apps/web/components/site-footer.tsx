import Link from 'next/link';

import { AnalyticsSwitch } from '@/components/analytics-consent';

/** In the root layout, so the policy link and the analytics control are on every page. */
export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t p-6 text-sm">
      <Link href="/privacy" className="underline">
        Privacy policy
      </Link>
      <AnalyticsSwitch />
    </footer>
  );
}

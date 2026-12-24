'use client';

import { AnalyticsBanner } from '@/components/analytics-consent';
import { SiteFooter } from '@/components/site-footer';
import { Button } from '@/components/ui/button';

import './globals.css';

/** Replaces the root layout after an error. Next.js's own error page has no
 *  policy link and no analytics control, while PostHog may still be running. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <title>Something went wrong</title>
        <AnalyticsBanner />
        <main id="content" tabIndex={-1} className="space-y-4 p-6 text-center">
          <h1 className="text-3xl font-semibold">Something went wrong</h1>
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}

import type { Page } from '@playwright/test';

/** Collects what the browser reports about the Content-Security-Policy of this page. */
export function watchPolicy(page: Page): string[] {
  const reports: string[] = [];
  page.on('console', (message) => {
    if (/violates the following|violating the following/i.test(message.text())) {
      reports.push(message.text());
    }
  });
  return reports;
}

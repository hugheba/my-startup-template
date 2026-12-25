import { render } from '@testing-library/react';
import { expect, it } from 'vitest';

import { AnalyticsBanner, AnalyticsSwitch } from './analytics-consent';

// The browser test (e2e/privacy.e2e.ts) has test values, so only this one covers
// a new copy of the template: no analytics variables, no question, no control.
it('shows nothing when analytics is not configured', () => {
  const { container } = render(
    <>
      <AnalyticsBanner />
      <AnalyticsSwitch />
    </>,
  );
  expect(container).toBeEmptyDOMElement();
});

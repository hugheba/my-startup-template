import { expect, it, vi } from 'vitest';

import { onAnalyticsChange, syncAnalytics } from '@/lib/analytics';

vi.mock('@/lib/analytics', () => ({ onAnalyticsChange: vi.fn(), syncAnalytics: vi.fn() }));

// Without the second call, "Turn off analytics" would only work after a new page load.
it('applies the stored choice at the start, and each later change', async () => {
  await import('./instrumentation-client');
  expect(syncAnalytics).toHaveBeenCalledTimes(1);

  vi.mocked(onAnalyticsChange).mock.calls[0]?.[0]();
  expect(syncAnalytics).toHaveBeenCalledTimes(2);
});

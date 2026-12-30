import { onAnalyticsChange, syncAnalytics } from '@/lib/analytics';

// Starts PostHog only for a visitor who already accepted; see lib/analytics.ts.
void syncAnalytics();
onAnalyticsChange(() => void syncAnalytics());

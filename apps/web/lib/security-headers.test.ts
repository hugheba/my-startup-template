// @vitest-environment node
import { RequestRouter } from 'posthog-js/lib/src/utils/request-router';
import { describe, expect, it } from 'vitest';

import { securityHeaders } from './security-headers';

type Instance = ConstructorParameters<typeof RequestRouter>[0];

function policy(env: Record<string, string>) {
  const value = securityHeaders(env).find(
    ({ key }) => key === 'Content-Security-Policy-Report-Only',
  )?.value;
  return Object.fromEntries(
    (value ?? '').split('; ').map((directive) => {
      const [name, ...sources] = directive.split(' ');
      return [name, sources];
    }),
  );
}
const withPostHog = (host: string) =>
  policy({ NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: 'phc_test', NEXT_PUBLIC_POSTHOG_HOST: host });

describe('the policy permits PostHog', () => {
  // The hosts come from PostHog's own code, so an update that moves them fails here.
  it.each([
    'https://us.i.posthog.com',
    'https://eu.i.posthog.com',
    'https://eu.i.posthog.com/',
    'https://eu.posthog.com',
    'https://app.posthog.com',
    'https://t.example.com',
    'https://t.example.com/ingest',
  ])('on the hosts that it uses for %s, and no others', (host) => {
    const router = new RequestRouter({ config: { api_host: host } } as Instance);
    const api = new URL(router.endpointFor('api', '/e/')).origin;
    const assets = new URL(router.endpointFor('assets', '/static/recorder.js')).origin;

    const { 'script-src': scripts, 'connect-src': connections } = withPostHog(host);
    expect(scripts).toEqual(["'self'", "'unsafe-inline'", assets]);
    expect(connections).toEqual(["'self'", ...new Set([api, assets])]);
  });

  it('only when both values are set, and not for a proxy on this site', () => {
    const without = policy({});
    expect(without['connect-src']).toEqual(["'self'"]);
    expect(policy({ NEXT_PUBLIC_POSTHOG_HOST: 'https://eu.i.posthog.com' })).toEqual(without);
    expect(policy({ NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: 'phc_test' })).toEqual(without);
    expect(withPostHog('/ingest')).toEqual(without);
  });
});

it('permits eval only in `next dev`', () => {
  expect(policy({ NODE_ENV: 'development' })['script-src']).toContain("'unsafe-eval'");
  expect(policy({ NODE_ENV: 'production' })['script-src']).not.toContain("'unsafe-eval'");
});

type Env = Record<string, string | undefined>;

/** The headers of every answer, set in next.config.ts. Why each one, and how to enforce
 *  the policy: docs/security-headers.md. */
export function securityHeaders(env: Env) {
  return [
    // One day, and only this host: a browser remembers it, and nobody can take it back.
    { key: 'Strict-Transport-Security', value: 'max-age=86400' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Blocks framing now: `frame-ancestors` blocks nothing in a report-only policy.
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=()',
    },
    { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicy(env) },
  ];
}

function contentSecurityPolicy(env: Env): string {
  const posthog = postHogOrigins(env);
  return [
    ["default-src 'self'"],
    // Next.js puts inline scripts in each page, and a nonce would make every page dynamic.
    // React uses eval in `next dev` only.
    [
      "script-src 'self' 'unsafe-inline'",
      env.NODE_ENV === 'development' && "'unsafe-eval'",
      posthog?.assets,
    ],
    ["style-src 'self' 'unsafe-inline'"],
    ["connect-src 'self'", posthog?.api, posthog?.assets],
    ["object-src 'none'"],
    ["base-uri 'self'"],
    ["form-action 'self'"],
    ["frame-ancestors 'none'"],
  ]
    .map((directive) => [...new Set(directive.filter(Boolean))].join(' '))
    .join('; ');
}

/** PostHog Cloud has one host for events and one for scripts and settings; posthog-js selects
 *  them from the region in the configured host. Any other host, such as a proxy, does both. */
function postHogOrigins(env: Env) {
  const host = env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  // A path such as `/ingest` is a proxy on this site, which 'self' permits.
  if (!env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN || !host || host.startsWith('/')) return undefined;

  const { origin } = new URL(host);
  const region = /^https:\/\/(app|us|eu)(-assets)?(\.i)?\.posthog\.com$/.exec(origin)?.[1];
  if (!region) return { api: origin, assets: origin };
  const cloud = region === 'eu' ? 'eu' : 'us';
  return {
    api: `https://${cloud}.i.posthog.com`,
    assets: `https://${cloud}-assets.i.posthog.com`,
  };
}

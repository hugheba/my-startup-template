# Security headers

[`apps/web/lib/security-headers.ts`](../apps/web/lib/security-headers.ts) has the headers, and `headers()` in [`next.config.ts`](../apps/web/next.config.ts) puts them on every answer. Why there, and why without nonces: [ADR-0029](ADRs/0029-security-headers-without-nonces.md).

| Header                                | Value                                                            | What it does                                                         |
| ------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------- |
| `Strict-Transport-Security` (HSTS)    | `max-age=86400`                                                  | The browser uses only HTTPS for this host, for one day               |
| `X-Content-Type-Options`              | `nosniff`                                                        | The browser does not guess the type of a file                        |
| `Referrer-Policy`                     | `strict-origin-when-cross-origin`                                | Other sites see the host, and not the path                           |
| `X-Frame-Options`                     | `DENY`                                                           | No page, also not one of ours, can show the site in a frame          |
| `Permissions-Policy`                  | `camera=(), microphone=(), geolocation=(), payment=()`           | No script can ask for these. Remove one only when a feature needs it |
| `Content-Security-Policy-Report-Only` | see [`security-headers.ts`](../apps/web/lib/security-headers.ts) | Reports other scripts, connections and files, and **blocks nothing** |

[`e2e/security-headers.e2e.ts`](../apps/web/e2e/security-headers.e2e.ts) reads the headers from a production build, without PostHog and with it. That test and [`e2e/privacy.e2e.ts`](../apps/web/e2e/privacy.e2e.ts) fail when the browser reports something about the policy.

## When you add a service

The Content-Security-Policy (CSP) permits only this site, and PostHog when its two variables are set. Add each new host to the directive that needs it, for example `script-src` for a script and `connect-src` for a request.

- **Permit the exact host, and only when its variable is set.** Do as `postHogOrigins` does. Do not use a pattern such as `https://*.example.com`.
- **PostHog Cloud uses two hosts**, for example `eu.i.posthog.com` and `eu-assets.i.posthog.com`. [PostHog recommends `*.posthog.com`](https://posthog.com/docs/advanced/content-security-policy), because the hosts can change. We permit only the two, and a unit test compares them with the code of `posthog-js` after each update.
- **The Cap widget is not in the template.** A project that adds it needs, [by its documentation](https://trycap.dev/guide/widget#content-security-policy), `'wasm-unsafe-eval'` in `script-src`, `worker-src blob:`, and the Cap server in `connect-src`. Without self-hosted files it also needs `https://cdn.jsdelivr.net`. Not tested here.
- **Images, fonts and frames** have no directive, so `default-src 'self'` applies. Add `img-src 'self' data:` if you use `data:` images.
- Open the page in `pnpm test:e2e` with `watchPolicy`, so that CI finds a missing host.

## Enforce the policy

**When:** all external services of the project are in the code, `pnpm test:e2e` opens each page that uses one, and the deployed site has run for one week or more with no report.

**How to see reports:** the browser writes them in its console (`[Report Only]`). No report goes to a server, because the template has no address for them. To collect reports from visitors, add [`report-to` and `Reporting-Endpoints`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only). A report holds the address of the page, so read [Privacy](privacy.md) first.

**How:**

1. In `security-headers.ts`, change the key `Content-Security-Policy-Report-Only` to `Content-Security-Policy`. Change the name in the two tests too.
2. Run `pnpm test:e2e`. Now a missing host stops the script, and not only reports it.
3. Keep `X-Frame-Options`. `frame-ancestors` in the policy starts to work in this step: in a report-only policy it blocks nothing, as does `sandbox`. Until then, `X-Frame-Options` alone blocks frames.
4. Look at a Vercel preview. Its comment toolbar loads scripts from Vercel, and the policy blocks them. [Vercel lists the hosts](https://vercel.com/docs/vercel-toolbar/managing-toolbar#using-a-content-security-policy). Permit them in previews only.

To go back, change the key back and deploy. The browser does not remember this policy.

## Make HSTS longer

A browser remembers `Strict-Transport-Security` until `max-age` ends, and you cannot take it back from your side. So the template starts with one day. When HTTPS works on the live domain, go to one week, one month and then one year (`31536000`).

- **`includeSubDomains`** also applies to each other address below the domain. Add it only when all of them have HTTPS.
- **`preload`** puts the domain in a list inside the browsers, and removal takes months. Add it only if the owner decides so.
- **Vercel sets two years itself on a custom domain**, and our shorter value replaces it. A project that uses only Vercel can set `max-age=63072000` at once ([Vercel](https://vercel.com/docs/cdn-security/encryption#support-for-hsts)).

## On each host

| Host                                | Documentation                                                                                                                                                                                                                                                      | Tested                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `next build` and `next start`       | [Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/headers)                                                                                                                                                                                 | Yes, in CI             |
| Vercel                              | [Use `headers()` for Next.js projects](https://vercel.com/docs/caching/cache-control-headers#custom-response-headers)                                                                                                                                              | No                     |
| AWS Amplify Hosting (`amplify.yml`) | [Describes only `customHttp.yml`](https://docs.aws.amazon.com/amplify/hosting/userguide/custom-headers.html), and does not say if it obeys `headers()`. The [newer Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/custom-headers.html) does obey it | No: check it, as below |

After the first deployment, look at a page and at a script from `/_next/static/`:

```bash
curl -sI https://your-site.example/ | grep -iE 'strict-transport|x-frame|x-content-type|policy'
```

Amplify Hosting can send the files in `/_next/static/` from its CDN without Next.js, and then they have no such headers. The page is the important one. If a header is missing, put the same values in `customHttp.yml` in the root of the repository.

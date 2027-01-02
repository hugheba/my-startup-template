# ADR-0029: Security headers in `next.config.ts`, without nonces

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The web app set no security headers, so each project made from the template started without them. The app runs on Vercel, on AWS Amplify and with `next start`. Each page is static: Next.js makes it one time, in the build, and a CDN (Content Delivery Network) can keep it.

Next.js puts inline scripts in each page. A Content-Security-Policy (CSP) must permit them, and there are three ways: `'unsafe-inline'`, a nonce (a random value for each answer) or a hash.

## Decision

**One place: `headers()` in `next.config.ts`.** Next.js and Vercel document it for security headers, and `next start` obeys it.

**No nonces.** The policy permits inline scripts with `'unsafe-inline'`. A nonce must be different in each answer, so [Next.js makes each page dynamic](https://nextjs.org/docs/app/guides/content-security-policy): no static pages, no cache in the CDN, slower pages and a higher cost. That is a bad exchange for a template whose pages hold no private data.

**Report-only first.** A wrong policy stops scripts for real visitors, and each project adds its own services. [Security headers](../security-headers.md) tells when and how to enforce it.

### Alternatives considered

- **Headers in `vercel.json` and `customHttp.yml`.** Two lists that can become different, and no effect in a local build or in CI.
- **Headers in `proxy.ts`.** Its `matcher` leaves out the static files, and the code then runs for each request.
- **Hashes of the scripts (`experimental.sri`).** It keeps static pages, but it is experimental, and Next.js documents that it cannot cover scripts that are made later. Look at it again when it is stable.

## Consequences

With `'unsafe-inline'`, the policy does not stop an inline script that an attacker puts in a page. It still limits the hosts for scripts and connections, `<base>`, forms and frames. A project that shows text from users as HTML, or that has accounts with private data, should look at nonces again: such pages are usually dynamic already.

The values come from the build, as all `NEXT_PUBLIC_` variables do. A different PostHog host needs a new build.

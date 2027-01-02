# Privacy

**`/privacy` is a draft with `[[placeholders]]`, and a production build stops while one is left.** Fill each one with a fact, or delete the sentence if it does not apply, and get the text reviewed by a qualified person. The page is [`privacy/page.tsx`](<../apps/web/app/(marketing)/privacy/page.tsx>); its date is `POLICY_VERSION` in [`privacy-policy.ts`](../apps/web/lib/privacy-policy.ts).

The check is [`privacy-guard.ts`](../apps/web/lib/privacy-guard.ts), called from `next.config.ts` because both hosts run `next build`:

| Build                                                                 | With placeholders |
| --------------------------------------------------------------------- | ----------------- |
| `pnpm dev`, a local `pnpm build`, CI                                  | works             |
| Vercel, preview (`VERCEL_ENV` is not `production`)                    | works             |
| Vercel, production                                                    | **stops**         |
| Amplify, `deploy/dev`, `deploy/stage` or a pull request preview       | works             |
| Amplify, every other branch, because Amplify does not name production | **stops**         |

It does not know other hosts. If you deploy somewhere else, add that host to `isPublicBuild`. The three variables that it reads are in `env` of the `build` task in `turbo.json`: without that, Turborepo hides them from the build and can restore a preview build for production.

**A pull request that changes a tracker, a service or a form field changes the policy and `POLICY_VERSION` too.** The policy says only what the code and the services really do.

## Analytics and consent

**There is no tracker until you set `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` and `NEXT_PUBLIC_POSTHOG_HOST`** ([`apps/web/.env.example`](../apps/web/.env.example)). Then the site shows the banner, and the policy describes PostHog. If you will never use analytics, delete those parts of the page, because their placeholders stop a production build too.

- **[`lib/analytics.ts`](../apps/web/lib/analytics.ts) is the only module that may load PostHog**, and it does so only after Accept. Send your own events from that module, with no name, email, address or typed text in them. Keep such data out of page paths too: parameters are removed, paths are not.
- **Replay hides everything in form elements, but it shows the rest of the page as the visitor sees it.** Add the class `ph-no-capture` to an element that shows personal data or repeats what a visitor typed, for example an account page or the answer of a form. Addresses in attributes such as `href` and `src` lose their parameters, so an image or a style sheet that needs them (`/_next/image?url=…`) can be missing in the replay. The same applies to each other attribute, for example `data-share`, `srcset` and `style`, when the address starts with a scheme and `//`, with `//`, `/`, `./` or `../`, or with `mailto:`, `sms:` or `tel:`, or when the whole value is like `page?name=…`. These stay in the recording:
  - an address in visible text, and a path or the recipient of a `mailto:` link;
  - outside `href`, `src`, `action` and similar attributes, a fragment without a path (`#name`, `page#name`), because it looks like a color or a number, and a `page?name=…` in the middle of other text;
  - an address in the text of a `<style>` element, or in a style rule that a script adds or changes with `insertRule()` or `setProperty()`, because the recorder does not give these to the mask.
- **Answer yes or no in that module for every PostHog feature.** Without an answer, the settings of the PostHog project can turn some of them on, for example heatmaps. Console logs are different: the project setting wins over `false`, so `logs.beforeSend` drops each entry. `prepare_external_dependency_script` permits only the recorder, so the PostHog toolbar does not load on the site.
- **`opt_out_capturing()` alone does not stop PostHog.** It still sends events that failed before and wait for a retry. The module also sets `__loaded` to `false`, which PostHog checks before each request. `on_request_error` stops the new tries, so a failed request loses its events. Run the browser test after each update of `posthog-js`.
- **The choice is stored in the visitor's browser** with its date and `POLICY_VERSION`. Your side has no copy.
- **When you add a tracker or a purpose, set `CONSENT_VERSION` to the new `POLICY_VERSION`.** Each visitor is then asked again. Leave it alone for other policy changes.
- **Another tracker** needs the same treatment in the same module: load after Accept, stop and delete on withdrawal, and a check in the browser test. Permit its host in the [security headers](security-headers.md#when-you-add-a-service) too.
- **[`e2e/privacy.e2e.ts`](../apps/web/e2e/privacy.e2e.ts) proves this in CI** in a real browser, against a stub. To run it: `pnpm -F web exec playwright install --with-deps --only-shell chromium` once, then `pnpm test:e2e`.

## What a project adds

The footer in the root layout links the policy on every page. `global-error.tsx` replaces that layout after an error, so it has its own copy of the banner and the footer. A project adds the rest when it needs it:

- **A form that collects personal data:** link `/privacy` next to the submit button, and describe the fields in the policy.
- **Accounts:** link `/privacy` at sign-up. Let a user, or an administrator, export and delete all data of that user, including files and copies at other services. Answer each request within one month. At sign-out, call `chooseAnalytics(undefined)`: it stops analytics and deletes the choice and the identifier, so the next person who uses the browser is asked again.
- **Accounts or sales:** add terms of service, and link them at sign-up and checkout. The template has none, because the text depends on what you sell.

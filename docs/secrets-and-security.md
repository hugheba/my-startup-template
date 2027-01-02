# Secrets and security

## Secrets management

**Where secrets go:**

| File                     | Status     | Use for                                      |
| ------------------------ | ---------- | -------------------------------------------- |
| `.env.example`           | committed  | documenting required vars (NO actual values) |
| `.env.local`             | gitignored | **local secrets** (API keys, tokens)         |
| `.env.development.local` | gitignored | local-only `next dev` overrides              |
| `.env.production`        | gitignored | written by `amplify.yml` at build time       |
| Vercel/Amplify console   | external   | production + preview secrets                 |

**What must stay out of Git:**

- **Local secrets** go in `.env` or `.env.*`, usually `.env.local`, never in Git. `.env.example` is the only new env file that Git may track. `.devcontainer/.env` is already tracked and holds tool versions: never put a secret in it.
- **Private data** (dumps, exports, real records) goes in `.private/` at the root of the repository. Git ignores that folder, and it ignores `*.pem`, `*.key` and `*.dump` files everywhere.
- **Seed and test data** stay in their usual place in the repository, with fake values only.

`apps/web/.env.example` is the canonical list of required env vars for the web app. The `amplify.yml` build phase writes whichever of those vars (and those in the root `.env.example`) are set in the Amplify environment to `apps/web/.env.production` at build time, so build-time env validation (zod, etc.) works and server code can read them at runtime. That file ships with the build, so [AWS advises against putting secrets in it](https://docs.aws.amazon.com/amplify/hosting/userguide/ssr-environment-variables.html): anyone who can read the deployment artifacts can read them. `build` in `turbo.json` lists `.env*` as inputs because Turborepo ignores gitignored files by default, and without it a changed value restores the old build from the cache.

**To make an Amplify build fail when a variable is missing**, add the variable to `apps/web/.env.example`, then add its name to `REQUIRED_ENV` in `amplify.yml` (names separated by spaces). The build then stops if the variable is absent, empty or only spaces. The list is empty in the template because no code here needs a variable. Set the variable in the Amplify console for every branch before you merge the change.

**Never** put a secret behind a `NEXT_PUBLIC_*` prefix — those vars are inlined into the client bundle at build time and end up shipped to every browser.

**Pre-commit secret scan:** [gitleaks](https://github.com/gitleaks/gitleaks) runs via lefthook as `mise exec -- gitleaks git --staged` — through mise, because a git hook inherits whatever shell ran `git commit` and a bare `gitleaks` there is either missing or somebody else's version. No glob and no file list — `--staged` reads the git index directly, so every staged file is covered including types no formatter touches (`.env`, `.pem`, a test fixture). If you stage a GitHub token, AWS key, Stripe key, npm token, or Slack webhook, the commit is rejected.

It is the **same binary CI runs**, on the same default ruleset — there is no `.gitleaks.toml`. That is the point: the version pin in `.devcontainer/.env` and the image tag in `.github/workflows/security.yml` must move together, or "it passed locally" stops meaning anything about CI. (This used to be secretlint locally and gitleaks in CI, which made the innermost gate the weakest — secretlint's preset does not flag `AKIA…` AWS keys. See [ADR-0018](ADRs/0018-one-secret-scanner-three-positions.md).)

To bypass for a confirmed false positive, add the fingerprint to `.gitleaksignore` or a `gitleaks:allow` comment on the line — do NOT use `--no-verify`, which disables commitlint and the formatters too.

## Security

- **CI** runs OWASP ZAP baseline DAST, `pnpm audit`, and CodeQL on every PR (see `.github/workflows/security.yml`). CodeQL also runs on every push to `main`, and is the only one that does — code scanning diffs a PR's alerts against the default branch's analysis, so that run is the baseline. The other three would only repeat on the merge commit what they already reported on the PR, so they carry `if: github.event_name != 'push'`. Those three are advisory — they report findings to the run summary and never fail the build, because a freshly-published advisory with no patch available should not block every PR in a template other people clone. `gitleaks` is the one blocking security job: a committed secret is already leaked and cannot be un-leaked by merging more slowly. (A Snyk step used to run here. It referenced `snyk/actions/node@master` — a moving branch, not even a tag — needed a `SNYK_TOKEN` this repo does not set, and was `continue-on-error`, so it was third-party code with repo access producing nothing. It was removed rather than pinned.)
- **gitleaks** runs at three positions, all the same scanner: the pre-commit hook (staged index), GitHub push protection (server-side, on push), and CI (full commit history, **blocks the merge**). Each outer layer is strictly broader than the one inside it, so passing the hook says nothing about earlier commits on the branch — only the CI run is a statement about the branch. See [ADR-0018](ADRs/0018-one-secret-scanner-three-positions.md).
- **Dependabot version updates** ([`.github/dependabot.yml`](../.github/dependabot.yml)) open grouped PRs weekly for four ecosystems: npm, GitHub Actions, uv (`scripts/`), and dev container features. No token and no setup. **They do not reach every pin.** Bump these by hand: everything in `.devcontainer/.env` (with `mise lock`), `.nvmrc`, `scripts/.python-version`, `node-version` in the workflows, `packageManager`, `overrides`, `peerDependencies`, the MCP servers in `.mcp.json`, `npx` versions in scripts, and the gitleaks image in `security.yml`. A Dependabot PR that moves `react`, `eslint`, `prettier` or `tailwindcss` leaves the matching exact `peerDependencies` behind and no gate catches it — update them in the same PR. See [ADR-0020](ADRs/0020-dependabot-for-all-updates.md).
- **Dependabot alerts** (repo → Security) stay on and remain the authoritative vulnerability watcher — `pnpm audit` in CI reports the same database but does not gate. **When an alert names a package in `overrides` (`pnpm-workspace.yaml`), fix the override by hand** — Dependabot does not edit that block — and bump its selector along with its target: the key is a range, so raising only the value leaves a selector that matches nothing and an override that enforces nothing. Not every rot raises an alert either — one of the four found in August 2026 was visible only to `pnpm audit` run by hand.
- **GitHub Environments** gate `stage` and `prod` promotions behind required reviewers. They, branch protection, push protection, and Dependabot alerts are repository settings rather than files — all of them are written down in [`docs/repository-setup.md`](repository-setup.md).
- **Every binary the dev container downloads is version-pinned and integrity-checked** — but not by hand, and not in the Dockerfile. `mise.lock` pins each tool to an exact release asset URL + SHA256 for every platform, and verifies SLSA provenance where the publisher signs it; the Dockerfile deliberately carries no `curl`/`tar`/`sha256sum` blocks, because hand-maintained per-arch hashes are what drift. A mismatch fails the install rather than silently fetching different bytes. **To bump:** edit `.devcontainer/.env`, run `mise lock -p linux-x64,linux-arm64,macos-arm64,macos-x64`, and commit both files together — CI fails the PR if `mise.lock` is out of sync with the declared versions.

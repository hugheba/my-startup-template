# AGENTS.md

Instructions for every coding agent in this repository. `CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` only point here. This file has the commands, and the rules that no check can find for you. The details are in `docs/`: [read the correct document](#read-before-you-change) before you change something.

This is a **template for a startup**: Turborepo, Next.js 16 in `apps/web`, TypeScript, Tailwind CSS v4 and shadcn/ui. The product is not defined yet. If there is no `docs/bmad-output/`, start with [step 1 of the setup](docs/template-setup.md#step-1--initialize-bmad).

## Commands

```bash
pnpm verify            # all fast checks of CI; prints only what fails
pnpm gen feature --args order-history               # features/order-history/, with tests
pnpm gen component --args order-list order-history  # a component in that feature
pnpm gen component --args badge ui                  # components/ui/badge.tsx
pnpm gen route --args account/orders order-history  # a page that shows the feature
pnpm dev               # the app, on port 3000 in the container
pnpm format            # correct the format; also pnpm lint:fix and pnpm lint:md:fix
pnpm test:e2e          # build the app, then the browser tests
pnpm -F web exec vitest run lib/utils   # one test file, without coverage
```

Use `pnpm`, never `npm` or `yarn`. All commands: [docs/commands.md](docs/commands.md).

## Before you finish

1. Run `pnpm verify` and correct what fails. In Claude Code a hook does this when you stop.
2. Run `pnpm test:e2e` if you changed a page, analytics or the privacy page. `pnpm verify` does not run it.
3. Run `pnpm verify:generators` if you changed `turbo/generators/`. For other changes it is not necessary: it is slow, and CI runs it.

CI runs all checks again, and it decides.

## Rules that no check finds

### Code

- **Make new code with a generator**, then change it. `features/example/` shows the pattern.
- `app/` has only the files that Next.js names, and their tests. The code of one feature is in `features/<name>/`, basic components are in `components/ui/`, and parts of the whole site are in `components/`. Other shared code is in `lib/`.
- **Two features need the same code?** Move it to `lib/` or `components/`, or use both features in one page.
- **Code moves to `packages/` only when a second app needs it.**
- **Anyone can call a server action.** Check the input and the permissions in it.
- `queries.ts` starts with `import 'server-only'`, and `actions.ts` with `'use server'`.
- No `any` without a reason. Handle the missing value when you read from an array.
- When a check fails, correct the code. Do not disable the rule, and do not use `--no-verify`.

### Tests

- **Each feature or fix has unit, integration and end-to-end tests.** If one level does not apply, the pull request says why. A fix has a test that fails without the fix.
- Test behaviour that can break. A test that cannot fail is worse than no test.
- **Code for payment, sign-in, permissions or personal data goes in `CRITICAL`** in `apps/web/vitest.config.ts`, in the pull request that adds it.
- **Never lower a coverage limit or ignore a line.** Only the owner approves a new `coverage.exclude` entry.
- The first code in another workspace brings its own tests and limits.

### Versions

- **Every version is exact**: no `^`, `~` or `latest`. `pnpm add` writes a caret, so remove it, and then run `pnpm install`.
- Tool versions are only in `.devcontainer/.env`. After a change, run `mise lock -p linux-x64,linux-arm64,macos-arm64,macos-x64`. Commit both files, and never delete `mise.lock`.
- pnpm settings go in `pnpm-workspace.yaml`. A setting in `.npmrc` does nothing, and nothing tells you.
- A package that asks for an install script can run any code. Allow it only if it needs the script.
- When you change `react`, `eslint`, `prettier` or `tailwindcss`, change the `peerDependencies` too.

### Privacy and secrets

- **A change to a tracker, a service or a form field also changes the policy and `POLICY_VERSION`.** For a new tracker or purpose, change `CONSENT_VERSION` too.
- Only `lib/analytics.ts` loads PostHog, and only after Accept. Put no personal data in events or page paths. Elements that show personal data or typed text have the class `ph-no-capture`.
- **Never put a secret behind `NEXT_PUBLIC_`**: every visitor can read it. Local secrets go in `.env.local`.
- Write each new environment variable in `apps/web/.env.example`, without its value.

### Git and releases

- Commits use the conventional format, for example `feat(web): add order history`.
- A merge to `main` updates the `dev` deployment after CI passes. Only a person starts `Promote` for stage or production.
- **Do not rename a CI job.** Branch protection waits for the old name, and every pull request stops.
- A new fast check goes in `.github/workflows/ci.yml` as one command. `pnpm verify` then runs it too.

## Read before you change

| You change or need                                          | Read                                                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Folders, imports, generators, shadcn/ui                     | [docs/app-structure.md](docs/app-structure.md)                                                                                           |
| Tests, coverage, a test setup in another workspace          | [docs/testing.md](docs/testing.md)                                                                                                       |
| `/privacy`, analytics, accounts, a form with personal data  | [docs/privacy.md](docs/privacy.md)                                                                                                       |
| Environment variables, secret scans, security jobs, updates | [docs/secrets-and-security.md](docs/secrets-and-security.md)                                                                             |
| A service or script of another host, a response header      | [docs/security-headers.md](docs/security-headers.md)                                                                                     |
| A dependency, an image, a GitHub Action                     | [docs/dependency-pinning.md](docs/dependency-pinning.md)                                                                                 |
| Node, Python or another tool; Python scripts                | [docs/toolchain.md](docs/toolchain.md)                                                                                                   |
| A port, the dashboard, PostgreSQL                           | [docs/dev-container-services.md](docs/dev-container-services.md)                                                                         |
| Vercel, Amplify, the `deploy/*` branches                    | [docs/deployment.md](docs/deployment.md)                                                                                                 |
| Gortex: find code by its graph                              | [docs/gortex.md](docs/gortex.md)                                                                                                         |
| A new app, a package, a database; the map of the folders    | [docs/template-setup.md](docs/template-setup.md)                                                                                         |
| Hooks, VS Code, GitHub settings                             | [docs/commands.md](docs/commands.md), [docs/vscode-setup.md](docs/vscode-setup.md), [docs/repository-setup.md](docs/repository-setup.md) |
| Why something is like this                                  | [docs/ADRs](docs/ADRs/README.md)                                                                                                         |

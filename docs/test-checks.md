# Copy the test checks to another project

The setup gives a project three commands, three CI checks and coverage limits. The rules are in [`AGENTS.md`, "Testing"](../AGENTS.md#testing).

## Copy these files

| File                                                         | What to change                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `apps/web/vitest.config.ts`                                  | `CRITICAL`, the `include` and `exclude` lists of `coverage`, and the `@` alias        |
| `apps/web/vitest.setup.ts`                                   | Nothing. Leave it out if you test no components                                       |
| `apps/web/playwright.config.ts`                              | The start command, the port and `baseURL`. The `amplifyapp.com` host is for this app  |
| `apps/web/components/analytics-consent.integration.test.tsx` | Use it as an example: replace only the network, never your own modules                |
| `package.json`, `apps/web/package.json`                      | Copy the `test:*` scripts, and `@vitest/coverage-v8` at the exact version of `vitest` |
| `.github/workflows/ci.yml`                                   | Copy the last three jobs. Change the package manager and the browser install          |
| `.github/pull_request_template.md`                           | Copy "Tests in this pull request"                                                     |
| `AGENTS.md`                                                  | Copy the first part of "Testing"                                                      |

Then:

1. Add `coverage/`, `test-results/` and `playwright-report/` to `.gitignore`.
2. Open a pull request. Remove a test in a temporary commit, see the check fail, and revert the commit.
3. Ask the owner to require `Unit tests`, `Integration tests` and `End-to-end tests` in the branch rules. Before that, they do not block a merge.

## Mistakes to avoid

- **Vitest counts only files that a test imports**, unless you set `coverage.include`. Without it, a file with no test is not in the number.
- **Vitest accepts a limit whose path matches no file.** The loop below `CRITICAL` stops that. Copy it too.
- **A path filter on a required check blocks a pull request forever**, because the check never reports.
- **Do not use `continue-on-error`, `passWithNoTests` or `--pass-with-no-tests`.** They turn a failure into a pass.
- **A part of the tests is always below the limits.** Run one file without `--coverage`.

## A project below 80%

1. Measure first, with the full `include` list. Add no exclusions to get a better number.
2. Set each global limit to the measured number, rounded down. For example, 56.8% becomes 56.
3. Give each critical folder its own line. Use 90 if it is there. If not, use its own number, rounded down.
4. When a pull request raises the coverage, raise the limit in the same pull request. Never lower it.
5. Stop at 80% for all files and 90% for the critical folders.

## Jest

`jest.config.js`, with your own transform and environment in `shared`:

```js
const LIMIT = { lines: 80, statements: 80, branches: 80, functions: 80 };
const CRITICAL_LIMIT = { lines: 90, statements: 90, branches: 90, functions: 90 };
const CRITICAL = ['./src/payments/'];

// What both kinds of test need: transform, testEnvironment, setupFilesAfterEnv.
const shared = {};

module.exports = {
  projects: [
    {
      ...shared,
      displayName: 'unit',
      testMatch: ['**/*.test.{js,jsx,ts,tsx}'],
      testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.test\\.'],
    },
    {
      ...shared,
      displayName: 'integration',
      testMatch: ['**/*.integration.test.{js,jsx,ts,tsx}'],
    },
  ],
  collectCoverageFrom: ['src/**/*.{js,jsx,ts,tsx}', '!**/*.d.ts', '!**/*.test.*'],
  coverageThreshold: {
    global: LIMIT,
    ...Object.fromEntries(CRITICAL.map((path) => [path, CRITICAL_LIMIT])),
  },
};
```

```json
"test:unit": "jest --selectProjects unit --coverage",
"test:integration": "jest --selectProjects integration"
```

Jest is different from Vitest in three ways ([Jest documentation](https://jestjs.io/docs/configuration#coveragethreshold-object)):

- `global` counts only the files that no other limit matches. In Vitest it counts all files.
- A folder path is one limit for the whole folder. A glob is a limit for **each file**.
- A path that matches no file fails. You do not need the loop.

## Notes for each setup

| Setup                                | What is different                                                                                          | Tested                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| pnpm with Vitest                     | This repository                                                                                            | Yes, in CI                                                    |
| npm with Jest                        | The configuration above. In CI: `npm ci`, and `cache: npm`                                                 | The configuration, with plain JavaScript. Not the CI jobs     |
| Bun with Vitest, several workspaces  | One `vitest.config.ts` in the root, see below. In CI: `oven-sh/setup-bun`, `bun install --frozen-lockfile` | The configuration, with two small workspaces. Not the CI jobs |
| TypeScript, React or Next.js in Jest | Put the transform of the project in `shared`                                                               | No                                                            |

**Bun with several workspaces:** coverage is one setting for the whole Vitest run, so one configuration in the root counts every workspace, also a new one without tests. Use paths from the root:

- `include` of the unit project: `packages/*/src/**/*.test.ts`. Exclude `**/*.integration.test.ts`.
- `coverage.include`: `packages/*/src/**/*.ts`.
- `CRITICAL`: for example `packages/billing/src/**/*.ts`.
- Root scripts: the same `vitest run --project …` commands. Start them with `bun run test:unit`, not with `bun test`, which starts Bun's own test runner.

Add your `apps/*` folders to each path in the same way.

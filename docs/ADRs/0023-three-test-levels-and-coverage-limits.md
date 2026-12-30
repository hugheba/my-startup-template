# ADR-0023: Three test levels, and coverage limits that only go up

- **Status:** Accepted — amends [ADR-0016](0016-vitest-colocated-tests.md)
- **Date:** 2026-12-29

## Context

ADR-0016 kept the test setup minimal, without coverage limits, because the template had almost no code. It now has code that decides if a visitor is tracked, and other projects copy its checks. Unit tests covered 39% of the lines and 18% of the branches of `apps/web`, and nothing showed it. The browser test was a step inside another check, so its result had no name of its own.

The owner set the standard: each feature or fix has unit, integration and end-to-end tests, and CI enforces 80 to 90% coverage.

## Decision

**Three commands and three CI checks:** `Unit tests`, `Integration tests`, `End-to-end tests`. The kind of a test is in its file name, and tests still sit beside the code (ADR-0016).

**80% for all files together, 90% for each critical path**, in one list in `vitest.config.ts`. The owner names payment, sign-in, permissions and personal data as critical. Today that is the analytics consent and the privacy policy.

**Only unit tests count for coverage.** The alternative was to join the reports of the unit and integration tests. That needs a fourth job, and one wide integration test can then hide a file that has no test of its own.

**The new commands do not use Turborepo.** It exits 0 when no workspace has the script, and it can replay a pass from its cache.

**The name `Lint + Typecheck + Build + Test` stays**, although the Vitest tests moved out. Branch protection requires it, and a rename blocks every pull request.

## Consequences

The three checks block a merge only after someone adds them to branch protection ([repository setup, §6](../repository-setup.md#6-branch-protection-on-main)). Until then, a pull request with failing tests can merge.

Three more jobs each install the dependencies. They run next to the old job, which is shorter without the browser test.

`@vitest/coverage-v8` must have the exact version of `vitest`, so Dependabot updates them together.

A limit is a minimum. It finds code that no test runs, not a test that checks nothing.

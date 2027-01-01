# Testing

**Each feature or fix comes with unit, integration and end-to-end tests.** If one level does not apply, the pull request says why. **A fix has a test that fails without the fix.**

| Level       | File name                     | Command                 | CI check            | What it replaces                              |
| ----------- | ----------------------------- | ----------------------- | ------------------- | --------------------------------------------- |
| Unit        | `*.test.ts(x)`                | `pnpm test:unit`        | `Unit tests`        | everything outside the module, when it helps  |
| Integration | `*.integration.test.ts(x)`    | `pnpm test:integration` | `Integration tests` | only what is outside this repo (network, …)   |
| End-to-end  | `*.e2e.ts` in `apps/web/e2e/` | `pnpm test:e2e`         | `End-to-end tests`  | only outside services; real build and browser |

- **Coverage limits are in [`apps/web/vitest.config.ts`](../apps/web/vitest.config.ts):** 80% for all files together, and 90% for each line of `CRITICAL`, in lines, statements, branches and functions. Only unit tests count. A source file without a test counts as 0%.
- **Code for payment, sign-in, permissions or personal data goes in `CRITICAL`**, in the pull request that adds it.
- **Limits only go up. Only the owner approves a new entry in `coverage.exclude`.** Below a limit, write a test that checks behaviour. Never lower the limit, exclude the file or add an ignore comment.
- **The first code in another workspace brings its own tests and limits.** Today `apps/web` and the ESLint rules in `packages/config/eslint` have them. Coverage does not see the other workspaces, nor the tools in `scripts/` and `turbo/`. `pnpm test:scripts` tests the rename script, `pnpm verify` and its hook with Node's own test runner.
- To run one file: `pnpm -F web exec vitest run lib/utils`. With coverage, a part of the tests is always below the limits.
- To use this setup in another project: [`docs/test-checks.md`](test-checks.md). Why it is like this: [ADR-0023](ADRs/0023-three-test-levels-and-coverage-limits.md).

- Tests sit **beside** what they cover: `lib/utils.ts` → `lib/utils.test.ts`, `components/ui/button.tsx` → `components/ui/button.test.tsx`. No separate `__tests__/` tree.
- Import `describe` / `it` / `expect` from `vitest` explicitly. `globals` stays **false** — it keeps a test file's dependencies visible and ESLint's `no-undef` honest.
- **Component tests run in jsdom** via [`apps/web/vitest.config.ts`](../apps/web/vitest.config.ts), with `@testing-library/react` and the `jest-dom` matchers. Three things in that config are load-bearing and each fails as something other than what it is — read its comments before changing it:
  - `oxc: { jsx: { runtime: 'automatic' } }` — the shared tsconfig sets `jsx: "preserve"` for Next, so without this the transformer emits JSX verbatim and tests die with "invalid JS syntax" pointing at the component's first tag. It is `oxc`, not `esbuild` (Vitest 4 switched); the `esbuild` key is not an error, it warns and is ignored. Use the object form — the bare string `'automatic'` runs but fails `tsc --noEmit`.
  - `resolve.alias` for `@/*` — Vite does not read tsconfig `paths`, so every `@/lib/utils` import inside a component fails to resolve. It is a second home for that mapping; change both together.
  - [`vitest.setup.ts`](../apps/web/vitest.setup.ts) calls `cleanup()` in `afterEach` by hand, because Testing Library only self-registers that when `globals` is true. Without it, renders accumulate in one `document.body` and `getByRole` starts throwing "found multiple elements" in whichever test runs second.
- Assert **behaviour that can break**, not the implementation restated. The existing tests each guard a named failure mode in a comment — `asChild` silently ceasing to render links, a dropped `ref` mispositioning every Radix overlay, a caller's `className` losing to a variant class. A test that cannot fail is worse than no test, because it reports coverage it does not provide.
- To add a runner to another workspace: add `vitest` and `@vitest/coverage-v8` (the same exact version), the scripts `test`, `test:unit` and `test:integration`, and the `projects` and `coverage` parts of the web config. CI runs them without a change. A workspace rendering components also needs the jsdom setup above.

**`turbo run test` exits 0 when no workspace defines a `test` script.** It prints `Tasks: 0 successful, 0 total` and a check goes green having run nothing. That is how this repo shipped a `Test` gate that had never executed a test. So CI uses `pnpm -r` for the three test commands, which fails when no workspace has the script; Vitest and Playwright fail when they find no test. Do not add `passWithNoTests`.

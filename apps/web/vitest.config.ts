import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { configDefaults, defineConfig } from 'vitest/config';

const webRoot = fileURLToPath(new URL('.', import.meta.url));

/* Coverage limits, in percent. They only go up, and only the owner approves a new
 * entry in `exclude` below. See "Testing" in AGENTS.md. */
const LIMIT = { lines: 80, statements: 80, branches: 80, functions: 80 };
const CRITICAL_LIMIT = { lines: 90, statements: 90, branches: 90, functions: 90 };

/* Code where a mistake costs money or shows private data. Add the folder of each payment,
 * sign-in, permission or personal data feature here, in the pull request that adds it.
 * Each line must reach the limit on its own. */
const CRITICAL = [
  // Decide if a visitor is tracked, and what may leave the browser.
  'lib/analytics.ts',
  'instrumentation-client.ts',
  'components/analytics-consent.tsx',
  // What the visitor is told about personal data, and the check that stops an unfinished policy.
  'app/**/privacy/**/*.{ts,tsx}',
  'lib/privacy-*.ts',
];
// Vitest passes a limit that matches no file, so a renamed file would lose its limit in silence.
for (const pattern of CRITICAL) {
  if (globSync(pattern, { cwd: webRoot }).length === 0) {
    throw new Error(`vitest.config.ts: the CRITICAL entry "${pattern}" matches no file.`);
  }
}

// Vitest runs the components in this app, so it needs three things Next
// normally provides and Vitest does not. Each block below is one of them, and
// each fails in a way that looks like a broken component rather than a missing
// config — which is why they are commented rather than left to be rediscovered.
export default defineConfig({
  // Next compiles JSX itself, so the shared tsconfig sets `jsx: "preserve"`
  // (see packages/config/tsconfig/nextjs.json) and hands untransformed JSX to
  // the bundler. Vitest's transformer reads that same tsconfig, sees
  // "preserve", and emits the JSX verbatim — the test then dies at import time
  // with "content contains invalid JS syntax", pointing at the component's
  // first tag as though the component itself were malformed.
  //
  // `oxc`, NOT `esbuild`. Vitest 4 / Vite 7 transform with oxc, and setting the
  // esbuild key instead is not an error — it warns "esbuild options will be
  // ignored" on stderr and then fails exactly as if nothing had been set. If
  // this ever silently stops applying, that rename is the first thing to check.
  //
  // "automatic" is the React 17+ runtime, which is what React 19 here wants: it
  // injects the jsx-runtime import itself, so components need no `import React`
  // to render. This overrides ONLY Vitest's transform; `next build` still uses
  // the tsconfig value, so the two toolchains stay independent.
  // The object form, not the bare string `'automatic'`. Both transform
  // correctly at runtime, but the typed signature is `"preserve" | JsxOptions`,
  // so the string fails `tsc --noEmit` (TS2769) while the tests still pass —
  // a split that would only surface in CI's typecheck job.
  oxc: { jsx: { runtime: 'automatic' } },

  resolve: {
    // `@/*` is a tsconfig `paths` entry (apps/web/tsconfig.json). TypeScript
    // resolves it for type-checking, but Vite does not read tsconfig paths, so
    // every `import { cn } from '@/lib/utils'` inside a component would fail to
    // resolve at test time. Mirrored here by hand rather than adding
    // vite-tsconfig-paths — one alias is not worth a dependency, but it IS a
    // second place the mapping lives, so change both together.
    //
    // `server-only` marks a file that must never reach the browser. Next.js provides
    // the package itself, so it is not installed, and Vite cannot find it. This is
    // the empty file that Next.js uses on the server.
    alias: { '@': webRoot, 'server-only': 'next/dist/compiled/server-only/empty.js' },
  },

  test: {
    // jsdom, not the default `node`: rendering a component touches document,
    // window and the DOM APIs, none of which exist in the node environment.
    // Without it every render() throws "document is not defined".
    environment: 'jsdom',
    // Registers the jest-dom matchers and the between-test DOM cleanup. See
    // vitest.setup.ts for why cleanup is explicit here.
    setupFiles: ['./vitest.setup.ts'],
    // `globals` stays false (the default). The existing tests import describe /
    // it / expect from 'vitest' explicitly and that is worth keeping: it is what
    // makes a test file's dependencies visible, and it keeps ESLint's
    // no-undef honest. The cost is that Testing Library's automatic cleanup
    // does not self-register, which vitest.setup.ts handles.
    globals: false,

    // `extends: true`: a Vitest 4 project does not inherit the settings above without it.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['**/*.test.{ts,tsx}'],
          exclude: [...configDefaults.exclude, '**/*.integration.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: { name: 'integration', include: ['**/*.integration.test.{ts,tsx}'] },
      },
    ],

    // Measured by `pnpm test:unit` only: integration tests must not hide a missing unit test.
    coverage: {
      provider: 'v8',
      // Without this, Vitest counts only the files that a test imports.
      include: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
      exclude: [
        // Generated.
        '.next/**',
        '**/*.d.ts',
        // The tests themselves.
        '**/*.test.{ts,tsx}',
        'e2e/**',
        // Settings of development tools. next.config.ts is not here: it decides how the site is built.
        '{eslint,playwright,postcss,tailwind}.config.{ts,mjs}',
      ],
      // The report matters most when a test failed.
      reportOnFailure: true,
      thresholds: {
        ...LIMIT,
        ...Object.fromEntries(CRITICAL.map((pattern) => [pattern, CRITICAL_LIMIT])),
      },
    },
  },
});

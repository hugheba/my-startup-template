import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import appStructure from '@my-startup-template/eslint-config/app-structure';
import reactLibConfig from '@my-startup-template/eslint-config/react-lib';
import nextPlugin from '@next/eslint-plugin-next';

/**
 * Root ESLint config for the lefthook pre-commit hook.
 *
 * ESLint 9 flat config does NOT cascade per-directory — when invoked from the
 * repo root (as the hook does), only this file is consulted. To match the
 * coverage of `pnpm -F web lint` and `pnpm -F @my-startup-template/ui lint`,
 * we apply react-lib globally, and the Next-specific and structure rules scoped to
 * each Next.js app in apps/.
 *
 * Individual workspace `eslint.config.mjs` files still exist — they're used by
 * the per-workspace `lint` script (run from inside the workspace dir).
 */
const apps = globSync('apps/*/package.json', { cwd: import.meta.dirname })
  .filter(
    (file) => JSON.parse(readFileSync(join(import.meta.dirname, file), 'utf8')).dependencies?.next,
  )
  .map(dirname);

export default [
  // Written by `pnpm bmad:init`, not by us. Prettier and markdownlint skip these files too.
  { ignores: ['**/skills/{bmad,bmod-}*/**'] },
  ...reactLibConfig,
  ...apps.flatMap((app) => [
    {
      files: [`${app}/**/*.{ts,tsx,js,jsx}`],
      plugins: { '@next/next': nextPlugin },
      rules: {
        ...nextPlugin.configs.recommended.rules,
        ...nextPlugin.configs['core-web-vitals'].rules,
      },
    },
    ...appStructure(join(import.meta.dirname, app)),
  ]),
];

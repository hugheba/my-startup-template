import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';

import appStructure from './app-structure.js';
import next from './next.js';

// A small app on disk: the rules look at real folders and at real imported files.
const app = realpathSync(mkdtempSync(join(tmpdir(), 'app-structure-')));
after(() => rmSync(app, { recursive: true }));

const files = {
  'package.json': '{}',
  'tsconfig.json': JSON.stringify({
    compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', paths: { '@/*': ['./*'] } },
  }),
  'proxy.ts': 'export const proxy = 1;',
  'app/layout.tsx': 'export const layout = 1;',
  'components/ui/button.tsx': 'export const Button = 1;',
  'lib/utils.ts': 'export const cn = 1;',
  'lib/database.ts': "import 'server-only';\n\nexport const database = 1;",
  'features/orders/queries.ts': "import 'server-only';\n\nexport const getOrders = 1;",
  'features/orders/actions.ts': "'use server';\n\nexport async function order() {}",
  'features/orders/components/list.tsx': 'export const List = 1;',
  'features/users/validation.ts': 'export const validate = 1;',
};
for (const [path, text] of Object.entries(files)) {
  mkdirSync(dirname(join(app, path)), { recursive: true });
  writeFileSync(join(app, path), text);
}

const eslint = new ESLint({
  cwd: app,
  overrideConfigFile: true,
  overrideConfig: [...next, ...appStructure(app)],
});

/** The errors for one file, without the rules that this file does not test. */
async function errors(path, code, linter = eslint, root = app) {
  const [result] = await linter.lintText(code, { filePath: join(root, path) });
  return result.messages
    .filter(
      ({ fatal, ruleId }) => fatal || /^(import|structure)\/no|file-names|syntax/.test(ruleId),
    )
    .map(({ ruleId, severity, message }) => {
      assert.equal(severity, 2, `${ruleId} must be an error, not a warning`);
      return `${ruleId}: ${message}`;
    });
}

const good = (path, code) =>
  it(`accepts ${path}: ${code.replaceAll('\n', ' ')}`, async () =>
    assert.deepEqual(await errors(path, code), []));

const bad = (path, code, ...expected) =>
  it(`rejects ${path}: ${code.replaceAll('\n', ' ')}`, async () => {
    const found = await errors(path, code);
    assert.equal(found.length, expected.length, found.join('\n') || 'no error');
    expected.forEach((pattern, index) => assert.match(found[index], pattern));
  });

/** Each form in which one file can use another. */
const forms = (path) => [
  `import { a } from '${path}';\na();`,
  `import '${path}';`,
  `import type { A } from '${path}';\nexport type B = A;`,
  `export { a } from '${path}';`,
  `export * from '${path}';`,
  `export const load = () => import('${path}');`,
];

describe('imports go one way: shared code, then features, then app', () => {
  const shared = /no-restricted-paths: .*Shared code must not import .*Pass the value in/;
  for (const path of ['@/features/users/validation', '../features/users/validation']) {
    for (const code of forms(path)) bad('lib/new.ts', code, shared);
  }
  for (const code of forms('@/app/layout')) bad('components/new.tsx', code, shared);
  bad('components/ui/new.tsx', "import '../../features/users/validation';", shared);

  const feature = /no-restricted-paths: .*A feature must not import from app\/.*Move the code/;
  for (const path of ['@/app/layout', '../../app/layout']) {
    for (const code of forms(path)) bad('features/users/new.ts', code, feature);
  }

  const root = /no-restricted-paths: .*must not import the files in the root.*lib\//;
  bad('lib/new.ts', "import '../proxy';", root);
  bad('features/users/new.ts', "import '@/proxy';", root);

  good('app/page.tsx', "import '@/features/users/validation';\nimport '../lib/utils';");
  good('proxy.ts', "import '@/features/users/validation';\nimport './lib/utils';");
  good('features/users/new.ts', "import '@/lib/utils';\nimport '@/components/ui/button';");
  good('features/users/new.ts', "import 'react';\nimport './validation';");
  good('components/new.tsx', "import '@/lib/utils';\nimport './ui/button';");
});

describe('a feature does not import another feature', () => {
  const cross =
    /no-restricted-paths: .*"users" must not import another feature.*in a page in app\//;
  for (const path of ['@/features/orders/components/list', '../orders/components/list']) {
    for (const code of forms(path)) bad('features/users/new.ts', code, cross);
  }
  good('features/users/new.ts', "import '@/features/users/validation';");

  it('covers a new feature folder without a change to the rules', async () => {
    mkdirSync(join(app, 'features/billing'));
    const linter = new ESLint({
      cwd: app,
      overrideConfigFile: true,
      overrideConfig: [...next, ...appStructure(app)],
    });
    const found = await errors('features/billing/a.ts', "import '../users/validation';", linter);
    assert.match(found.join(), /"billing" must not import another feature/);
  });
});

describe('no import hides from the rules', () => {
  bad('lib/new.ts', 'export const load = () => import(`@/app/layout`);', /plain text in quotes/);
  bad('lib/new.ts', 'export const load = (a: string) => import(a);', /plain text in quotes/);
  bad('lib/new.ts', "export type A = import('@/app/layout').A;", /Write `import type/);
  // The two files with a rule of their own keep these rules.
  const load = 'export const load = (a: string) => import(a);';
  bad('features/users/queries.ts', `import 'server-only';\n${load}`, /plain text in quotes/);
  bad('features/users/actions.ts', `'use server';\n${load}`, /plain text in quotes/);
});

describe('server code stays out of browser code', () => {
  const server = /no-server-code-in-client: .*runs only on the server.*pass it as a prop/;
  const paths = ['@/features/orders/queries', '../queries', '@/lib/database', 'next/headers'];
  for (const path of [...paths, 'server-only', 'node:fs', 'fs']) {
    for (const code of forms(path)) {
      const client = `'use client';\n${code}`;
      if (code.startsWith('import type')) good('features/orders/components/new.tsx', client);
      else bad('features/orders/components/new.tsx', client, server);
    }
  }
  good(
    'features/orders/components/new.tsx',
    "'use client';\nimport { type A } from '../queries';\nexport type B = A;",
  );
  good(
    'features/orders/components/new.tsx',
    "'use client';\nimport 'react';\nimport { order } from '../actions';\nimport { cn } from '@/lib/utils';\norder(cn);",
  );
  good('features/orders/components/new.tsx', "import '../queries';\nimport 'next/headers';");

  bad('features/users/queries.ts', 'export const a = 1;', /Add `import 'server-only';`/);
  good('features/users/queries.ts', "import 'server-only';");
  bad(
    'features/users/actions.ts',
    'export async function a() {}',
    /Add 'use server'; as the first/,
  );
  bad(
    'features/users/actions.ts',
    "export async function a() {\n  'use server';\n}",
    /Add 'use server'; as the first/,
  );
  good('features/users/actions.ts', "'use server';");
});

describe('file names', () => {
  const kebab = (name) => new RegExp(`file-names: Rename "${name}" to kebab-case`);
  bad('components/UserMenu.tsx', '', kebab('UserMenu.tsx'));
  bad('lib/user_menu.ts', '', kebab('user_menu.ts'));
  bad('lib/useMenu.integration.test.ts', '', kebab('useMenu.integration.test.ts'));
  bad('features/userProfile/queries.test.ts', '', kebab('userProfile'));
  bad('app/userProfile/page.tsx', '', kebab('userProfile'));
  bad('app/user-menu.tsx', '', /file-names: app\/ holds only .*Move "user-menu.tsx" to features/);
  bad('app/_components/menu.tsx', '', /file-names: app\/ holds only/);
  bad('features/menu.ts', '', /file-names: Move "menu.ts" into a folder of one feature/);

  for (const path of [
    'components/user-menu.tsx',
    'features/users/components/user-menu.integration.test.tsx',
    'instrumentation-client.ts',
    'next.config.ts',
    'app/page.tsx',
    'app/global-error.test.tsx',
    'app/opengraph-image2.tsx',
    'app/(marketing)/@modal/(..)photo/[photoId]/page.tsx',
    'app/docs/[[...slug]]/route.ts',
  ]) {
    good(path, '');
  }
});

describe('the rules are on in apps/web', () => {
  const repository = fileURLToPath(new URL('../../../', import.meta.url));
  // `pnpm lint` starts in apps/web, and the commit hook in the root of the repository.
  for (const cwd of [join(repository, 'apps/web'), repository]) {
    it(`from ${cwd === repository ? 'the root' : 'apps/web'}`, async () => {
      const linter = new ESLint({ cwd });
      const web = join(repository, 'apps/web');
      const [first, ...rest] = await errors('lib/new.ts', "import '@/app/layout';", linter, web);
      assert.match(first, /Shared code must not import/);
      assert.deepEqual(rest, []);
      assert.match((await errors('lib/New.ts', '', linter, web)).join(), /kebab-case/);
    });
  }
});

import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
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

const tsconfig = (alias) =>
  JSON.stringify({
    compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', paths: { '@/*': [alias] } },
  });
const files = {
  'package.json': '{}',
  'tsconfig.json': tsconfig('./*'),
  'proxy.ts': 'export const proxy = 1;',
  'app/layout.tsx': 'export const layout = 1;',
  'app/globals.css': '',
  'components/ui/button.tsx': 'export const Button = 1;',
  'lib/utils.ts': 'export const cn = 1;',
  'lib/database.ts': "import 'server-only';\n\nexport const database = 1;",
  'features/orders/queries.ts': "import 'server-only';\n\nexport const getOrders = 1;",
  'features/orders/actions.ts': "'use server';\n\nexport async function order() {}",
  'features/orders/components/list.tsx': 'export const List = 1;',
  'features/users/validation.ts': 'export const validate = 1;',
};
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
for (const [path, text] of Object.entries(files)) write(app, path, text);

const linterFor = (root) =>
  new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [...next, ...appStructure(root)],
  });
const eslint = linterFor(app);

/** The errors for one file, without the rules that this file does not test. */
async function errors(path, code, linter = eslint, root = app) {
  const [result] = await linter.lintText(code, { filePath: join(root, path) });
  return result.messages
    .filter(
      ({ fatal, ruleId }) =>
        fatal || /^(import|structure)\/no|file-names|syntax|no-require/.test(ruleId),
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

  // TypeScript does not find a stylesheet, but Next.js imports it.
  bad('components/new.tsx', "import '@/app/globals.css';", shared);
  bad('features/users/new.ts', "import '../../app/globals.css';", feature);
  good('app/new/page.tsx', "import '../globals.css';");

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
    const code = "import '../users/validation';";
    const found = await errors('features/billing/a.ts', code, linterFor(app));
    assert.match(found.join(), /"billing" must not import another feature/);
  });
});

describe('no import hides from the rules', () => {
  bad('lib/new.ts', 'export const load = () => import(`@/app/layout`);', /plain text in quotes/);
  bad('lib/new.ts', 'export const load = (a: string) => import(a);', /plain text in quotes/);
  bad('lib/new.ts', "export type A = import('@/app/layout').A;", /Write `import type/);
  // The base rules reject every require(), so the import rules do not need to read it.
  bad('components/new.jsx', "'use client';\nrequire('server-only');", /no-require-imports/);
  bad('lib/new.cjs', 'module.exports = (name) => require(name);', /no-require-imports/);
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

  // Next.js runs this file in the browser, and it has no 'use client'.
  for (const path of ['@/lib/database', 'next/headers', 'node:fs']) {
    bad('instrumentation-client.ts', `import '${path}';`, server);
  }
  good('instrumentation-client.integration.test.ts', "import 'node:fs';");

  // The compiler removes an import of types, and the protection with it.
  const missing = /Add `import 'server-only';`/;
  bad('features/users/queries.ts', "import { type A } from 'server-only';", missing);
  const empty = /empty named import/;
  bad('features/users/queries.ts', "import type {} from 'server-only';", missing, empty);
  bad('features/users/queries.ts', "import {} from 'server-only';", empty);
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
  bad('app/feed.XML/route.ts', '', kebab('feed.XML'));
  bad('app/user-menu.tsx', '', /file-names: app\/ holds only .*Move "user-menu.tsx" to features/);
  bad('app/page2.tsx', '', /file-names: app\/ holds only/);
  bad('app/page.helpers.tsx', '', /file-names: app\/ holds only/);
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
    'app/page.integration.test.tsx',
    'app/%5Fhealth/route.ts',
    'app/(marketing)/@modal/(..)photo/[photoId]/page.tsx',
    'app/docs/[[...slug]]/route.ts',
    'app/feed.xml/route.ts',
    'app/.well-known/security.txt/route.ts',
    'app/@modal/(.)[photoId]/page.tsx',
  ]) {
    good(path, '');
  }
});

describe('an app with a src folder, beside a second app', () => {
  const web = join(app, 'monorepo/apps/web');
  for (const [path, text] of Object.entries(files)) {
    const inSrc = /^(app|components|features|lib|proxy)\b/.test(path);
    write(web, inSrc ? `src/${path}` : path, path === 'tsconfig.json' ? tsconfig('./src/*') : text);
    write(join(web, '../admin'), path, text);
  }
  write(web, 'next.config.ts', '');
  write(web, 'lib/old.ts', '');
  const linter = linterFor(web);
  const check = (path, code, expected) =>
    it(`${expected ? 'rejects' : 'accepts'} ${path}: ${code.replaceAll('\n', ' ')}`, async () => {
      const found = await errors(path, code, linter, web);
      assert.equal(found.length, expected ? 1 : 0, found.join('\n') || 'no error');
      if (expected) assert.match(found[0], expected);
    });

  check('src/lib/new.ts', "import '@/app/layout';", /Shared code must not import/);
  check('src/lib/new.ts', "import '../proxy';", /files in the root of the app/);
  check('src/lib/new.ts', "import '../../next.config';", /files in the root of the app/);
  check('src/features/users/new.ts', "import '@/features/orders/queries';", /another feature/);
  check('src/features/users/queries.ts', '', /Add `import 'server-only';`/);
  check('src/instrumentation-client.ts', "import 'next/headers';", /runs only on the server/);
  check('src/features/users/instrumentation-client.ts', "import 'node:fs';");
  check('instrumentation-client.ts', "import 'node:fs';", /runs only on the server/);
  // Next.js permits folders beside src/ too.
  check('lib/old.ts', "import '../src/app/layout';", /Shared code must not import/);
  check('lib/old.ts', "import '../src/lib/utils';");
  check('src/app/[orderId]/page.tsx', "import '@/features/orders/queries';");
  check('src/app/menu.tsx', '', /app\/ holds only/);
  check('e2e/BadName.e2e.ts', '', /kebab-case/);
  check('e2e/orders.e2e.ts', '');

  const other = /must not import another app.*packages\//;
  check('src/lib/new.ts', "import '../../../admin/lib/utils';", other);
  check('src/app/page.tsx', "import '../../../admin/features/users/validation';", other);
  check('next.config.ts', "import '../admin/lib/utils';", other);
  check('next.config.ts', "import './src/lib/utils';");
});

it('accepts an app that has only pages', async () => {
  const small = join(app, 'small/apps/web');
  for (const path of ['tsconfig.json', 'app/layout.tsx']) write(small, path, files[path]);
  assert.deepEqual(await errors('app/page.tsx', "import './layout';", linterFor(small), small), []);
});

const repository = fileURLToPath(new URL('../../../', import.meta.url));

describe('the config in the root of the repository', () => {
  const copy = (name) => {
    const root = join(app, name);
    write(root, 'package.json', '{}');
    cpSync(join(repository, 'eslint.config.mjs'), join(root, 'eslint.config.mjs'));
    symlinkSync(join(repository, 'node_modules'), join(root, 'node_modules'));
    return root;
  };

  it('has the rules for each Next.js app, also without a next.config file', async () => {
    const root = copy('two-apps');
    const admin = join(root, 'apps/admin');
    for (const [path, text] of Object.entries(files)) write(admin, path, text);
    write(admin, 'package.json', '{"dependencies":{"next":"1.0.0"}}');
    write(root, 'apps/worker/package.json', '{}');
    const linter = new ESLint({ cwd: root });
    const found = await errors('lib/new.ts', "import '@/app/layout';", linter, admin);
    assert.match(found.join(), /Shared code must not import/);
    assert.deepEqual(await errors('New.ts', '', linter, join(root, 'apps/worker')), []);
  });

  it('works without a Next.js app', async () => {
    const root = copy('no-app');
    assert.deepEqual(await errors('new.ts', '', new ESLint({ cwd: root }), root), []);
  });
});

describe('the rules are on in apps/web', () => {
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

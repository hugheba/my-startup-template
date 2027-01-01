import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import importPlugin from 'eslint-plugin-import';

import { resolve } from './typescript-resolver.js';

/* The structure of a Next.js app, as errors. AGENTS.md, "Structure of apps/web", has the rules
 * for people. Each message says how to correct the problem, because an agent reads it. */

const SOURCE = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}';
/** Top-level folders that hold no shared code. Every other one is shared code. */
const NOT_SHARED = ['app', 'features', 'e2e', 'public', 'node_modules'];

/** The file names that Next.js gives a meaning in app/, and their tests. Some images have a number. */
const ROUTE_FILE =
  /^(page|layout|template|loading|error|global-error|not-found|global-not-found|forbidden|unauthorized|default|route|sitemap|robots|manifest|(icon|apple-icon|opengraph-image|twitter-image)\d*)(\.(integration\.)?test)?\.[a-z]+$/;
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** (group), [param], [...param], @slot, _private, %5F (a real underscore in the address) and
 * (.)intercepted, around a kebab-case name. The name is the address, so it can have dots: feed.xml. */
const ROUTE_FOLDER =
  /^((\(\.{1,3}\))*(\[{1,2}(\.\.\.)?[\w-]+\]{1,2}|(@|_|%5F)?\.?[a-z0-9]+([-.][a-z0-9]+)*)|\([a-z0-9]+(-[a-z0-9]+)*\))$/;

const folders = (path) =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);

/** One zone for each folder that exists, so a new feature has its rules without a change here. */
function zones(appRoot, sourceRoot) {
  const topLevel = folders(sourceRoot);
  const features = topLevel.includes('features') ? folders(join(sourceRoot, 'features')) : [];
  const isShared = (name) => !NOT_SHARED.includes(name);
  const shared = topLevel.filter(isShared);
  if (sourceRoot !== appRoot) {
    // An app with src/ can have folders beside it too.
    const beside = folders(appRoot).filter((name) => name !== 'src' && isShared(name));
    shared.push(...beside.map((name) => join(appRoot, name)));
  }

  return [
    {
      target: shared,
      from: ['app', 'features'],
      message:
        'Shared code must not import from app/ or features/. Pass the value in as an argument or a prop, or move this file into the feature that uses it.',
    },
    {
      target: 'features',
      from: 'app',
      message:
        'A feature must not import from app/. Move the code that both need into the feature, and import it from app/.',
    },
    {
      // The files beside app/ (proxy.ts, next.config.ts) may import everything, like app/.
      target: [...shared, 'features'],
      from: [...new Set([sourceRoot, appRoot])].map((root) => join(root, '*.*')),
      message:
        'Features and shared code must not import the files in the root of the app. Move the code that both need to lib/.',
    },
    ...(basename(dirname(appRoot)) === 'apps'
      ? [
          {
            target: appRoot,
            from: dirname(appRoot),
            except: [`./${basename(appRoot)}`],
            message:
              'An app must not import another app. Move the code that both need to a package in packages/.',
          },
        ]
      : []),
    ...features.map((name) => ({
      target: `features/${name}`,
      from: 'features',
      except: [`./${name}`],
      message: `The feature "${name}" must not import another feature. Use both features in a page in app/, or move the code that both need to lib/ or components/.`,
    })),
  ];
}

const fileNames = {
  meta: {
    type: 'problem',
    schema: [{ type: 'string' }],
    messages: {
      kebab:
        'Rename "{{name}}" to kebab-case: small letters and digits, with a hyphen between words. Example: user-menu.tsx.',
      route:
        'app/ holds only the files that Next.js names, such as page.tsx and layout.tsx. Move "{{name}}" to features/<name>/ if one feature uses it, or to components/ or lib/.',
      feature: 'Move "{{name}}" into a folder of one feature: features/<name>/{{name}}.',
    },
  },
  create: (context) => ({
    Program(node) {
      const path = relative(context.options[0], context.filename)
        .split(sep)
        .filter((part) => part !== '..'); // e2e/ is beside src/
      const name = path.pop();
      const report = (messageId, wrong) =>
        context.report({ node, loc: { line: 1, column: 0 }, messageId, data: { name: wrong } });

      const inApp = path[0] === 'app';
      const wrongFolder = path.find((folder) => !(inApp ? ROUTE_FOLDER : KEBAB).test(folder));
      if (wrongFolder) report('kebab', wrongFolder);

      // `user-menu.integration.test.tsx` has the parts user-menu, integration, test and tsx.
      const parts = name.split('.');
      if (!parts.every((part) => KEBAB.test(part))) report('kebab', name);
      else if (inApp && !ROUTE_FILE.test(name)) report('route', name);
      else if (path.length === 1 && path[0] === 'features') report('feature', name);
    },
  }),
};

const SERVER_PACKAGE = /^(server-only|next\/(headers|cache|server))$/;
/** Next.js runs this file, in the root or in src/, in the browser without 'use client'. */
const BROWSER_ENTRY = /^(src[\\/])?instrumentation-client\.[jt]sx?$/;
const MARKED_SERVER_ONLY = /^import ['"]server-only['"]/m;

const typesOnly = (node) =>
  node.importKind === 'type' ||
  node.exportKind === 'type' ||
  (node.specifiers?.length > 0 &&
    node.specifiers.every(({ importKind, exportKind }) => (importKind ?? exportKind) === 'type'));

const noServerCodeInClient = {
  meta: {
    type: 'problem',
    schema: [{ type: 'string' }],
    messages: {
      server:
        '"{{source}}" runs only on the server, and this file runs in the browser. Read the data in a server component and pass it as a prop, or call a server action from actions.ts.',
    },
  },
  create(context) {
    const isClient =
      BROWSER_ENTRY.test(relative(dirname(context.options[0]), context.filename)) ||
      context.sourceCode.ast.body.some((node) => node.directive === 'use client');
    if (!isClient) return {};

    function check(node) {
      const source = node.source?.value;
      if (typeof source !== 'string' || typesOnly(node)) return;

      const { path } = resolve(source, context.filename, { tsconfig: context.options[0] });
      const isServerCode =
        SERVER_PACKAGE.test(source) ||
        isBuiltin(source) ||
        (path &&
          !path.includes('/node_modules/') &&
          MARKED_SERVER_ONLY.test(readFileSync(path, 'utf8')));
      if (isServerCode) context.report({ node, messageId: 'server', data: { source } });
    }

    return {
      ImportDeclaration: check,
      ImportExpression: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
    };
  },
};

/** Forms of import that import/no-restricted-paths does not read. The base rules reject require(). */
const HIDDEN_IMPORTS = [
  {
    selector: 'ImportExpression[source.type!="Literal"]',
    message:
      "The import rules cannot read this path. Write it as plain text in quotes: import('@/lib/name').",
  },
  {
    selector: 'TSImportType',
    message:
      "The import rules cannot read this form. Write `import type { Name } from '…'` at the top of the file.",
  },
];

/**
 * @param {string} appRoot the absolute path of the app: the folder that holds tsconfig.json
 * @returns {import("eslint").Linter.Config[]}
 */
export default function appStructure(appRoot) {
  const tsconfig = join(appRoot, 'tsconfig.json');
  // Like Next.js: src/app counts only when there is no app/ in the root.
  const inSrc = !existsSync(join(appRoot, 'app')) && existsSync(join(appRoot, 'src/app'));
  const sourceRoot = inSrc ? join(appRoot, 'src') : appRoot;

  return [
    {
      // `basePath` keeps these rules correct from the root of the repository too (the commit hook).
      basePath: appRoot,
      files: [SOURCE],
      plugins: {
        import: importPlugin,
        structure: {
          rules: { 'file-names': fileNames, 'no-server-code-in-client': noServerCodeInClient },
        },
      },
      settings: {
        'import/resolver': {
          [fileURLToPath(import.meta.resolve('./typescript-resolver.js'))]: { tsconfig },
        },
      },
      rules: {
        'import/no-restricted-paths': [
          'error',
          { basePath: sourceRoot, zones: zones(appRoot, sourceRoot) },
        ],
        // The compiler removes `import {} from 'server-only'`, and the protection with it.
        'import/no-empty-named-blocks': 'error',
        'structure/file-names': ['error', sourceRoot],
        'structure/no-server-code-in-client': ['error', tsconfig],
        'no-restricted-syntax': ['error', ...HIDDEN_IMPORTS],
      },
    },
    {
      basePath: sourceRoot,
      files: ['features/*/queries.ts'],
      rules: {
        'no-restricted-syntax': [
          'error',
          ...HIDDEN_IMPORTS,
          {
            // The compiler removes an import of types, so it does not count.
            selector:
              'Program:not(:has(ImportDeclaration[source.value="server-only"][importKind!="type"][specifiers.length=0]))',
            message:
              "Add `import 'server-only';` at the top. Queries read private data, and this line stops the build if browser code imports them.",
          },
        ],
      },
    },
    {
      basePath: sourceRoot,
      files: ['features/*/actions.ts'],
      rules: {
        'no-restricted-syntax': [
          'error',
          ...HIDDEN_IMPORTS,
          {
            selector: 'Program:not(:has(> ExpressionStatement[directive="use server"]))',
            message:
              "Add 'use server'; as the first line. Without it, a client component that imports this file puts the server code in the browser.",
          },
        ],
      },
    },
  ];
}

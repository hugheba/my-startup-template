import { execFileSync } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';
import { join } from 'node:path';

import type { PlopTypes } from '@turbo/gen';

/* `pnpm gen <feature|component|route> --args …`. AGENTS.md, "Structure of apps/web", has the
 * commands. `pnpm verify:generators` proves that the templates still pass every check. */

const WEB = 'apps/web';
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const NAME_RULE =
  'Use kebab-case: small letters and digits, start with a letter, one hyphen between words. Example: order-history.';

const pascal = (name: string) =>
  name.replace(/(^|-)(.)/g, (_match, _hyphen, letter: string) => letter.toUpperCase());
/** order-history -> Order history */
const title = (name: string) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1)}`.replaceAll('-', ' ');

/** The address of a page or route handler, for example app/(shop)/orders/page.tsx -> /orders.
 * An optional catch-all, orders/[[...slug]], answers /orders too. */
const address = (file: string) =>
  file
    .replaceAll('\\', '/')
    .replace(/\.\w+$/, '')
    .replaceAll(/\([^)]*\)\//g, '')
    .replace(/^app(.*)\/(page|route)$|^pages(\/.+?)(\/index)?$/, '$1$3')
    .replace(/\/\[\[[^/]*\]\]$/, '');

export default function generator(plop: PlopTypes.NodePlopAPI): void {
  const root = plop.getDestBasePath();
  // Like Next.js: src/app counts only when there is no app/ in the root.
  const inSrc =
    !existsSync(join(root, WEB, 'app')) && existsSync(join(root, WEB, 'src/app')) ? 'src' : '';
  /** The path from the root of the repository. The browser tests are beside src/, not in it. */
  const place = (path: string) => join(WEB, path.startsWith('e2e/') ? '' : inSrc, path);
  const exists = (path: string) => existsSync(join(root, place(path)));

  /** One `add` action for each `[template, path in apps/web]`, or an error before the first write. */
  function write(files: [string, string][], data: object): PlopTypes.ActionType[] {
    const existing = files.map(([, path]) => path).filter(exists);
    if (existing.length > 0) {
      throw new Error(
        `Nothing was written, because these files already exist in ${WEB}: ${existing.join(', ')}. Use another name.`,
      );
    }
    const paths = files.map(([, path]) => place(path));
    return [
      ...files.map(([template], index) => ({
        type: 'add',
        path: paths[index],
        templateFile: `templates/${template}.hbs`,
        data,
      })),
      // A long name moves the line breaks, so the templates alone cannot be correct for each name.
      () => {
        const prettier = join(root, 'node_modules/prettier/bin/prettier.cjs');
        execFileSync(process.execPath, [prettier, '--write', ...paths], { cwd: root });
        return 'formatted';
      },
    ];
  }

  plop.setGenerator('feature', {
    description: 'features/<name>/: a query, a server action, validation, components and tests',
    prompts: [
      {
        type: 'input',
        name: 'name',
        message: 'Name of the feature?',
        validate: (name: string) => {
          if (!NAME.test(name)) return `"${name}" is not a correct name. ${NAME_RULE}`;
          // `component <name> ui` means components/ui/.
          return name !== 'ui' || '"ui" is the name for components/ui/. Use another name.';
        },
      },
    ],
    actions: (answers) => {
      const { name } = answers as { name: string };
      const folder = `features/${name}`;
      return write(
        [
          ['feature/validation.ts', `${folder}/validation.ts`],
          ['feature/validation.test.ts', `${folder}/validation.test.ts`],
          ['feature/queries.ts', `${folder}/queries.ts`],
          ['feature/queries.test.ts', `${folder}/queries.test.ts`],
          ['feature/actions.ts', `${folder}/actions.ts`],
          ['feature/actions.test.ts', `${folder}/actions.test.ts`],
          ['feature/form.tsx', `${folder}/components/${name}-form.tsx`],
          ['feature/form.test.tsx', `${folder}/components/${name}-form.test.tsx`],
          ['feature/panel.tsx', `${folder}/components/${name}-panel.tsx`],
          ['feature/panel.test.tsx', `${folder}/components/${name}-panel.test.tsx`],
          ['feature/integration.test.tsx', `${folder}/${name}.integration.test.tsx`],
        ],
        { pascal: pascal(name), title: title(name) },
      );
    },
  });

  plop.setGenerator('component', {
    description: 'A component and its test, in a feature or in components/ui/',
    prompts: [
      {
        type: 'input',
        name: 'name',
        message: 'Name of the component?',
        validate: (name: string) =>
          NAME.test(name) || `"${name}" is not a correct name. ${NAME_RULE}`,
      },
      {
        type: 'input',
        name: 'place',
        message: 'Name of the feature that uses it, or "ui" for a basic component?',
        validate: (place: string) =>
          place === 'ui' ||
          (NAME.test(place) && exists(`features/${place}`)) ||
          `There is no feature "${place}". Use "ui", or make the feature first: pnpm gen feature --args <name>`,
      },
    ],
    actions: (answers) => {
      const { name, place } = answers as { name: string; place: string };
      const folder = place === 'ui' ? 'components/ui' : `features/${place}/components`;
      return write(
        [
          ['component/component.tsx', `${folder}/${name}.tsx`],
          ['component/component.test.tsx', `${folder}/${name}.test.tsx`],
        ],
        { pascal: pascal(name) },
      );
    },
  });

  plop.setGenerator('route', {
    description: 'A page in app/ that shows a feature, with a unit and a browser test',
    prompts: [
      {
        type: 'input',
        name: 'route',
        message: 'Path of the page, without the first slash?',
        validate: (route: string) => {
          if (!route.split('/').every((part) => NAME.test(part))) {
            return `"${route}" is not a correct path. For each part between slashes: ${NAME_RULE}`;
          }
          // Next.js stops the build if two files have the same address.
          const taken = globSync('{app/**/{page,route},pages/**/*}.{tsx,ts,jsx,js}', {
            cwd: join(root, WEB, inSrc),
          }).find((file) => address(file) === `/${route}`);
          return !taken || `${taken} already answers /${route}. Use another path.`;
        },
      },
      {
        type: 'input',
        name: 'feature',
        message: 'Name of the feature that the page shows?',
        validate: (feature: string) =>
          (NAME.test(feature) && exists(`features/${feature}/components/${feature}-panel.tsx`)) ||
          `There is no features/${feature}/components/${feature}-panel.tsx. Make the feature first: pnpm gen feature --args <name>`,
      },
    ],
    actions: (answers) => {
      const { route, feature } = answers as { route: string; feature: string };
      return write(
        [
          ['route/page.tsx', `app/${route}/page.tsx`],
          ['route/page.test.tsx', `app/${route}/page.test.tsx`],
          ['route/route.e2e.ts', `e2e/${route.replaceAll('/', '-')}.e2e.ts`],
        ],
        { pascal: pascal(feature), title: title(route.split('/').at(-1) ?? route) },
      );
    },
  });
}

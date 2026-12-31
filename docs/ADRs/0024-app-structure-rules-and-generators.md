# ADR-0024: Structure of the app, as lint rules and generators

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

The repository had firm rules for versions, secrets and tests, but almost none for the code in `apps/web`. Next.js has no opinion about it. Each developer and each agent guessed where a file goes, and `packages/ui` and `components/ui` were both described as the place for shared components.

An instruction in a document is not a guarantee. The sources in [the research notes](../agent-structure-research.md) agree on one point: let code do the work that code can do, and let a check find the mistake.

## Decision

**Folders by feature, and imports in one direction:** shared code, then `features/`, then `app/`. A feature does not import another feature. [`AGENTS.md`](../../AGENTS.md#structure-of-appsweb) has the table. There is no `src` folder, because the app had none and a move has no benefit. A project that has `src/app` can copy the rules and the generators without a change. Only `scripts/verify-generators.mjs` needs new paths there, because it reads the folders of `apps/web`. An app does not import another app in `apps/`.

**`packages/` is for a second app.** Until there is one, a package only adds a boundary that nobody needs. Basic components are in `components/ui`, where shadcn/ui writes them.

**ESLint enforces it, with errors.** `import/no-restricted-paths` was already installed. The zones come from the folders on the disk, so a new feature has its rules at once. Three small rules of our own cover what no installed rule does: file names, server code in browser code, and forms of import that the first rule cannot read. TypeScript finds the imported file, so the `@/` alias has no new second home.

**Generators make the standard parts.** `pnpm gen` makes a feature, a component or a page, with tests. The CI check `Generator templates` runs each one in a temporary copy and then every check.

### Where the present code belongs

- **The consent banner, the footer and `lib/analytics.ts` stay.** The root layout, the error page and the privacy page use them, on every page. They are parts of the site, not one feature. So the `CRITICAL` coverage paths do not change.
- **One test moved.** The integration test of analytics imports `instrumentation-client.ts`, a file in the root of the app, and `components/` may not do that. It is now beside that file.

### Alternatives considered

- **`turbo gen`.** It reads the same templates, but it does not use the installed package. It downloads `@turbo/gen` with `pnpm dlx` and lets esbuild run its install script, which this repository denies. `pnpm gen` starts the installed package, from the lockfile.
- **`eslint-plugin-boundaries`, `eslint-plugin-check-file`, `eslint-import-resolver-typescript`.** Three new packages for approximately 200 lines. Look at them again if our rules grow.
- **A package for each feature.** A stronger boundary, but each feature then needs its own manifest and configuration.

## Consequences

`@turbo/gen` must have the exact version of `turbo`. The check fails if it does not, and Dependabot updates them together.

A lint rule sees an import, not what the code does. These gaps stay:

- **A browser file that imports server code through a second file.** ESLint reads one import at a time. `server-only` stops the Next.js build in that case, if the server file has that line. `queries.ts` must have it.
- **A path that is not plain text**, for example `import(name)`. The rules reject the form, because they cannot read it.
- **Two features that depend on each other through data**, for example the same database table.
- **The generators know one app, `apps/web`.** There is no second app to test a choice with.
- **Two generators that run at the same moment with the same name** can write the same files. A generator looks for existing files before the first write, not during it.
- **A folder that is a symbolic link.** The generators follow it, like every other tool.

`Generator templates` builds the app and runs the browser tests one more time, so each pull request uses a few more minutes of CI. It blocks a merge only after someone adds it to branch protection ([repository setup, §6](../repository-setup.md#6-branch-protection-on-main)).

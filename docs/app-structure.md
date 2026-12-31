# Structure of apps/web

There is no `src` folder here; the rules and the generators also accept one. **Make new code with a generator**, then change it. Each one writes the tests too, and the result passes every check:

```bash
pnpm gen feature --args order-history               # features/order-history/
pnpm gen component --args order-list order-history  # a component in that feature
pnpm gen component --args badge ui                  # components/ui/badge.tsx
pnpm gen route --args account/orders order-history  # app/account/orders/page.tsx, shows the feature
```

| Folder             | What it holds                                                                        | May import               |
| ------------------ | ------------------------------------------------------------------------------------ | ------------------------ |
| `app/`             | Only the files that Next.js names (pages, layouts, routes) and their tests           | features and shared code |
| `features/<name>/` | Components, `actions.ts`, `queries.ts`, `validation.ts` and the tests of one feature | shared code              |
| `components/ui/`   | Basic components, for example a button. shadcn/ui writes here                        | shared code              |
| `components/`      | Parts of the whole site, for example the footer and the analytics banner             | shared code              |
| `lib/`             | Code that is not part of one feature                                                 | shared code              |

- **Two features need the same code?** Move it to `lib/` or `components/`, or use both features in one page. A feature never imports another feature.
- **File and folder names use kebab-case**, except names that Next.js requires, such as `[orderId]`.
- **`queries.ts` starts with `import 'server-only'`, and `actions.ts` with `'use server'`.** Anyone can call a server action: check the input and the permissions in it.
- **ESLint enforces the imports and the names**, and each message says how to correct the problem ([`app-structure.js`](../packages/config/eslint/app-structure.js)). Correct the code. Do not disable the rule.
- **A second app** needs its own `eslint.config.mjs`. The commit hook finds each Next.js app in `apps/`. The generators write only to `apps/web`: change `WEB` in `turbo/generators/config.ts` if you need them for the new app.
- **`features/example/` shows the pattern.** To remove it: `rm -r apps/web/features/example apps/web/app/example apps/web/e2e/example*.e2e.ts`.
- **After a change in `turbo/generators/`, run `pnpm verify:generators`.** Use `pnpm gen`, not `turbo gen`, which downloads the generator again. Why it is like this: [ADR-0024](ADRs/0024-app-structure-rules-and-generators.md).

## Adding shadcn components

From `apps/web/`:

```bash
pnpm dlx shadcn@latest add <component>
```

This writes into `apps/web/components/ui/`. The seed components (`button`, `card`) prove the wiring; replace or extend as the design system grows.

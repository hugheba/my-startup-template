# Set up a project from this template

## Step 1 — Initialize BMAD

Run, once, from the repo root:

```bash
pnpm bmad:init
```

This runs BMAD's [headless install](https://docs.bmad-method.org/start/install-bmad/) with the template's chosen defaults:

- **Tools:** `claude-code` (writes skills into `.claude/skills/`, and their versions into `skills-lock.json`)
- **Modules:** `method` (BMad Method: analyst, PM, product owner, UX, architect and developer agents), `toolsmith` (makes and tests your own skills), `creative` (creative direction for talks, stories and decks), `tea` (Test Architect)
- **Output:** `docs/bmad-output/` (PRDs, architecture docs, stories, etc. — alongside `docs/superpowers/`). Set in `_bmad/custom/config.toml`

`package.json` pins the installer and each module to a release. To update, change the versions there together.

Need a different IDE or module set? Run the interactive installer in a normal terminal. It does not start inside a coding agent, and it installs the newest modules, not the pinned ones:

```bash
pnpm bmad:init:interactive
```

After the install, run `/bmad setup` in your coding agent. It needs `uv`, asks a few questions and writes `_bmad/`. The defaults are correct for this template. Then commit the new files in `.claude/skills/` and `_bmad/`, and `skills-lock.json`, and ask:

> `/bmad what should I do first?`

It will walk you through the brainstorm → PRD → architecture phases.

## Tech stack

| Layer           | Choice                                                         |
| --------------- | -------------------------------------------------------------- |
| Toolchain       | mise (`mise.toml` + `mise.lock`) — owns every language and CLI |
| Runtime         | Node 24 LTS                                                    |
| Package manager | pnpm 11.20.0 (Corepack — auto-installed)                       |
| JVM             | GraalVM CE 21 incl. `native-image`; Kotlin 2.4 + Gradle 9      |
| Rust            | 1.97 via rustup — the one tool `mise.lock` cannot checksum     |
| Monorepo        | Turborepo                                                      |
| Framework       | Next.js 16 (App Router, RSC)                                   |
| UI runtime      | React 19                                                       |
| Styling         | Tailwind CSS v4                                                |
| Components      | shadcn/ui (new-york style, RSC)                                |
| Language        | TypeScript 5.6+ (strict, `noUncheckedIndexedAccess`)           |
| Linting         | ESLint 9 flat config                                           |
| Formatting      | Prettier 3                                                     |
| Git hooks       | lefthook + commitlint (conventional commits)                   |
| Tests           | Vitest + Playwright (see Testing)                              |
| Python          | Python 3.14 + UV (in `scripts/`)                               |

## Monorepo conventions

- Workspaces: `apps/*`, `packages/*`, `packages/config/*`
- Inter-workspace deps use the `workspace:*` protocol
- Shared configs live in `packages/config/` (`eslint`, `tsconfig`, `tailwind`, `prettier`)
- Apps consume shared configs by extending them — never duplicate config
- **Code moves to `packages/` only when a second app needs it.** Until then `packages/ui` and `packages/types` stay empty

## File map (high-level)

```text
apps/web/                Next.js 16 app
turbo/generators/        Templates for `pnpm gen`
packages/ui/             Empty: components that two apps use
packages/types/          Empty: TS types that two apps use
packages/config/         eslint, tsconfig, tailwind, prettier
scripts/                 Python (UV) ad-hoc scripts + custom MCPs
.devcontainer/           Codespaces config
.github/                 CI, security, deploy workflows + Copilot instructions
.mcp.json                MCP servers for Claude Code (project scope, shared)
.claude/                 Claude Code settings (permissions, MCP approvals)
.vscode/                 Workspace settings, recommended extensions, Copilot's MCP servers
docs/superpowers/        Design specs and implementation plans
```

## When extending the template (post-BMAD-init)

1. **Adding a DB:** the `supabase` MCP is defined in `.mcp.json` and rejected by `disabledMcpjsonServers` in `.claude/settings.json` — drop it from that list and set `SUPABASE_ACCESS_TOKEN` / `SUPABASE_PROJECT_REF`. Add migrations apply steps in `deploy-dev.yml` / `promote.yml` (placeholders are already commented in).
2. **Adding another app:** create `apps/<name>/` matching the `apps/web/` shape. Add an `appRoot:` block to `amplify.yml` (the existing block has comments showing the multi-app pattern).
3. **Adding code that two apps use:** extract into `packages/<name>/` with its own `package.json` (`workspace:*`), an `eslint.config.mjs` extending the shared config, and a `tsconfig.json` extending the shared config.

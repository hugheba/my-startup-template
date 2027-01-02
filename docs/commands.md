# Commands and code quality

## pnpm verify

**`pnpm verify` runs the fast checks of CI**, up to four at the same time. It prints one line after a pass, and the full output of each check that fails. It takes approximately 10 seconds, and 30 seconds after a change in `apps/web`.

- **The list of checks is [`ci.yml`](../.github/workflows/ci.yml).** The command reads each `run` line there, so the two cannot become different. Write a new fast check there as one `pnpm` or `node` command. A step that it cannot run, or that has `env`, `if`, `shell` or `working-directory`, gives an error, and `pnpm test:scripts` finds that in CI.
- **A check that hangs** stops after 4 minutes and counts as a failure. The processes that it started stop too. In the Stop hook, all checks together have a limit of 9 minutes.
- **If files change while the checks run,** the command fails and asks you to run it again.
- **On Windows,** use it in the dev container. Outside it, Windows cannot start `pnpm` without a shell.
- **It installs nothing.** If pnpm is missing, or the dependencies are missing or old, it says so. If the Node version is wrong, it starts the checks with the version in `.nvmrc` that mise has. If mise does not have it, it says so.

These checks run only in CI:

| Check                        | Why it is not in `pnpm verify`                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| The build and the boot check | Slow: a full build. Run `pnpm build`                                                   |
| `End-to-end tests`           | Slow: a full build and a browser. Run `pnpm test:e2e`                                  |
| `Generator templates`        | Slow: an install, a build and a browser in a copy. Run `pnpm verify:generators`        |
| `Secret scan (gitleaks)`     | Fast, but it reads commits and needs Docker. The pre-commit hook scans what you commit |
| `Build devcontainer image`   | Slow: builds an image                                                                  |
| ZAP, CodeQL and `pnpm audit` | Slow, or they need the network. They give advice and do not block                      |

**If Vitest says "Timeout waiting for worker"**, the computer is too busy, or an antivirus reads each file. No test failed. Run the command again later, or in the dev container.

### The hook in Claude Code

[`.claude/settings.json`](../.claude/settings.json) runs the same checks each time the agent stops ([`verify-hook.mjs`](../scripts/verify-hook.mjs)):

- **Nothing changed:** it does not run. It compares the files with the start of the session and with the last pass, so a commit alone does not start it.
- **A check fails:** the agent gets the output and continues. This happens one time. If the checks fail again at the next stop, the agent stops, and you see the failures. Then the hook does not run again until a file changes.
- **The dependencies are missing or old:** the agent gets the install command, and `mise trust` for a computer where mise starts pnpm.
- **Claude Code runs with a different Node version:** the checks use the correct version from mise. If mise does not have it, the agent gets the version number. After it runs `pnpm verify` with that version, the hook has nothing more to do.
- **The agent cannot correct such a problem of the computer:** it hears of the same problem one time in a session. After that, only you get the message, each time that files changed. When the checks can start again, a later problem counts as new.
- **A subagent still works:** it waits for the next stop.

Other tools have no hook, so [`AGENTS.md`](../AGENTS.md#before-you-finish) tells the agent to run the command. CI stays the final check for all of them.

**The hook runs the scripts of the branch that you have open.** Turn it off before you open a branch that you do not trust. To turn the hook off for yourself, set `"disableAllHooks": true` in `.claude/settings.local.json`. This turns off your other hooks too.

## Commands cheatsheet

```bash
pnpm dev               # turbo run dev (parallel, persistent)
pnpm build             # turbo run build (cached)
pnpm lint              # eslint via turbo
pnpm lint:fix
pnpm typecheck         # tsc --noEmit via turbo
pnpm test              # unit + integration tests, without coverage
pnpm test:unit         # unit tests + coverage limits
pnpm test:integration
pnpm test:e2e          # builds the app, then runs the browser tests
pnpm gen               # feature, component or route: see docs/app-structure.md
pnpm verify            # all fast checks of CI, see above
pnpm verify:generators # each generator in a copy, then every check (--quick: no browser)
pnpm format            # prettier --write .
pnpm format:check
pnpm lint:md           # markdownlint-cli2 (config: .markdownlint-cli2.jsonc)
pnpm lint:md:fix
pnpm verify:vscode     # diffs .vscode/ vs .devcontainer/ extension lists
pnpm verify:deps       # fails on any non-exact dependency specifier
pnpm verify:mise       # fails if mise.lock drifts from .devcontainer/.env
pnpm test:scripts      # tests for the rename script, pnpm verify, its hook and the copy for the generators
pnpm bmad:init         # install BMAD non-interactively (--yes, preset modules)
pnpm bmad:init:interactive  # same installer, but prompts for tools and modules
```

Filter to a single workspace with `-F`:

```bash
pnpm -F web dev
pnpm -F @my-startup-template/ui typecheck
```

## Code quality discipline

- **TypeScript:** strict mode, no `any` without justification, no unchecked array access.
- **ESLint** auto-fixes on save (VS Code) and on staged files (lefthook pre-commit).
- **Prettier** formats on save and on staged files.
- **Git hooks** live in [`lefthook.yml`](../lefthook.yml) — one file for both the hook definitions and the checks they run. `pnpm install` installs them via the `prepare` script. Jobs there run sequentially on purpose; see the comment at the top of the file before adding `parallel: true`.
- **Commits** must follow conventional-commit format (`feat(scope):`, `fix(scope):`, `chore:`, `docs:`, `ci:`, `build:`). Enforced by commitlint on `commit-msg`.
- **VS Code extensions** are kept in lockstep between `.vscode/extensions.json` (recommendations) and `.devcontainer/devcontainer.json` (auto-installed in Codespaces). `pnpm verify:vscode` enforces this in CI. The prompts a fresh clone sees on first launch — and which of them silently degrade the toolchain if dismissed — are in [`docs/vscode-setup.md`](vscode-setup.md).

# 🚀 my-startup-template

Opinionated **Turborepo + Next.js 16 + Tailwind v4 + shadcn/ui** template for fullstack startups driven by [BMAD](https://github.com/bmad-code-org/BMAD-METHOD) (Breakthrough Method of Agile AI-Driven Development). Ships pre-configured toolchain, CI/CD, security scanning, and Claude Code MCP wiring — **no product code**. BMAD shapes the rest.

> 📝 **You're reading the template's intro.** Once your project is up and running (steps below), **delete this content and replace it with your own project's README**. The operational reference (commands, conventions, deployment) lives in [`AGENTS.md`](./AGENTS.md) and doesn't need duplication here.

---

## ⚡ Quickstart (5 steps, ~5 minutes)

### 1. 📦 Create your repo from this template

On GitHub, click **"Use this template" → "Create a new repository"**. (Don't fork — "Use this template" gives you a clean history without the template's commits.)

> 🔒 **Recommended: select `Private`** in the visibility selector. Your startup's PRD, architecture decisions, and any future credentials should not be world-readable while you're still figuring things out. You can flip to Public later from Settings → General → Danger Zone. (GitHub doesn't let template authors enforce this — it's your call at creation time.)

> ⚙️ **A handful of things live in GitHub's settings, not in this repo**, so they don't come along with the template — branch protection, push protection, Dependabot alerts, and deploy environments. None of them block you from coding today. All of them are written down in [`docs/repository-setup.md`](./docs/repository-setup.md); do them when you're past the "does this thing run" stage.

### 2. ☁️ Open in GitHub Codespaces

In your new repo on GitHub: **Code → Codespaces → Create codespace on main**.

The whole toolchain is declared in [`mise.toml`](mise.toml) and installed by [mise](https://mise.jdx.dev): Node 24, Python 3.14, GraalVM CE 21 (with `native-image`), Kotlin 2.4 and Gradle 9, Rust 1.97, uv, the GitHub CLI, the AWS CLI, a language server for each of TypeScript, Python, Rust, Kotlin and Java plus `ktlint`, and the agent tooling — [Gortex](https://github.com/zzet/gortex) (code-intelligence graph, indexed automatically on first boot), opencode and rtk. Every **version** lives in one file, [`.devcontainer/.env`](.devcontainer/.env), which both Docker Compose and mise read; `mise.lock` then pins each tool to an exact release asset and SHA256 per platform, so two people building the container get byte-identical tools. There are three exceptions, each version-pinned but without lock checksums: Rust, which mise delegates to rustup (integrity is rustup's signed manifests), and the `typescript-language-server` and `pyright` npm packages (integrity is npm's registry hash; pyright's optional macOS-only `fsevents` dependency can float within `~2.3.3`). `scripts/verify-mise-lock.mjs` names these exemptions rather than hiding them, and `pnpm verify:mise` prints them on every run. The Claude Code CLI is installed separately (see [Toolchain](docs/toolchain.md) for why).

pnpm comes from Corepack (pinned by `packageManager`), Docker-in-Docker is available inside the container, and all 20 recommended VS Code extensions (ESLint, Prettier, Tailwind, Ruff, Java, Kotlin, Quarkus, rust-analyzer, CodeLLDB, Claude Code, Copilot Chat, ...) install automatically.

> 🧭 **Start at <http://localhost:20012>** — a dashboard listing everything this container runs, with a live up/down dot per service. It's a container, not an editor plugin, so it works in Codespaces and any browser. New services appear by adding them to `forwardPorts` in [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json), publishing the port in [`docker-compose.yml`](.devcontainer/docker-compose.yml), and running `pnpm dashboard:sync` — that works for any language, not just Node.

> 🗄️ **A PostgreSQL database is already running.** It starts with the container — nothing to install or launch. Connect from your code with `postgresql://postgres:postgres@db:5432/postgres`, or browse it in your browser at **<http://localhost:20011>** (server `db`, user `postgres`, password `postgres`). It is Postgres 17, matching what [Supabase](https://supabase.com) runs, so moving to hosted later changes only the host and password. Details in [Database](docs/dev-container-services.md#database).

> 🔌 **Every address on your machine starts with the same three digits**, `PORT_BLOCK` in [`.devcontainer/.env`](.devcontainer/.env): the web app is at <http://localhost:20000> after `pnpm dev`. Two projects can run at the same time when each has its own block. In Codespaces, open the addresses from the **Ports** panel instead. Details, and what to do when a port is already in use, in [Host ports](docs/dev-container-services.md#host-ports).

> 🧩 **The editor will ask you one thing on first launch** — whether to use the workspace TypeScript version. Click **Allow**. That prompt, and every other first-run question (recommended extensions, the JVM servers' warm-up, the Python interpreter), is explained in [`docs/vscode-setup.md`](./docs/vscode-setup.md), along with what silently degrades if you dismiss one.

First boot takes ~10 minutes because that image is built from scratch; later starts take seconds. Pushes to `main` publish the same image to GHCR (`.github/workflows/devcontainer.yml`), so you can swap `build` for `image:` in `.devcontainer/devcontainer.json` and pull it instead.

> ⏳ **What you'll see while it builds:** the bottom-left of the editor shows **"Opening Remote..."** in blue, and the **Explorer** panel on the left shows a chasing progress bar where your files would normally be. **Don't panic and don't close the tab** — GitHub is provisioning a Linux container, cloning your repo into it, running `postCreateCommand` (which installs all deps via pnpm + uv), and connecting VS Code to it. When the bottom-left turns green and your file tree appears, you're ready.

> 💻 Prefer local? Run `corepack enable && pnpm install` after cloning. Make sure you're on Node 24 (`.nvmrc` is included for nvm/fnm/Volta).

> 🖥️ **Open a terminal** for the next steps. In Codespaces / VS Code, press `` Ctrl+` `` (backtick) — or open the menu **Terminal → New Terminal**. A terminal panel opens at the bottom of the window, already in the repo root. Type each command below at the `$` prompt and press Enter. The first command (`pnpm rename:project`) will be interactive — answer the questions it asks.

> 💰 **Stop the codespace when you're not using it — it bills by the minute.** GitHub's free tier gives personal accounts 120 core-hours/month; a 2-core codespace burns through that in ~60 hours of active uptime. **To stop it:**
>
> - **From inside Codespaces:** click the green "Codespaces" badge at the bottom-left → **Stop Current Codespace**. Or press `Cmd/Ctrl+Shift+P` and run **Codespaces: Stop Current Codespace**.
> - **From github.com:** go to [github.com/codespaces](https://github.com/codespaces) → click the `...` menu next to yours → **Stop codespace**.
>
> Stopped codespaces preserve your files and unstaged changes — re-opening is fast (~30s, no rebuild). They auto-stop after 30 min of inactivity by default, but stopping explicitly when you walk away saves more.

### 3. 🏷️ Rename the project

```bash
pnpm rename:project
```

This script asks for two things: your new project name (e.g. `acme-app`, npm package-naming rules) and your project's **port block**, a number from 201 to 326 that no other project on your machine uses (see [Host ports](docs/dev-container-services.md#host-ports)). To run it without questions, pass both:

```bash
pnpm rename:project --name acme-app --port-block <your-block>
```

It sets every host port to your block and rewrites every `my-startup-template` and `@my-startup-template/*` reference across `package.json` files, configs, devcontainer, AGENTS.md, and this README. It then re-runs `pnpm install` to refresh the lockfile.

Commit the result:

```bash
git add -A
git commit -m "chore: rename project to <your-name>"
```

### 4. 🤖 Initialize BMAD

```bash
pnpm bmad:init
```

This runs BMAD's [headless install](https://docs.bmad-method.org/start/install-bmad/) with the template's chosen defaults:

- 🧠 **IDE:** Claude Code (writes skills into `.claude/skills/`, and their versions into `skills-lock.json`)
- 🧩 **Modules:** `method` (BMad Method: analyst, PM, product owner, UX, architect and developer agents), `toolsmith` (makes and tests your own skills), `creative` (creative direction for talks, stories and decks), `tea` (Test Architect)
- 📁 **Output:** `docs/bmad-output/` (PRDs, architecture docs, stories — alongside `docs/superpowers/`). Set in `_bmad/custom/config.toml`

Want a different IDE or module set? Run `pnpm bmad:init:interactive` instead, in a normal terminal. It does not start inside a coding agent, and it installs the newest modules, not the pinned ones.

### 5. 💬 Start with `/bmad setup`

Open the AI chat panel in your IDE (Claude Code in the bottom panel, or GitHub Copilot Chat in the sidebar) and type:

```text
/bmad setup
```

It asks a few questions, and the defaults are correct for this template. It needs `uv`, which `mise install` gives you. Then commit the new files in `.claude/skills/` and `_bmad/`, and `skills-lock.json`.

Next, ask `/bmad what should I do first?`. BMAD will walk you through the **brainstorm → PRD → architecture → dev → deploy** flow from scratch.

> 💡 If `/bmad` isn't recognized, restart your coding agent so that it finds the new skills.

🎉 That's it. Your stack is ready. BMAD takes over from here.

---

## 🚢 After you've shipped something

Once your product takes shape:

1. 📝 **Replace this README** with your project's actual README (description, usage, screenshots, etc.). Keep [`AGENTS.md`](./AGENTS.md) — that's the operational reference for both you and your AI agents.
2. 🧹 **Drop the rename script** if you don't need it anymore: `rm scripts/rename-template.mjs scripts/rename-template.test.mjs`, and remove the `rename:project` entry from `package.json` scripts. Keep `test:scripts`: it also tests `pnpm verify`.
3. 🔏 **Finish the privacy policy** — `/privacy` is a draft with `[[placeholders]]`, and a production build stops until you fill them in. See [Privacy](docs/privacy.md).
4. ⚖️ **Customize the LICENSE** — currently MIT with `Bryan Hughes` as copyright holder; change to your own.

---

## 📦 What's in the box

| Layer              | Choice                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| 🟢 Runtime         | Node 24 LTS                                                                                                  |
| 📥 Package manager | pnpm 11.20.0 (Corepack)                                                                                      |
| 🏗️ Monorepo        | Turborepo                                                                                                    |
| 🌐 Web app         | Next.js 16 + React 19 + Tailwind v4 + shadcn/ui (new-york)                                                   |
| 🔷 Language        | TypeScript 5.6+ strict                                                                                       |
| ✨ Linting/format  | ESLint 9 flat config + Prettier 3                                                                            |
| 🪝 Git hooks       | lefthook + commitlint (conventional commits)                                                                 |
| 🔬 Testing         | Vitest and Playwright, with coverage limits                                                                  |
| 🐍 Python          | 3.14 + UV (in `scripts/`)                                                                                    |
| 🧪 CI              | Lint, typecheck, build, test, format, OWASP ZAP, Snyk, CodeQL                                                |
| 🚀 Deploy          | Vercel + AWS Amplify — configs committed, one-time console setup per project                                 |
| 🤖 Agents          | Claude Code (`.claude/`), GitHub Copilot (`.github/`), Gemini (`GEMINI.md`) — all redirecting to `AGENTS.md` |

📖 Full layout, commands, conventions, deployment: see [`AGENTS.md`](./AGENTS.md).

---

## 📄 License

[MIT](./LICENSE) — replace with your own.

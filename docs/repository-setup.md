# Repository setup

Everything in this repo that a commit cannot do for you.

Most of the toolchain configures itself: clone, open the dev container, and the pins in [`.devcontainer/.env`](../.devcontainer/.env) produce the same environment everywhere. The steps below are the exceptions — GitHub settings and secrets that live in the web UI, outside version control, and that therefore do **not** come along when someone forks this template or generates a repo from it.

Nothing here is required to run the app or to open a PR. Each item says what stops working without it.

---

## 1. Dependabot version updates — nothing to set up, except on a fork

[`.github/dependabot.yml`](../.github/dependabot.yml) is a file, so it comes along with the template and needs no token. It opens grouped PRs weekly. [ADR-0020](ADRs/0020-dependabot-for-all-updates.md) lists the pins it cannot reach.

- **On a fork**, GitHub keeps version updates off until you enable them: **Settings → Advanced Security → Dependabot version updates → Enable**. A repo made with "Use this template" is not a fork.
- **Do not leave the PRs untouched.** If a Dependabot PR stays open for more than 90 days and nobody merges one, closes one or gives one an `@dependabot` command, GitHub pauses Dependabot — security PRs included. It puts a banner on the open PRs and on the settings page. Merging or closing one starts it again.

To see the last run or start one: **Insights → Dependency graph → Dependabot**.

---

## 2. Dependabot alerts and security updates

**Without them:** nothing tells you that a dependency has a known vulnerability, and no PR fixes it. These two are repository settings, not part of `dependabot.yml`. Turn both on:

- **Settings → Advanced Security → Dependabot alerts** — the vulnerability feed behind the Security tab. [`.github/workflows/security.yml`](../.github/workflows/security.yml) treats `pnpm audit` as advisory precisely because these alerts are the authoritative watcher.
- **Dependabot security updates** — auto-PRs for a vulnerable dependency, as soon as an advisory lands rather than on the weekly schedule.

---

## 3. Secret scanning and push protection

**Without it:** the pre-commit hook and the CI job still scan (both gitleaks, same version — [ADR-0018](ADRs/0018-one-secret-scanner-three-positions.md)), but a secret pushed from a machine with hooks skipped reaches the remote.

**Settings → Advanced Security** → enable **Secret scanning** and **Push protection**.

This is the middle of the three positions in ADR-0018 and the only one that cannot be a file in the repo: it runs on GitHub's side, on the push itself, and rejects it. Free on public repositories.

---

## 4. Code scanning (CodeQL)

**Without it:** the `CodeQL Analysis` job in `security.yml` runs, finds things, and fails to upload them. It carries `continue-on-error: true` so this degrades to a yellow step rather than a broken PR.

**Settings → Advanced Security → Code scanning.** Free on public repositories; on private ones it requires GitHub Advanced Security. Results land in the Security tab.

This job runs on every PR **and on every push to `main`** — it is the only one of the four that does. The main-branch analysis is what a PR's alerts get diffed against, and what closes an alert once a merge fixes it; without it the weekly cron is the only thing analysing `main`, so both lag by up to 7 days.

---

## 5. Deployment environments

**Without them:** `deploy-dev.yml` and `promote.yml` still run, with no reviewer gate — a promotion to prod applies as soon as someone dispatches it with `prod` typed in `confirm`.

**Settings → Environments.** Three, matching the tracking branches in [ADR-0013](ADRs/0013-tracking-branch-deployments.md):

| Environment | Used by                                 | Protection worth setting       |
| ----------- | --------------------------------------- | ------------------------------ |
| `dev`       | `deploy-dev.yml` (auto, on push `main`) | None — this is the fast lane   |
| `stage`     | `promote.yml`, `target=stage`           | Required reviewers             |
| `prod`      | `promote.yml`, `target=prod`            | Required reviewers, wait timer |

The workflow refers to the environment by the dispatch input (`environment: ${{ inputs.target }}`), so the names must match the `options: [stage, prod]` choices exactly.

Deploy credentials, if you use them, are **environment** secrets rather than repository secrets — that is the whole point of the split. `deploy-dev.yml` and `promote.yml` both carry a commented-out `DATABASE_URL` showing where they would go.

---

## 6. Branch protection on `main`

**Without it:** every gate in CI still runs and still reports. Nothing stops a red PR from merging.

**Settings → Rules → Rulesets** (or the older Branches → Branch protection), targeting `main`. Require a pull request, and require these checks — the job names, exactly as they appear on a PR:

| Check                                   | Workflow           |
| --------------------------------------- | ------------------ |
| `VS Code extension lockstep`            | `ci.yml`           |
| `Dependencies pinned to exact versions` | `ci.yml`           |
| `Lint + Typecheck + Build + Test`       | `ci.yml`           |
| `Unit tests`                            | `ci.yml`           |
| `Integration tests`                     | `ci.yml`           |
| `End-to-end tests`                      | `ci.yml`           |
| `Generator templates`                   | `ci.yml`           |
| `Secret scan (gitleaks)`                | `security.yml`     |
| `Build devcontainer image`              | `devcontainer.yml` |

`Lint + Typecheck + Build + Test` keeps its old name, because a rename would block every pull request. Of the tests it runs only those of the tools in `scripts/`, so **without the three test checks a pull request with failing tests can merge**.

Deliberately **not** required: `Dependency Security Scan`, `CodeQL Analysis`, `OWASP ZAP Baseline Scan`. Those are advisory by design — [ADR-0011](ADRs/0011-advisory-versus-blocking-security-jobs.md) explains why a scanner whose finding count moves with an upstream feed makes a bad merge gate.

The tracking branches (`deploy/dev`, `deploy/stage`, `deploy/prod`) are written by workflows, not by people. Protect them against direct pushes if you want, but do not require checks on them — the workflow's own push would be the thing blocked.

---

## 7. Repository visibility

This template is public, and a repo generated from it inherits nothing about that — you choose at creation time.

If you started public and are going private (or the reverse): **Settings → General → Danger Zone → Change repository visibility.** Note that going private turns off the free tier of secret scanning and code scanning; §3 and §4 become paid features.

---

## Verifying you got it all

There is no script for this — that is what makes it a document. But the observable end state is:

- **Insights → Dependency graph → Dependabot** lists four ecosystems, each with a recent check and no error.
- A PR shows nine required checks and cannot merge until they pass.
- Pushing a commit containing a plausible AWS key is rejected by the remote, not just by your hook.
- **Security** tab lists Dependabot alerts and CodeQL results.

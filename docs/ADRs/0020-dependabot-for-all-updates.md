# ADR-0020: Dependabot for all dependency updates

- **Status:** Accepted — supersedes [0019](0019-renovate-for-updates.md)
- **Date:** 2026-12-22

## Context

[ADR-0019](0019-renovate-for-updates.md) split the work: Renovate for routine updates, Dependabot for alerts and security PRs. Only the Dependabot half ever worked.

**Renovate never opened a PR.** It needed a `RENOVATE_TOKEN` secret that nobody created. ADR-0019 saw that cost and chose to "skip loudly": without the token the workflow wrote a note to its job summary and finished green. It did that every week for four months. A green check on a job that did nothing is not loud, and the pins went stale behind it. GitHub then disabled the workflow because the repository was inactive.

ADR-0019's reasoning about reach was correct and still is. Dependabot cannot read `.devcontainer/.env`. But a tool that reaches more pins and never runs updates fewer of them than a tool that runs.

## Decision

**Dependabot does all automated updates**, routine and security. Version updates are configured in [`.github/dependabot.yml`](../../.github/dependabot.yml). The Renovate config, workflow and entrypoint script are deleted.

It needs no token and no service, and it works in a repo generated from this template with no setup. That was [ADR-0017](0017-dependabot-for-updates.md)'s argument, and four months of evidence now supports it.

**Four ecosystems, weekly:** npm, GitHub Actions, uv (`scripts/`), and dev container features. `docker` and `docker-compose` are left out on purpose: every image in the Dockerfile and `docker-compose.yml` gets its tag and digest from a `${VARIABLE}`, which Dependabot cannot resolve.

**Grouped, to keep the number of PRs low.** This is what ADR-0017's daily, mostly ungrouped setup got wrong. Minor and patch updates arrive as one PR per ecosystem. npm majors arrive alone, because each one needs its own review, except for packages that only work as a set (Next.js with React, Tailwind, commitlint).

**Exact pins stay exact.** `versioning-strategy: increase` replaces a version in place, and `pnpm verify:deps` is still a required check on every Dependabot PR.

**Nothing automerges.** Unchanged from ADR-0019.

## Consequences

**These pins now have no automation.** Renovate was configured to update them, although it never did:

| Pin                                                                                                                                | Why Dependabot cannot                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 17 versions in `.devcontainer/.env`: mise, 15 tools and language servers, and the Claude Code CLI — each has an `# upstream:` line | It has no support for a dotenv file or for mise, and cannot run `mise lock` |
| `.nvmrc`, `scripts/.python-version`, and `node-version` in the workflows                                                           | Not values it updates                                                       |
| The gitleaks image in `security.yml`                                                                                               | It is a `docker run` in a script, not a `uses:`                             |
| `overrides` in `pnpm-workspace.yaml`                                                                                               | It reads only catalogs from that file                                       |
| `packageManager` (pnpm) in `package.json`                                                                                          | It reads the field to choose a pnpm version, but does not update it         |
| `peerDependencies`                                                                                                                 | It updates the other three dependency blocks only                           |

They are bumped by hand. `pnpm verify:mise` still fails a PR that bumps `.devcontainer/.env` without `mise.lock`, or one half of the gitleaks pair without the other.

**`peerDependencies` can drift without a red check.** They are pinned exactly to keep versions in lockstep ([ADR-0006](0006-exact-dependency-pinning.md)), and `strictPeerDependencies` is off. A PR that moves `react`, `eslint`, `prettier` or `tailwindcss` must get the matching peer edit by hand.

**ADR-0017's `overrides` blind spot is open again.** When an alert names a package that appears in `overrides`, the override is the thing to check.

**These pins were manual under Renovate too, and still are:** the base image digest and 8 apt versions, `JAVA_VERSION`, the Kotlin language server, jdtls, the Postgres, Adminer and Homepage image digests, the MCP servers in `.mcp.json`, and `npx` versions in scripts.

**One pin gains automation.** Renovate could not regenerate `devcontainer-lock.json`, so the Docker-in-Docker feature was manual. Dependabot updates that lockfile. The copy of the version in `.devcontainer/.env` still needs a hand edit in the same PR.

**A pending npm major holds back that package's minor updates.** Dependabot groups by the newest version available, so a package with an unmerged major leaves the minor-and-patch group. Merge the major, or add an `ignore` entry with its reason, as for ESLint 10.

**Dependabot can go quiet too.** If its PRs sit untouched for 90 days, GitHub pauses it, security PRs included. Unlike Renovate's green skip, it puts a banner on the open PRs ([`docs/repository-setup.md`](../repository-setup.md)).

**The GitLab argument is dropped.** ADR-0019 wanted a config that also works on a GitLab mirror. Nothing in this repo uses GitLab today. If that changes, revisit this record.

# Dependency pinning

**Every dependency that feeds a build or ships to users is pinned to an exact version. No `^`, no `~`, no `>=`, no `*`, no `latest`, no floating tags.** A range means two people who run the same install on the same commit can get different bytes, and "it broke and nothing changed" becomes unanswerable. Two surfaces are exempt by policy — they are listed at the end of this section.

This is enforced, not aspirational: `pnpm verify:deps` (`scripts/verify-exact-deps.mjs`) fails CI on any loose specifier in any workspace `package.json` — including the `overrides` values in `pnpm-workspace.yaml` and the `npx` invocations in `.mcp.json` — on any `uses:` ref in `.github/workflows/` that is not a 40-character commit SHA, and on any `image:` in a Compose file that is not digest-pinned.

When adding a dependency:

```bash
pnpm add -D <pkg>                  # pnpm writes a caret by default…
# …so replace the caret with the version it actually resolved, then:
pnpm install                       # refresh pnpm-lock.yaml
pnpm verify:deps                   # must pass before you commit
```

Where the rule applies today:

| Surface                              | Pinned by                                                  |
| ------------------------------------ | ---------------------------------------------------------- |
| workspace `package.json` deps        | exact versions + `pnpm verify:deps` gate                   |
| `overrides` (`pnpm-workspace.yaml`)  | exact versions (the key may be a range — it is a selector) |
| `npx` / `dlx` inside a script        | exact versions + `pnpm verify:deps` gate                   |
| MCP servers in `.mcp.json`           | exact versions + `pnpm verify:deps` gate                   |
| toolchain (Node, Python, GraalVM, …) | `mise.toml` exact versions + `mise.lock` checksums         |
| `.nvmrc` / `scripts/.python-version` | exact, kept in lockstep with `mise.toml`                   |
| devcontainer OS packages             | apt version pins in `.devcontainer/Dockerfile`             |
| GitHub Actions `uses:` refs          | 40-char commit SHA + `pnpm verify:deps` gate               |
| the gitleaks scanner image           | image digest (`@sha256:…`), not a tag                      |
| images of the local services         | image digest + `pnpm verify:deps` gate — see below         |

## Images of the local services

**A service is a dependency.** The services in `.devcontainer/docker-compose.yml` — today Postgres
and Adminer (see [Database](dev-container-services.md#database)) plus Homepage (see [Dev dashboard](dev-container-services.md#dev-dashboard)) — are
pinned by **digest**, never by tag. A tag is
mutable: `postgres:16` is a different filesystem this week than last, and the whole point of this
section is that two people on the same commit get the same bytes. `:latest` is the same failure with
the volume turned up.

Two forms pass the gate, and the second is the house style:

```yaml
services:
  db:
    image: postgres@sha256:<64 hex> # pinned inline
  cache:
    image: redis@${REDIS_IMAGE_DIGEST} # pinned in .devcontainer/.env
```

Prefer the variable form. Compose already auto-loads `.devcontainer/.env`, so the digest lands beside
every other pin in the one manifest a reviewer reads — an inline digest in a YAML file is a second
place versions live. The cost is that Dependabot cannot resolve the variable, so these digests are bumped
by hand.

Resolve a digest with `docker buildx imagetools inspect <image>:<tag>` and keep the tag beside it, so a
reader can see which version it is.

> The gate reports counts rather than a bare "passed" — currently `3 container image(s) across 1 compose file(s)`. That is deliberate. A gate over an empty set passes for the same reason a working one does, and the count is the only thing that tells those two states apart. It earned its keep before there was anything to check: the first version globbed `**/docker-compose*.yml`, which Node's `globSync` never descends into `.devcontainer/` for, and the printed `0 compose file(s)` is what exposed it.

**Every pnpm setting lives in `pnpm-workspace.yaml`.** As of pnpm 11 the `pnpm` field in `package.json` is not read at all, and `.npmrc` is restricted to auth and registry credentials. The two failure modes are not equal, and the difference matters: a leftover `pnpm` field in `package.json` produces a warning naming the ignored keys, but a setting left in `.npmrc` is dropped in **complete silence** — `node-linker=isolated` there changes nothing and says nothing. That silent case is the dangerous one, because `.npmrc` is where `nodeLinker: hoisted` used to live and that setting is load-bearing for AWS Amplify SSR deploys. `.npmrc` is therefore kept as an empty file whose only content is a comment saying where settings go.

**Dependency install scripts are denied by default.** pnpm blocks lifecycle scripts for dependencies, and `strictDepBuilds` defaults to on, so an unreviewed one _fails_ the install rather than warning. Grants live in `allowBuilds` in `pnpm-workspace.yaml`, and each grant hands that package arbitrary code execution at install time — check whether it genuinely needs the script before adding one. Exactly one of 591 packages currently asks, and it is denied: lefthook's postinstall only re-runs `lefthook install`, which the root `prepare` script already does, and its binary comes from a per-platform `optionalDependency` rather than that script.

**`npm install` and `yarn install` are blocked** by a root `preinstall` guard that checks `npm_config_user_agent`. Corepack can shim `npm` to do this, but only when Corepack owns the shim — under a `mise`-managed Node it does not, so the guard is in `package.json` where it holds regardless of how Node was installed.

**GitHub Actions used to be exempt from this rule, referenced by major tag. They are not anymore.** The old reasoning was that nothing an action produces ships to users. That was the wrong question: every action in these workflows executes arbitrary third-party code inside a checkout of this repo, holding a token. `@v4` is a tag, and a tag is a pointer the owner can move at any time — which is precisely the ref shape the `tj-actions/changed-files` compromise targeted, repointing tags at a malicious commit that dumped runner secrets into build logs. A 40-hex commit SHA is the only ref GitHub cannot repoint.

The stated cost was unreadable diffs, and that part was real — so every pin keeps its version as a trailing comment (`@3d3c42e… # v7.0.1`). Dependabot updates that comment together with the SHA: bumps still arrive as PRs and still say which version you are moving to. The gitleaks scanner image was already digest-pinned on this reasoning; it is now the rule rather than the exception.

Two deliberate exemptions — these are policy, not oversights, so do not "fix" them:

- **`engines`** (`node`, `pnpm`) stays a range. It declares _compatibility_, not what gets installed — pinning it exactly would reject a contributor on 24.18.0 for no reason. The installed version is pinned by `mise.toml`.
- **VS Code extensions** (`.vscode/extensions.json`, `.devcontainer/devcontainer.json`) carry no version at all — they are marketplace IDs, and the marketplace always installs latest. They are editor conveniences, not build inputs. What matters there is that the two lists agree, which `pnpm verify:vscode` enforces in CI.

`peerDependencies` are pinned exactly too, which is unusual — normally a peer range is what makes a package composable. It is correct here only because every `packages/*` is `private: true` and consumed solely via `workspace:*`, so exact peers enforce version lockstep across the monorepo. **If you ever publish one of these packages to npm, widen its peer ranges first.**

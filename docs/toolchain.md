# Toolchain (mise)

**Every pinned version lives in [`.devcontainer/.env`](../.devcontainer/.env)** — apt packages, the mise installer, every mise-managed tool, and the npm-global Claude Code CLI. There are no version literals in `mise.toml` or `docker-compose.yml`. The base image is the one exception: its digest is in the first `FROM` of the Dockerfile, because Docker needs it before it can read a file.

That one file has **three consumers**:

1. **The Dockerfile** copies it and reads the apt packages, the mise installer and the Claude Code version from it. It needs no build arguments.
2. **mise** loads it via `[env] _.file` and templates every `[tools]` version from it with `{{ env.X }}`.
3. **Docker Compose**, inside the dev container, auto-loads it (same directory, that exact filename) for the images of the services.

`mise.lock` pins each tool to an exact release-asset URL and SHA256 **per platform**, and records SLSA provenance where the publisher signs it. Templating costs nothing here — the lock is generated against the resolved versions. **Never delete it** — mise only maintains a lockfile that already exists, and without it builds silently downgrade to "resolve whatever is latest".

**`rust` is the main exception**, and it is exempt by name rather than by accident. mise's `core:rust` backend delegates to rustup, which resolves and downloads toolchains itself, so mise never sees an asset URL and `mise lock` writes a version-only entry (the `asdf:code-lever/asdf-rust` backend behaves identically). Integrity there is rustup's — signed channel manifests over TLS — not this lockfile's. `NO_PLATFORM_CHECKSUMS` in `scripts/verify-mise-lock.mjs` carries the reasoning, the version half of the gate still applies to it, and `pnpm verify:mise` prints the exemption on every run so the coverage gap cannot go quiet. Adding a name to that set is a supply-chain decision, not a formality. The only other names in it are the two `npm:` language servers below: mise's npm backend also writes version-only entries, and npm's registry `integrity` check covers them instead — acceptable only because neither package has a required runtime dependency (pyright's optional macOS-only `fsevents` is the one known float; the script explains why).

**Language servers ship in the toolchain**, one per language, so editors and Gortex's semantic layer find them on `PATH` with no per-editor download: `typescript-language-server` and `pyright` (`pyright-langserver`) via `npm:`; `rust-analyzer` as a rustup component of the pinned Rust; JetBrains' official Kotlin LSP (`intellij-server --stdio`, also shimmed as `kotlin-language-server` in the image because that is the name Gortex looks up) and Eclipse `jdtls` via mise's `http:` backend, checksummed from the `.sha256` each vendor publishes; plus `ktlint` as the Kotlin linter. Python's linter is `ruff`, already pinned in `scripts/pyproject.toml`.

To bump anything:

```bash
# 1. edit the value in .devcontainer/.env, then refresh the lock for every
#    platform the container and contributors use (installs nothing):
mise lock -p linux-x64,linux-arm64,macos-arm64,macos-x64
# 2. commit .devcontainer/.env and mise.lock together
```

**CI fails the PR if you forget step 2.** A bumped version against a stale lock still takes effect, but the orphaned lock entry leaves that tool's next install with no reviewed checksum — mise records whatever it downloads. That is fail-open, so it is gated rather than trusted to discipline.

Three things stay outside mise (all still pinned in `.devcontainer/.env`):

- **pnpm** — pinned by `packageManager` + Corepack; a second pin would drift.
- **docker-in-docker** — a daemon and a privileged container, not a versioned binary. It is a devcontainer feature (`moby: false`, so it installs Docker CE), pinned in `devcontainer-lock.json`.
- **the Claude Code CLI** — mise's npm backend installs with `--ignore-scripts` / `--omit=optional`, so the package's postinstall never runs and its platform-native binary is never fetched; `claude` then fails at runtime with "claude native binary not installed". It is `npm install -g`'d at `CLAUDE_CODE_VERSION` in the Dockerfile instead.

Anything the OS must provide — `build-essential`, `zlib1g-dev` (GraalVM `native-image` links against libz), and the network tools missing from the base image (`ping`, `dig`, `nc`, `traceroute`) — is apt-pinned in `.devcontainer/.env` and consumed as build args.

## Adding Python scripts

```bash
cd scripts
uv sync                # install deps from pyproject.toml + uv.lock
uv run python -m <module>
uv add <package>       # add a runtime dep
uv add --dev <package> # add a dev dep
```

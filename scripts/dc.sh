#!/usr/bin/env bash
# Runs one command in the dev container of the current worktree, and starts the container first
# if necessary. Output and exit code are those of the command.
#
#   dc.sh [-e NAME]... <command> [args...]     -e passes one variable of this shell, by name only
set -euo pipefail

names=()
while [ "${1:-}" = -e ]; do
  case "${2:-}" in '' | *[!A-Za-z0-9_]*) echo "dc.sh: -e needs a name, without a value" >&2; exit 2 ;; esac
  names+=("$2")
  shift 2
done
[ $# -gt 0 ] || { echo "usage: dc.sh [-e NAME]... <command> [args...]" >&2; exit 2; }

root="$(git rev-parse --show-toplevel)"
sub="$(git rev-parse --show-prefix)"
common="$(git rev-parse --path-format=absolute --git-common-dir)"
user_name="$(git config user.name || true)"
user_email="$(git config user.email || true)"

# Folder names repeat between projects, and Compose would let one worktree take over the other.
COMPOSE_PROJECT_NAME="$(basename "$root")-$(printf %s "$root" | shasum | cut -c1-8)"
# Not a block but the start of a range: Docker takes a free host port from it for each service.
export COMPOSE_PROJECT_NAME PORT_BLOCK="${DC_PORT_BLOCK:-33000-340}"
# The dashboard cannot know which port Docker takes, so its tiles get no link.
case "$PORT_BLOCK" in *-*) export DASHBOARD_LINK_KEY=no-link ;; esac

up=(env)
# Two first starts of one worktree at the same time both fail. macOS has lockf; without it, no lock.
if command -v lockf >/dev/null; then up=(lockf -k "${TMPDIR:-/tmp}/$COMPOSE_PROJECT_NAME.lock" env); fi
for name in ${names[@]+"${names[@]}"}; do up+=(-u "$name"); done # the start does not get the secrets
up+=(devcontainer up --workspace-folder "$root")
# A worktree keeps its Git data in a folder outside it. And Git gives its hooks paths of this machine.
up+=(--mount "type=bind,source=$common,target=$common")

# Not in the worktree: there a mise shim reads mise.toml, and replaces PORT_BLOCK or refuses to run.
cd /
log="$(mktemp)"
result="$("${up[@]}" 2>"$log" </dev/null)" || { cat "$log" >&2; rm -f "$log"; exit 125; }
rm -f "$log"
field() { printf %s "$result" | sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }

# `docker exec`, not `devcontainer exec`: that one puts each value in the process list of this machine.
run=(docker exec -i -u "$(field remoteUser)" -w "$(field remoteWorkspaceFolder)/$sub")
if [ -t 0 ] && [ -t 1 ]; then run+=(-t); fi
# The container has no Git identity. It also cannot see the other worktrees, so an automatic
# `git gc` must not remove their data.
run+=(-e GIT_CONFIG_COUNT=3
  -e GIT_CONFIG_KEY_0=gc.worktreePruneExpire -e GIT_CONFIG_VALUE_0=never
  -e GIT_CONFIG_KEY_1=user.name -e "GIT_CONFIG_VALUE_1=$user_name"
  -e GIT_CONFIG_KEY_2=user.email -e "GIT_CONFIG_VALUE_2=$user_email")
# Turborepo would use the cache of the main worktree, and the container cannot write there.
run+=(-e TURBO_CACHE_DIR=.turbo/cache)
for name in ${names[@]+"${names[@]}"}; do run+=(-e "$name"); done
exec "${run[@]}" "$(field containerId)" "$@"

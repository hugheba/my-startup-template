#!/bin/sh
# The Git hooks call this file: `lefthook: scripts/lefthook.sh` in lefthook.yml.
# After an install in the dev container, node_modules has programs for Linux. Then a commit on the
# host still works, and still signs on the host, but the hooks run in the container.
set -e
if node_modules/.bin/lefthook version >/dev/null 2>&1; then
  exec node_modules/.bin/lefthook "$@"
fi
# For `git commit -a` and `git commit <file>` Git uses a temporary index. Without it, Lefthook finds no
# staged files and skips all checks without an error.
exec "$(dirname "$0")/dc.sh" -e GIT_INDEX_FILE sh -c '
  [ -z "$GIT_INDEX_FILE" ] || [ -e "$GIT_INDEX_FILE" ] || { echo "lefthook.sh: the container cannot see $GIT_INDEX_FILE" >&2; exit 1; }
  exec pnpm exec lefthook "$@"' sh "$@"

#!/usr/bin/env bash
# Checks the running stack from inside the dev container: the side services
# answer, and Docker works in here. CI runs it after `devcontainer up`; run it by
# hand when a service looks unreachable:
#
#   bash .devcontainer/scripts/stack-check.sh
#
# It stops at the first failure, and the last "check:" line names it.
set -euo pipefail

# Digest-pinned like every other image; `docker buildx imagetools inspect
# hello-world:linux` prints the current one. It exits 0 only after it really ran.
PROBE_IMAGE=hello-world@sha256:5e22040d441e5fb3aed38368acbe8486b575d7018df38dbdfbc7311fbb2ef3a9

if grep -qE '^COMPOSE_PROFILES=.*postgres' "$(dirname "$0")/../.env"; then
  echo "check: PostgreSQL, localhost:5432"
  nc -zw5 localhost 5432

  echo "check: Adminer, localhost:8080"
  curl -fsS --retry 10 --retry-all-errors -o /dev/null http://localhost:8080/
else
  echo "skip: PostgreSQL and Adminer, the postgres profile is off"
fi

# Not just `/`: Homepage answers there even when it could not read its config.
echo "check: Homepage, localhost:8081"
curl -fsS --retry 10 --retry-all-errors http://localhost:8081/api/services | grep 'http://host.docker.internal:3000' >/dev/null

echo "check: docker run"
docker run --rm "$PROBE_IMAGE" >/dev/null

echo "check: docker compose"
trap 'docker compose -p stack-check down >/dev/null 2>&1' EXIT
printf 'services:\n  probe:\n    image: %s\n' "$PROBE_IMAGE" |
  docker compose -p stack-check -f - up --exit-code-from probe

echo "stack-check: PASS"

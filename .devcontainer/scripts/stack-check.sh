#!/usr/bin/env bash
# Checks the running stack from inside the app container: the side services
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
  echo "check: db:5432"
  nc -zw5 db 5432

  echo "check: adminer:8080"
  curl -fsS --retry 10 --retry-all-errors -o /dev/null http://adminer:8080/
else
  echo "skip: db and adminer, the postgres profile is off"
fi

if grep -qE '^COMPOSE_PROFILES=.*mailpit' "$(dirname "$0")/../.env"; then
  # A new subject each time, so an old message cannot pass the check.
  subject="stack-check-$(date +%s)-$$"
  echo "check: mailpit:1025 delivers to mailpit:8025"
  printf 'From: app@example.test\r\nTo: inbox@example.test\r\nSubject: %s\r\n\r\nTest\r\n' "$subject" |
    curl -fsS --max-time 20 --url smtp://mailpit:1025 --mail-from app@example.test --mail-rcpt inbox@example.test --upload-file -
  curl -fsS "http://mailpit:8025/api/v1/messages?limit=10" | grep "\"Subject\":\"$subject\"" >/dev/null
else
  echo "skip: mailpit, the mailpit profile is off"
fi

if grep -qE '^COMPOSE_PROFILES=.*jaeger' "$(dirname "$0")/../.env"; then
  # A new trace ID each time, so an old trace cannot pass the check.
  trace="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  now="$(date +%s)"
  echo "check: jaeger:4318 stores a trace for jaeger:16686"
  curl -fsS --max-time 20 -o /dev/null -H 'Content-Type: application/json' http://jaeger:4318/v1/traces --data @- <<JSON
{"resourceSpans":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"stack-check"}}]},"scopeSpans":[{"spans":[{"traceId":"$trace","spanId":"${trace:0:16}","name":"stack-check","kind":1,"startTimeUnixNano":"${now}000000000","endTimeUnixNano":"${now}000000001"}]}]}]}
JSON
  curl -fsS --retry 10 --retry-all-errors "http://jaeger:16686/api/v3/traces/$trace" | grep "$trace" >/dev/null
else
  echo "skip: jaeger, the jaeger profile is off"
fi

# Not just `/`: Homepage answers there even when it could not read its config.
echo "check: homepage:8081"
curl -fsS --retry 10 --retry-all-errors http://homepage:8081/api/services | grep 'http://app:3000' >/dev/null

echo "check: docker run"
docker run --rm "$PROBE_IMAGE" >/dev/null

echo "check: docker compose"
trap 'docker compose -p stack-check down >/dev/null 2>&1' EXIT
printf 'services:\n  probe:\n    image: %s\n' "$PROBE_IMAGE" |
  docker compose -p stack-check -f - up --exit-code-from probe

echo "stack-check: PASS"

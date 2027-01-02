#!/usr/bin/env bash
#
# The services in docker-compose.yml (database, its web page, dashboard), in the Docker inside this
# container. On every start, because a stop of the container stops them too. Their data stays.
set -uo pipefail

REPO_ROOT="${REPO_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)}"
COMPOSE=(docker compose -f "$REPO_ROOT/.devcontainer/docker-compose.yml")

# The dev container is in the default network of Docker, with the containers of other projects. Only
# the gateway may open a connection: your machine comes from there, through the published ports.
# INPUT is for a dev server in this container, DOCKER-USER for the services.
firewall() { # apply or check
  local gateway device tool chain from rule
  read -r gateway device < <(ip -4 route show default | awk '{ print $3, $5; exit }')
  [ -n "${device:-}" ] || return 1
  for tool in iptables ip6tables; do
    from=(! -s "$gateway")
    # The published ports are on 127.0.0.1, so nothing comes from your machine with IPv6.
    [ "$tool" = iptables ] || from=()
    for chain in INPUT DOCKER-USER; do
      rule=("$chain" -i "$device" "${from[@]}" -m conntrack --ctstate NEW -j DROP)
      sudo "$tool" -C "${rule[@]}" 2>/dev/null && continue
      [ "$1" = apply ] && sudo "$tool" -I "${rule[@]}" || return 1
    done
  done
}

apply() {
  # The inner Docker starts next to this script, so it is possibly not ready.
  timeout 60 sh -c 'until docker info >/dev/null 2>&1; do sleep 1; done' || {
    echo "the Docker inside the container did not start in 60 s, see /tmp/dockerd.log" >&2
    return 1
  }
  firewall apply || {
    echo "cannot close the ports to other containers, so the services do not start" >&2
    return 1
  }
  # --wait: until the database accepts connections. Then the first query does not fail.
  "${COMPOSE[@]}" --progress quiet up --detach --wait
}

check() {
  local service running
  if firewall check; then
    echo "services-firewall: PASS (closed to other containers)"
  else
    echo "services-firewall: FAIL (other containers can reach the ports)"
  fi
  running="$("${COMPOSE[@]}" ps --services --status running 2>/dev/null)"
  for service in $("${COMPOSE[@]}" config --services); do
    if grep -qx "$service" <<<"$running"; then
      echo "service-$service: PASS (running)"
    else
      echo "service-$service: FAIL (not running: docker compose -f .devcontainer/docker-compose.yml logs $service)"
    fi
  done
}

case "${1:-apply}" in
  apply) apply ;;
  check) check ;;
  *)
    echo "usage: $0 [apply|check]" >&2
    exit 2
    ;;
esac

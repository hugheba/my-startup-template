# ADR-0027: Dev container without Compose, services inside it

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Compose started the dev container and, beside it, PostgreSQL, Adminer and Homepage ([ADR-0005](0005-devcontainer-compose-and-phase-runner.md)). Agents work in many Git worktrees at the same time, and each worktree needs its own database. With Compose, each one had four containers with fixed names and ports, and two worktrees in folders with the same name took over each other's containers. Docker-in-Docker was already in the dev container, for the local Supabase setup and for image tests.

## Decision

**`devcontainer.json` builds the Dockerfile directly, and starts one container for each worktree.**

**The services run in the Docker inside it.** `.devcontainer/docker-compose.yml` is only for that Docker. A poststart step starts the services and waits until they are ready. Code in the container uses `localhost:5432`.

**The Dockerfile reads its pins from `.devcontainer/.env` itself**, so no one writes them a second time as build arguments. That was the reason for Compose. Only the digest of the base image moves, to the `FROM` line.

**`PORT_BLOCK` moves to `devcontainer.json`**, as the default of an environment variable. The dev container publishes all ports, and only on `127.0.0.1`. `scripts/dc.sh` gives each worktree a free block.

The alternative was Compose with a different project name for each worktree. It keeps four containers for each worktree, and the dashboard could not know the ports.

## Consequences

The database, and all images and volumes of the inner Docker, are in a volume that belongs to the folder. It survives a stop and a rebuild. Each new worktree downloads the images of the services again.

Each developer does [one change by hand](../dev-container-services.md#change-from-the-compose-setup-one-time), and copies the old database if they need it. The logins stay, because the volumes keep their names.

The services stop when the dev container stops. The dev container must be privileged, as before. It is now in the default network of Docker, with the containers of other projects. So the poststart step adds firewall rules: only the gateway, which is the way from your machine, can open a connection.

`forwardPorts` now has plain port numbers. Codespaces does not support the `service:port` form that we used before.

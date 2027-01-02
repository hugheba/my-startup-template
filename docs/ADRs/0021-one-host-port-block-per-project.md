# ADR-0021: One host port block per project

- **Status:** Accepted — amended by [ADR-0027](0027-dev-container-without-compose.md): `PORT_BLOCK` is now in `devcontainer.json`, and the dev container publishes the ports.
- **Date:** 2026-12-22

## Context

The Compose stack published the fixed host ports 5432, 8080 and 8081. Two projects made from this template, or two clones of one project, could not run at the same time. The failure was also hard to read: the first start failed without a useful message, and the second start reported success with services that had no network.

## Decision

**One value, `PORT_BLOCK`, is the first three digits of every host port.** The last two digits say what the port is, and mean the same in every project. The table is in [Host ports](../dev-container-services.md#host-ports). Container ports do not change.

One variable per service (`DB_HOST_PORT`, `ADMINER_HOST_PORT`, …) was the alternative. It needs one decision per service in every clone, and the numbers have no pattern to remember.

**Blocks go from 200 to 326**, so every port stays below 32768, where Linux starts to hand out temporary ports.

**The web app is published by Compose, like the side services.** VS Code port forwarding alone does not work with the devcontainer CLI, which ignores `forwardPorts`. `forwardPorts` stays, with container port numbers, because Codespaces needs it.

**`PORT_BLOCK` is in `.devcontainer/.env`**, because Compose reads that file with no extra flag. The Dockerfile removes the line before it copies the file, so a new block does not rebuild the toolchain layers.

## Consequences

A second clone changes one line. `pnpm rename:project` asks for a block and refuses the template's own, so two projects do not start with the same ports by default. Nothing checks that a block is unused on a machine: Docker reports the conflict at start.

A forwarded port that Compose does not publish now fails `pnpm verify:dashboard`, because the dashboard would have no address for it.

Local VS Code can show two addresses for one service, the published one and its own forward. The documentation names only the published one.

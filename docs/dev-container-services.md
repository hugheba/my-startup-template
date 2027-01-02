# Ports, dashboard and database of the dev container

## Host ports

Every port that the dev container publishes on your machine is five digits: `PORT_BLOCK`, then two digits that say what it is. The default is in [`.devcontainer/devcontainer.json`](../.devcontainer/devcontainer.json). This repository uses `200`, so PostgreSQL is at `localhost:20010`. Ports **inside** the container keep their usual numbers, for example `localhost:5432`.

| Last two digits | Use                                        | Published today |
| --------------- | ------------------------------------------ | --------------- |
| `00`–`09`       | Web apps (`00` is `apps/web`)              | `00`            |
| `10`            | PostgreSQL                                 | yes             |
| `11`            | Adminer                                    | yes             |
| `12`            | Homepage (the [dashboard](#dev-dashboard)) | yes             |
| `13`            | Mail test inbox                            | no              |
| `20`–`29`       | Supabase development                       | no              |
| `30`–`59`       | Supabase test stacks                       | no              |
| `60`–`69`       | Debuggers                                  | no              |
| `70`            | Metro                                      | no              |
| `71`            | Expo web                                   | no              |

- **Each project needs its own unused block, from 200 to 326.** Above 326 the ports reach 32768, where Linux starts to hand out temporary ports. `pnpm rename:project` asks for the block and does not accept the template's own.
- **Publish a port only when a person needs it on their machine**, and always as `"127.0.0.1:${localEnv:PORT_BLOCK:200}NN:<container port>"` in `appPort`. Without `127.0.0.1` Docker publishes on every network interface.
- **Two worktrees or clones at the same time:** use [`scripts/dc.sh`](dev-container-commands.md), which gives each one its own block from 330. Without it, set the variable for the start: `PORT_BLOCK=201 devcontainer up --workspace-folder .`. For VS Code, set it in the shell from which you start VS Code. The block belongs to the container: to change it, [build the container again](#build-the-container-again).

**How the web app reaches your machine.** The dev container publishes port 3000, so <http://localhost:20000> works with the devcontainer CLI and with VS Code. In the container `pnpm dev` listens on all addresses, because Docker cannot publish `127.0.0.1` of a container. On your machine it listens only on `127.0.0.1`, so other computers in the network cannot open it. The variable `DEV_HOST` makes the difference. The CLI does not read `forwardPorts`. Local VS Code does, so it can also open a second address with the container port number (`localhost:3000`, or another free port if that one is busy). Both reach the same server; use the `PORT_BLOCK` address, because it does not move. In Codespaces a published port does not reach your browser: use the **Ports** panel, which `forwardPorts` fills.

### When a host port is already in use

The first start fails with `Bind for 127.0.0.1:20012 failed: port is already allocated`. Docker then keeps a container that cannot start. Stop the program that has the port, or choose a free `PORT_BLOCK`, and build the container again.

On macOS a program that is not a container can hold the port without an error from Docker. The page then shows that program: `lsof -nP -iTCP:<port> -sTCP:LISTEN` names it.

### Build the container again

In VS Code: **Dev Containers: Rebuild Container**. In a terminal:

```bash
devcontainer up --workspace-folder . --remove-existing-container
```

The database, the logins and the caches stay. They are in volumes.

## Dev dashboard

**<http://localhost:20012> lists everything this container runs.** One page of tiles — every forwarded port, with a live up/down dot for the HTTP ones. It is a service ([Homepage](https://gethomepage.dev)) in the dev container, not an editor extension, so it works in Codespaces, in a plain browser, and for anyone not using VS Code.

**Tiles are generated from `forwardPorts` + `portsAttributes` in `.devcontainer/devcontainer.json`** — not from `package.json`. That is the point: this container runs Node, JVM (Quarkus), Rust and Python apps, and `forwardPorts` is the one place all of them declare a port in the same syntax. A Quarkus dev server gets a tile by being forwarded and labelled, with nothing Node-specific involved.

To add a service to the dashboard:

```jsonc
// .devcontainer/devcontainer.json
"appPort": [
  // ... see "Host ports" for the last two digits
  "127.0.0.1:${localEnv:PORT_BLOCK:200}01:9000"
],
"forwardPorts": [3000, 5432, 8080, 8081, 9000],
"portsAttributes": {
  "9000": { "label": "Quarkus dev", "protocol": "http" }
}
```

```bash
pnpm dashboard:sync   # regenerate; commit the result
```

**A service in `.devcontainer/docker-compose.yml`** also needs `ports: ['<port>:<container port>']` there. That publishes it in the dev container, and `appPort` publishes it on your machine. A dev server must listen on `0.0.0.0` in the container. A forwarded port that `appPort` does not publish fails `pnpm verify:dashboard`.

**Tile links follow `PORT_BLOCK`.** The generated file holds `{{HOMEPAGE_VAR_PORT_BLOCK}}`, and Homepage replaces it when it reads the file, so a second worktree needs no regeneration. The limit is Codespaces: the links name `localhost`, so open the services from the **Ports** panel there.

- **`label` is required.** A forwarded port without one fails the generator rather than becoming an anonymous tile.
- **`portsAttributes` keys must match the `forwardPorts` entry.** A mismatch loses the label rather than warning.
- **`protocol: "http"` makes a tile clickable and monitored.** Omit it for non-HTTP services — a browser link to Postgres is noise, so it renders as an informational tile instead.
- **Only standard devcontainer.json fields are used.** Custom keys would work at runtime but leave a permanent schema warning in that file, so the generator takes the service names from `docker-compose.yml`.
- **`pnpm verify:dashboard` gates drift**, as a step in the required `Lint + Typecheck + Build + Test` job. The generated `services.yaml` is committed, so it can go stale the moment someone forwards a port without regenerating — and a stale dashboard is worse than none, because it is confidently wrong about where a service lives. `bookmarks.yaml` is excluded: it is generated from the `origin` remote and differs per fork by design, so gating it would fail CI for everyone who forks this template.
- **Anything that is not a forwarded port** goes in `.devcontainer/homepage/services.extra.yaml`, appended verbatim and never clobbered by a regeneration.

**Homepage's host validation is turned off (`HOMEPAGE_ALLOWED_HOSTS: '*'`), and that is deliberate.** It refuses any request whose `Host` it does not recognise, rendering `Error: Host validation failed` instead of the dashboard. An explicit list cannot be written here, because the host you reach it on is not knowable when the file is committed: `localhost:20012` locally (or another block), a generated `<name>-8081.app.github.dev` in Codespaces, and whatever port a VS Code forward gets. The protection targets internet-exposed instances; this one is published on `127.0.0.1` only and, in Codespaces, sits behind that platform's auth. Changing it requires the container to be **recreated, not restarted** — a restart keeps the old environment, so the error does not change and the fix looks like it failed.

Two more details that look like bugs if you meet them cold. Each tile carries **two different hosts**: `href` is opened by _your browser_, on your machine, so it is `localhost:<host port>`; `siteMonitor` is fetched by the _Homepage container_, where `localhost` means Homepage itself — so it uses the name of the service, or `host.docker.internal` for a dev server. Get them the wrong way round and the tile either never opens or sits permanently grey. And the config volume is **not** mounted read-only: Homepage writes a `logs/` directory and a `kubernetes.yaml` into its own config dir on boot, and mounted `:ro` it crash-loops on `ENOENT: mkdir '/app/config/logs'` while still answering HTTP — so it looks up and renders nothing. Both artefacts are gitignored.

**Why this and not a drag-and-drop dashboard** (Homarr, Dashy): the board is committed YAML, so it ships with the template, arrives populated in a fork, and shows up in the diff of the PR that changed it. A board stored in a container database is none of those and starts empty for everyone who clones. Homarr is the better choice if you want each developer arranging their own layout — that is its native model, and YAML would fight you.

## Database

**PostgreSQL runs inside the dev container and is ready when your terminal opens.** Nothing to start by hand: each start of the container starts the services in [`docker-compose.yml`](../.devcontainer/docker-compose.yml), in the Docker inside the container, and waits for the database.

| Thing                         | Value                                                            |
| ----------------------------- | ---------------------------------------------------------------- |
| Host **inside** the container | `localhost:5432`                                                 |
| Host **from your machine**    | `localhost:20010` (only from your machine, not from the network) |
| User / password               | `postgres` / `postgres` — local only, not a secret               |
| Database name                 | `postgres`                                                       |
| Connection string             | `postgresql://postgres:postgres@localhost:5432/postgres`         |
| Web UI                        | <http://localhost:20011> (Adminer, server `db`)                  |
| Data                          | Volume `pgdata` of the inner Docker. Each worktree has its own.  |

The data stays when the container stops and when you build it again. In the container, these commands work on the services:

```bash
docker compose -f .devcontainer/docker-compose.yml ps
docker compose -f .devcontainer/docker-compose.yml logs db
docker compose -f .devcontainer/docker-compose.yml down -v   # deletes the database
bash .devcontainer/scripts/poststart.d/002-services.sh       # starts the services again
```

**To run without PostgreSQL and Adminer**, for example because the project uses another database, run `docker compose -f .devcontainer/docker-compose.yml down` in the container, set `COMPOSE_PROFILES=` (empty) in [`.devcontainer/.env`](../.devcontainer/.env), and start the services again. The data stays. To remove the two dashboard tiles also, delete `5432` and `8080` from `forwardPorts` and `portsAttributes`, delete the `Reference` group in `services.extra.yaml`, and run `pnpm dashboard:sync`.

### Change from the Compose setup, one time

Before, Compose started the dev container, and PostgreSQL ran beside it. Do this one time in each folder that has the old containers. `<folder>` is the name of the folder in lower case.

```bash
docker compose -p <folder>_devcontainer down        # never with -v: that deletes the old data
devcontainer up --workspace-folder .                # or reopen the folder in VS Code
```

Without the first line, the old containers keep the ports, and the CLI starts the old container again. The logins of Claude and `gh` and the Gortex data stay, because the volumes have the same names. **The new database is empty.** To copy the old data into it, run this on your machine:

```bash
docker run --detach --name old-db --volume <folder>_devcontainer_pgdata:/var/lib/postgresql/data postgres:17
docker exec old-db pg_dump -U postgres -Fc postgres > old-db.dump    # if it is not ready, try again
docker rm --force old-db
psql_in() { docker exec -i "$(docker ps -q --filter "label=devcontainer.local_folder=$PWD")" "$@"; }
psql_in docker exec -i devcontainer-db-1 pg_restore -U postgres -d postgres --clean --if-exists < old-db.dump
```

Look at the new data, and then delete `old-db.dump`. Nothing deletes the old volume `<folder>_devcontainer_pgdata`. Keep it until you are sure.

**Postgres major 17 tracks Supabase**, which is this template's recommended hosted path — their self-hosted default moved 15 → 17 in June 2026. Matching majors means the same SQL, extensions and dump/restore behaviour in both places. Bump it **by hand**, together with whatever Supabase runs: a Postgres major upgrade is a data migration, not a version bump.

**The database is named `postgres` on purpose.** A Supabase connection string ends in `/postgres`, so keeping the name locally means local and hosted differ only in host and password — same migrations, same dumps, same `DATABASE_URL` shape, no rename step. Do not rename it per environment; the environment is distinguished by the host, not by the database name.

**Adminer is a container, not an editor extension**, so it works identically in Codespaces, in a browser, and for anyone not using VS Code, and carries no licence tier. Verified driver list for the pinned image, read off its own login page: **MySQL/MariaDB, PostgreSQL, SQLite, MS SQL, Oracle (beta)**. Elasticsearch, MongoDB and Redis are **plugins**, not built in — they mount into `/var/www/html/plugins-enabled` and are a real step to add. No free tool currently covers Postgres + Elasticsearch + Redis in one UI; `dbgate/dbgate` (GPL-3) is the alternative if Redis and MongoDB matter more than Elasticsearch.

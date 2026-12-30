# Ports, dashboard and database of the dev container

## Host ports

Every port that this stack publishes on your machine is five digits: `PORT_BLOCK`, then two digits that say what it is. `PORT_BLOCK` is one line in [`.devcontainer/.env`](../.devcontainer/.env). This repository uses `PORT_BLOCK=200`, so PostgreSQL is at `localhost:20010`. Ports **inside** the containers keep their usual numbers.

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
- **Publish a port only when a person needs it on their machine**, and always as `'127.0.0.1:${PORT_BLOCK:-200}NN:<container port>'`. Without `127.0.0.1` Docker publishes on every network interface.
- **A second clone changes only `PORT_BLOCK`.** Give its folder a different name too: Compose names the project after the folder (`<folder>_devcontainer`), and two clones with the same folder name take over each other's containers. The change does not rebuild the image. If the stack already exists, recreate it as shown below.
- **Start a clone from its own folder.** A `PORT_BLOCK` in your shell wins over the file, and an activated mise exports the one of the folder you are in. So `devcontainer up --workspace-folder ../other-clone` starts the other clone on this clone's block.

**How the web app reaches your machine.** `docker-compose.yml` publishes port 3000 of `app`, so <http://localhost:20000> works with the devcontainer CLI and with VS Code. The CLI does not read `forwardPorts`. Local VS Code does, so it can also open a second address with the container port number (`localhost:3000`, or another free port if that one is busy). Both reach the same server; use the `PORT_BLOCK` address, because it does not move. In Codespaces a published port does not reach your browser: use the **Ports** panel, which `forwardPorts` fills.

### When a host port is already in use

The first start fails. The devcontainer CLI shows only `An error occurred starting Docker Compose up`; Compose itself says `Bind for 127.0.0.1:20012 failed: port is already allocated`. **Do not only start it again.** A second start can report success while `db` and `homepage` have no network, and then the `app` container cannot resolve `db`. Set a free `PORT_BLOCK`, or stop the program that holds the port, and then recreate the stack:

```bash
docker compose -p <folder>_devcontainer down   # keeps the database; `down -v` deletes it
devcontainer up --workspace-folder .           # or reopen the folder in VS Code
```

On macOS a program that is not a container can hold the port without an error from Docker. The page then shows that program: `lsof -nP -iTCP:<port> -sTCP:LISTEN` names it.

## Dev dashboard

**<http://localhost:20012> lists everything this container runs.** One page of tiles — every forwarded port, with a live up/down dot for the HTTP ones. It is a sidecar ([Homepage](https://gethomepage.dev)), not an editor extension, so it works in Codespaces, in a plain browser, and for anyone not using VS Code.

**Tiles are generated from `forwardPorts` + `portsAttributes` in `.devcontainer/devcontainer.json`** — not from `package.json`. That is the point: this container runs Node, JVM (Quarkus), Rust and Python apps, and `forwardPorts` is the one place all of them declare a port in the same syntax. A Quarkus dev server gets a tile by being forwarded and labelled, with nothing Node-specific involved.

To add a service to the dashboard:

```jsonc
// .devcontainer/devcontainer.json
// A bare number is a port in the WORKSPACE container. A sidecar must be
// written "service:port" — see the warning below.
"forwardPorts": [3000, "db:5432", "adminer:8080", "homepage:8081", 9000],
"portsAttributes": {
  "9000": { "label": "Quarkus dev", "protocol": "http" }
}
```

```yaml
# .devcontainer/docker-compose.yml, service `app` — see "Host ports" for the digits
ports:
  - '127.0.0.1:${PORT_BLOCK:-200}01:9000'
```

```bash
pnpm dashboard:sync   # regenerate; commit the result
```

**A sidecar written as a bare port number is silently unreachable** through a forward. In a Compose devcontainer a bare number always means a port in the _primary_ container, so `8080` forwards from `app` — where nothing listens — while Adminer sits perfectly healthy in its own container answering on `adminer:8080`. Nothing errors. This template shipped that bug, and it is the reason the generator cross-checks each entry against `docker-compose.yml`: a forwarded port that Compose does not publish in the `PORT_BLOCK` form fails `pnpm verify:dashboard`.

**Tile links follow `PORT_BLOCK`.** The generated file holds `{{HOMEPAGE_VAR_PORT_BLOCK}}`, and Homepage replaces it when it reads the file, so a second clone needs no regeneration. The limit is Codespaces: the links name `localhost`, so open the services from the **Ports** panel there.

- **`label` is required.** A forwarded port without one fails the generator rather than becoming an anonymous tile.
- **`portsAttributes` keys must match the `forwardPorts` entry exactly**, `service:` prefix included. `"8080"` and `"adminer:8080"` are different keys, and a mismatch loses the label rather than warning.
- **`protocol: "http"` makes a tile clickable and monitored.** Omit it for non-HTTP services — a browser link to Postgres is noise, so it renders as an informational tile instead.
- **Only standard devcontainer.json fields are used.** Custom keys would work at runtime but leave a permanent schema warning in that file, so the generator cross-checks against `docker-compose.yml` instead.
- **`pnpm verify:dashboard` gates drift**, as a step in the required `Lint + Typecheck + Build + Test` job. The generated `services.yaml` is committed, so it can go stale the moment someone forwards a port without regenerating — and a stale dashboard is worse than none, because it is confidently wrong about where a service lives. `bookmarks.yaml` is excluded: it is generated from the `origin` remote and differs per fork by design, so gating it would fail CI for everyone who forks this template.
- **Anything that is not a forwarded port** goes in `.devcontainer/homepage/services.extra.yaml`, appended verbatim and never clobbered by a regeneration.

**Homepage's host validation is turned off (`HOMEPAGE_ALLOWED_HOSTS: '*'`), and that is deliberate.** It refuses any request whose `Host` it does not recognise, rendering `Error: Host validation failed` instead of the dashboard. An explicit list cannot be written here, because the host you reach it on is not knowable when the file is committed: `localhost:20012` locally (or another block), a generated `<name>-8081.app.github.dev` in Codespaces, and whatever port a VS Code forward gets. The protection targets internet-exposed instances; this one is published on `127.0.0.1` only and, in Codespaces, sits behind that platform's auth. Changing it requires the container to be **recreated, not restarted** — a restart keeps the old environment, so the error does not change and the fix looks like it failed.

Two more details that look like bugs if you meet them cold. Each tile carries **two different hosts**: `href` is opened by _your browser_, outside the container network, so it is `localhost:<host port>`; `siteMonitor` is fetched by the _Homepage container_, inside that network, where `localhost` means Homepage itself — so it must use the Compose service name. Get them the wrong way round and the tile either never opens or sits permanently grey. And the config volume is **not** mounted read-only: Homepage writes a `logs/` directory and a `kubernetes.yaml` into its own config dir on boot, and mounted `:ro` it crash-loops on `ENOENT: mkdir '/app/config/logs'` while still answering HTTP — so it looks up and renders nothing. Both artefacts are gitignored.

**Why this and not a drag-and-drop dashboard** (Homarr, Dashy): the board is committed YAML, so it ships with the template, arrives populated in a fork, and shows up in the diff of the PR that changed it. A board stored in a container database is none of those and starts empty for everyone who clones. Homarr is the better choice if you want each developer arranging their own layout — that is its native model, and YAML would fight you.

## Database

**Postgres runs as a sidecar and is already up when your terminal opens.** Nothing to start by hand; the `app` container waits on its healthcheck, so the first query of a session cannot race first-boot `initdb`.

| Thing                         | Value                                                     |
| ----------------------------- | --------------------------------------------------------- |
| Host **inside** the container | `db` (the Compose service name)                           |
| Host **from your machine**    | `localhost:20010` (bound to loopback only)                |
| User / password               | `postgres` / `postgres` — local only, not a secret        |
| Database name                 | `postgres`                                                |
| Connection string             | `postgresql://postgres:postgres@db:5432/postgres`         |
| Web UI                        | <http://localhost:20011> (Adminer, also a sidecar)        |
| Data                          | Named volume `pgdata`; wipe with `docker compose down -v` |

**To run without PostgreSQL and Adminer**, for example because the project uses another database, set `COMPOSE_PROFILES=` (empty) in [`.devcontainer/.env`](../.devcontainer/.env), and then [recreate the stack](#when-a-host-port-is-already-in-use). The same applies when you turn them on again: a change does not reach a stack that already exists. The two services are in the Compose profile `postgres`, which that line turns on by default. The `pgdata` volume stays, so the data is kept. To remove the two dashboard tiles also, delete `db:5432` and `adminer:8080` from `forwardPorts` and `portsAttributes`, delete the `Reference` group in `services.extra.yaml`, and run `pnpm dashboard:sync`. As with `PORT_BLOCK`, a `COMPOSE_PROFILES` in your shell wins over the file.

**Postgres major 17 tracks Supabase**, which is this template's recommended hosted path — their self-hosted default moved 15 → 17 in June 2026. Matching majors means the same SQL, extensions and dump/restore behaviour in both places. Bump it **by hand**, together with whatever Supabase runs: a Postgres major upgrade is a data migration, not a version bump.

**The database is named `postgres` on purpose.** A Supabase connection string ends in `/postgres`, so keeping the name locally means local and hosted differ only in host and password — same migrations, same dumps, same `DATABASE_URL` shape, no rename step. Do not rename it per environment; the environment is distinguished by the host, not by the database name.

**Adminer is a container, not an editor extension**, so it works identically in Codespaces, in a browser, and for anyone not using VS Code, and carries no licence tier. Verified driver list for the pinned image, read off its own login page: **MySQL/MariaDB, PostgreSQL, SQLite, MS SQL, Oracle (beta)**. Elasticsearch, MongoDB and Redis are **plugins**, not built in — they mount into `/var/www/html/plugins-enabled` and are a real step to add. No free tool currently covers Postgres + Elasticsearch + Redis in one UI; `dbgate/dbgate` (GPL-3) is the alternative if Redis and MongoDB matter more than Elasticsearch.

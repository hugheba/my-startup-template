# The local Supabase stack

PostgreSQL 17, auth, storage, API, Studio and a mail test inbox. The stack runs in the Docker inside the dev container and needs no Supabase account. Start it by hand:

```bash
pnpm supabase start      # the first start downloads about 1.5 GB
pnpm supabase status     # URLs and keys
pnpm supabase db reset   # empty database, then migrations and seed.sql
pnpm test:supabase       # tests of the running stack; does not reset your data
pnpm supabase stop       # keeps the data
```

| Thing                          | Value                                                     |
| ------------------------------ | --------------------------------------------------------- |
| Studio                         | <http://localhost:20023>                                  |
| Mail test inbox                | <http://localhost:20013>; no mail leaves the machine      |
| API, **in** the container      | `http://127.0.0.1:54321`; not published                   |
| Database, **in** the container | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Local user                     | `demo@example.com` / `demo-password`, from `seed.sql`     |
| Settings                       | [`supabase/config.toml`](../supabase/config.toml)         |

**A new table needs three things in its migration:** `enable row level security`, a `grant` for the role, and a policy. Without the grant the API refuses the table; hosted projects do the same. Copy the shape of `notes`, and create the file with `pnpm supabase migration new <name>`.

**Two kinds of tests.** [`rls.test.sql`](../supabase/tests/rls.test.sql) checks the row level security rules in the database: add a case for each table. [`api.test.mjs`](../supabase/tests/api.test.mjs) checks what a user can do through the API. `pnpm test:supabase` runs both.

**The local keys are the same for everyone.** They are not secrets, and they must never reach a hosted environment. The secret key ignores row level security: do not use it in the app. Do not publish the API port or the database port.

**A second stack for tests** needs its own name and ports, for example `SUPABASE_PROJECT_ID=app-test SUPABASE_API_PORT=54421 SUPABASE_DB_PORT=54422 SUPABASE_DB_SHADOW_PORT=54420 SUPABASE_LOCAL_SMTP_PORT=54424 SUPABASE_STUDIO_ENABLED=false pnpm supabase start`.

**The Supabase CLI (Command-Line Interface) version is exact in `package.json`, and it selects the image tags** ([ADR-0022](ADRs/0022-supabase-cli-selects-images-by-tag.md)). Supabase recommends an empty local database for an update: save your data, then run `pnpm supabase stop --no-backup`, which deletes it.

The PostgreSQL and Adminer sidecars of the template are off (`COMPOSE_PROFILES` in [`.devcontainer/.env`](../.devcontainer/.env)). Their volume `pgdata` stays until you delete it.

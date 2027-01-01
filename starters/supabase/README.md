# Supabase starter

`pnpm starter:supabase` replaces PostgreSQL and Adminer with a local Supabase stack: database, auth, storage, API, Studio and a mail test inbox. It is optional, and it needs no Supabase account. Until you run it, it adds no dependency, container or application code.

Run it on a clean Git tree. It changes nothing if the tree is not clean, if a file that it adds exists, or if a line that it edits was changed. Then review the diff, commit it, and recreate the dev container. After that, `docs/supabase.md` has the details.

A project that does not want it can delete this folder, `.github/workflows/supabase.yml` and the script in `package.json`.

## What is in this folder

| Path             | What `apply.mjs` does with it                                       |
| ---------------- | ------------------------------------------------------------------- |
| `files/`         | copies it to the root                                               |
| `changes.patch`  | applies it to files that exist: ports, dashboard, MCP servers, docs |
| `package.json`   | copies its scripts and dependencies to the root `package.json`      |
| `apply.test.mjs` | nothing: it tests `apply.mjs` on a copy of this repository          |

At the end, `apply.mjs` deletes this folder: the project then owns the result.

## When the patch no longer applies

The `Supabase` workflow applies the starter to a clean checkout on each pull request. It fails when a pull request changes a line near an edit in `changes.patch`. To make the patch again: apply the edits to a copy of the repository by hand, run `pnpm dashboard:sync` and `pnpm format` there, and write the output of `git diff` to `changes.patch`.

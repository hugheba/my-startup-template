# ADR-0022: The Supabase CLI selects its images by tag

- **Status:** Accepted — amends [ADR-0006](0006-exact-dependency-pinning.md)
- **Date:** 2026-12-23

## Context

The optional [Supabase starter](../../AGENTS.md#supabase-starter) runs the local stack with the Supabase CLI (Command-Line Interface). The CLI has a built-in list of image tags, for example `public.ecr.aws/supabase/postgres:<version>`, and pulls them by tag. It has no setting for a digest.

[ADR-0006](0006-exact-dependency-pinning.md) and [AGENTS.md, "Sidecar images"](../../AGENTS.md#sidecar-images) require a digest for each image, because a tag can move.

## Decision

**Pin the exact CLI version, and accept the tags that it selects.** `pnpm-lock.yaml` records the integrity hash of the CLI package, so two people on one commit run the same CLI and ask for the same tags.

The exception is only for images that the Supabase CLI starts. Compose images keep their digests, and `pnpm verify:deps` still checks them.

Two alternatives were rejected:

- **Our own Compose file with the Supabase images and digests.** We would maintain about eight images and their configuration by hand, and the CLI commands for migrations and tests expect the stack that the CLI starts.
- **A check that compares the pulled digests with a committed list.** It gives a real guarantee, but the list must change with each CLI update, for two processor architectures. The stack holds only local test data.

## Consequences

If Supabase moves a tag, two people can get different images on the same commit, and no gate here reports it. The images run in the inner Docker of the dev container or on a CI runner, with local test data and no production credentials.

A CLI update can change every image, including PostgreSQL. Read the CLI release notes before you accept one. The PostgreSQL major version stays in `supabase/config.toml`.

Reconsider this decision if the CLI gets support for digests.

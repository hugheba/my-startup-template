# Structure and generators for coding agents: what the sources say

**Date of this search: 2026-12-30.** The search will be repeated. Read ["Repeat this search"](#repeat-this-search) first, and add a line to [the log](#log).

The question: which rules and tools make a coding agent put code in the correct place, with fewer tokens? The decision that follows from it is [ADR-0024](ADRs/0024-app-structure-rules-and-generators.md).

## Findings

### Let code do the work that code can do

- **Stripe** mixes fixed code steps, such as "Run configured linters" and "Push changes", with agent steps. In their experience, code for small decisions that they can expect "saves tokens (and CI costs) at scale". They give no number. ([Stripe, 2026-02-19][stripe])
- **Anthropic** says that prepared scripts "are more reliable than generated code" and "save tokens". ([Skill authoring best practices][skills])
- **Nx** says that generators give "identical, predictable output every time", and that the agent decides what to generate and where. Nx sells this tool, so this is a claim of a vendor. ([Nx, 2026-02-12][nx])
- **Spotify** calls its standard way to build something the "opinionated and supported" path. This is from 2020 and is about people, not agents. ([Spotify, Golden Paths][paths])

### Let a check find the mistake, and say how to correct it

- **OpenAI** enforces layers and names with "custom linters and structural tests". They write the error messages "to inject remediation instructions into agent context". ([OpenAI, Harness engineering][openai])
- **Spotify** runs its verifiers before a pull request opens, in Claude Code with the stop hook. Many of them return only "the most relevant error messages". ([Spotify, 2025-12-09][verify])
- **Claude Code hooks** give "deterministic control": the action always happens, and the model does not choose. ([Hooks guide][hooks])

### Keep the instructions short, and do not depend on them

- **A study of context files** (AGENTS.md and similar) found no general improvement in success, and more than 20% more cost on average. Agents follow the instructions well, but repository overviews do not help. Files that developers wrote did a little better (+2.4%), but that result is not statistically significant. ([arXiv 2602.11988, version 3][study])
- **OpenAI** uses a "roughly 100 lines" AGENTS.md as a map to other documents. ([OpenAI][openai])
- **Vercel** found that the agent never used an available skill in 56% of its test cases. An instruction to use the skill raised this to more than 95% use, and the pass rate from 53% to 79%. An index of the documentation in AGENTS.md got 100%. The tests are about new Next.js functions, so they show little about other work. ([Vercel, 2026-01-27][vercel])

### Structure by feature

- **Next.js** is "unopinionated" about how you organize project files. ([Project structure][next])
- **Bulletproof React** puts most code in `features/`, with imports in one direction: shared code, features, app. It enforces this with `import/no-restricted-paths` and does not recommend imports between features. Its example lists each feature by hand. We read the folders from the disk. ([Project structure][bulletproof])
- **Shopify shows the limit.** A package with no violations of the dependency rules still did not start when only its own code was loaded. After that, its tests found more problems. A list of old violations let them block only the new ones. ([Shopify, 2024-02-07][shopify])

### What the tools really do

Checked in the source code and by running them on 2026-12-30:

- **`turbo gen` does not use the installed `@turbo/gen`** (2.11.17). It runs `pnpm dlx @turbo/gen@<version>` and allows the install script of esbuild. The [guide][turbo] says only that you install the package for its types. The package has its own command, `gen`, which reads the same configuration.
- **`--args` needs one value for each prompt.** For a missing value, the tool asks a question, and an agent cannot answer it. `scripts/gen.mjs` stops with an error first. A prompt with a `when` function cannot take a value from `--args`. The `validate` function of a prompt does run.
- **Plop does not overwrite a file**, but it stops at the first file that exists, after it wrote the files before it. Our generators look at all files first.
- **`import/no-restricted-paths` passes in silence** when it cannot find the imported file, for example behind the `@/` alias. It needs a resolver. It also does not see `import(name)` with a variable, or the type form `import('…').Name`.
- **Next.js handles `server-only` itself**, and the package is optional ([documentation][server]). Vitest does not know it, so `vitest.config.ts` has an alias.

## Recommendations

| Recommendation                                                          | State                      |
| ----------------------------------------------------------------------- | -------------------------- |
| Folders by feature, and imports in one direction, as lint errors        | Done, ADR-0024             |
| Each lint message says how to correct the problem                       | Done, ADR-0024             |
| Generators for the standard parts, and a CI check for the templates     | Done, ADR-0024             |
| Keep the tests as the final proof. A rule sees imports, not behaviour   | Done, ADR-0023             |
| One command that runs all checks and shows only the errors              | Next pull request          |
| Run that command from a stop hook, so that it does not depend on memory | Next pull request          |
| Make AGENTS.md short: a map, and only rules that no tool can enforce    | Next pull request          |
| Put a rule that must hold in a check, not in a skill                    | Use this for each new rule |

## Limits

- **We found no independent measurement of what generators save.** Stripe, Anthropic and Nx say that they save tokens or help, without numbers. We did not measure it here.
- Most sources are companies that write about their own work, and some of them sell the tool. Only the arXiv paper is a study with a method. It is about Python code, and it is a preprint.
- Spotify and Stripe are large companies. This template is one small app.
- We opened every source on the date above. No source failed to open.

## Repeat this search

1. Open each source again. Correct what changed, and look for a newer version of the arXiv paper.
2. Search for: a measurement of generators or templates with coding agents; new studies of AGENTS.md and skills; what `turbo gen` does with an installed `@turbo/gen`.
3. Look at the three packages that ADR-0024 did not choose, and at ESLint 10 support in `eslint-plugin-import`.
4. Change the date at the top, and add a line to the log.

## Log

| Date       | What was done                                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-30 | First search. All 14 sources opened and read. Added to the first notes: the Vercel result with an instruction, and the behaviour of `turbo gen`, Plop and the import rule. |

[stripe]: https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2
[skills]: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
[nx]: https://nx.dev/blog/nx-ai-agent-skills
[paths]: https://engineering.atspotify.com/2020/08/how-we-use-golden-paths-to-solve-fragmentation-in-our-software-ecosystem
[openai]: https://openai.com/index/harness-engineering/
[verify]: https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3
[hooks]: https://code.claude.com/docs/en/hooks-guide
[study]: https://arxiv.org/abs/2602.11988
[vercel]: https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals
[next]: https://nextjs.org/docs/app/getting-started/project-structure
[bulletproof]: https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md
[shopify]: https://shopify.engineering/a-packwerk-retrospective
[turbo]: https://turborepo.dev/docs/guides/generating-code
[server]: https://nextjs.org/docs/app/getting-started/server-and-client-components

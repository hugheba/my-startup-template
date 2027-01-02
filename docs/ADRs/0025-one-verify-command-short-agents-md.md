# ADR-0025: One verify command, a stop hook and a short AGENTS.md

- **Status:** Accepted, amends [ADR-0015](0015-agents-md-single-source-of-truth.md)
- **Date:** 2026-12-30

## Context

To check a change, an agent had to know ten commands and read all of their output. `AGENTS.md` had 582 lines, and every tool loads it for every task. [The research notes](../agent-structure-research.md) say that long instructions cost more and do not clearly help, and that a check is more reliable than an instruction.

## Decision

**`pnpm verify` runs the fast checks of CI and prints only failures.** `ci.yml` is the list: the command reads it. A second list would become different, and a check that compares two lists is more code than a check that reads one. The result is that each fast step in `ci.yml` is one plain command.

**A Claude Code stop hook runs it.** The hook sends the agent back one time after a failure, and never two times in a row. Without that limit, an agent that cannot correct a problem would continue without end. A problem of the computer, for example missing packages, sends it back one time in a session. The hook compares the files with the start of the session, so a question about the code costs no checks.

**`AGENTS.md` is short: commands, rules that no check can find, and links.** The details moved to `docs/` with no change in the text. ADR-0015 said that every rule belongs in `AGENTS.md`. Now it says where the rule is. There is still one source for all tools, and there are still no files for one tool or one folder.

### Alternatives considered

- **Checks defined in a script that CI calls.** Also one list, but a CI job then shows one large step, and the reasons beside each step in `ci.yml` get lost.
- **The hook after each edit.** The checks see code that is half ready, and they run many more times.
- **More than one try in the hook.** The agent can correct more, but a task that cannot pass costs more tokens. One try is the limit that the documentation shows.

## Consequences

- An agent must open a second document for a detail. If it does not, it can miss a rule. The rules that matter most are therefore in `AGENTS.md` too, in one line each, and those lines must stay correct.
- The hook adds approximately 10 to 30 seconds to each stop after a change. CI stays the final check, because other tools have no hook and a person can turn it off.

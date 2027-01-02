# ADR-0028: The pre-commit hook hides the secret too

- **Status:** Accepted, amends [ADR-0018](0018-one-secret-scanner-three-positions.md)
- **Date:** 2027-01-02

## Context

ADR-0018 left `--redact` out of the pre-commit hook: a finding was on your own terminal, and to see the value was the point. Now AI agents make many of the commits. They read the output of the hook, and it stays in their logs.

## Decision

**The hook passes `--redact`, like CI.** It still prints the file, the line and the rule.

## Consequences

- To see the value, open the file at that line.
- `--no-color` must stay with it. With colours, gitleaks 8.30.1 also prints 20 characters on each side of a finding, and a second secret on the same line can show.

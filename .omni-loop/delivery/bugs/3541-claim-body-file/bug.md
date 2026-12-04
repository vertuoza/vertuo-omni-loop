# Bug 3541: a sub-PR opened with another concurrent PRD's claim text (shared scratch body file)

## Triage

- **Domain:** the delivery loop: `/omni:pr`'s Claim mode (a slice's draft sub-PR), as `/omni:wave` and `/omni:ultra-wave` run it
- **Risk:** medium — two PRDs built side by side on one runner can open a slice's sub-PR with the other PRD's claim text, tying the slice to the wrong PRD; a later run notices and restores it, at the cost of lost runs.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/pr-claim-body-file.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected '\n## Claim\n\nClaim mode takes one sl…' to match /mktemp/

## Fix

Two builds on one runner claimed their slice `s1` with the body written to the same fixed file, `/tmp/s1.md`; one build retried its `gh pr create` on the file the other had just written, so its sub-PR opened naming the other PRD. `/omni:pr`'s Claim mode now makes the body file with `mktemp`, writes it in the same command as every `gh pr create` that reads it (a retry included), and reads the opened sub-PR's body back, rewriting it when it does not start with its own PRD's link line.

## Guard

The reproduction keeps the Claim mode's three rules in the skill's text (an own file, written with the command that reads it, read back after the open). No cheaper check would have caught it: the fixed path was the agent's choice, never text in the kit.

## Mutation

mutation: no changed core file against origin/main (7dea5e6e): nothing to mutate

## Still open

- A claim of the same run was committed with `git commit --no-verify`, skipping the repository's commit hook the briefing says never to bypass.

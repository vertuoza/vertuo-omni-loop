# Bug 3402: /omni:bug-fix skips red as "runs in CI only" without running the repository's one-file command

## Triage

- **Domain:** the bug-fix skill — proving red (`kit/plugin/skills/bug-fix/SKILL.md`, step 7)
- **Risk:** medium — a bug fix whose reproduction needs a harness (a browser, a database) can skip red without trying, and its proof ends at level D; the workaround is a person running the reproduction by hand
- **Regression:** new bug — no evidence this ever worked: the "cannot run in this session" escape has asked nothing before the sentence since PRD 556

## Reproduction

- **File:** `kit/test/bug-fix-proof.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [ …(6) ] to deeply equal [] — step 7 lacks "first run the narrowest command the repository documents for one test or one file"

## Fix

Step 7's "It cannot run in this session" let an agent write `Red not proven here — <why>; CI is the proof` with any why, "the tests run in CI only" included, without running anything. It now runs the narrowest command the repository documents for one test or one file first, installs a missing browser through the repository's own Playwright (as `omni before-after` fetches its Chromium), and writes the sentence only when that command cannot run, its why naming the command run and the harness its output says is missing. Level C's reason in `## Proof` carries that why.

## Guard

The reproduction: a test reading step 7 and step 12's reason table, which fails on the default branch.

## Mutation

mutation: no changed core file against origin/main (e9e89976): nothing to mutate

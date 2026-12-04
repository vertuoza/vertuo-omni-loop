# Bug 3558: /omni:bug-fix reports already-fixed when its reproduction passes without the exact steps

## Triage

- **Domain:** kit: the `/omni:bug-fix` skill, stop rule 3 and its outcome word (`kit/plugin/skills/bug-fix/SKILL.md`)
- **Risk:** medium — a person on the Omni page sees a bug marked Done and already fixed when nobody proved it, and nobody is asked for the missing steps; workaround: read the job's log and the issue comment (Jev, 0.60)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/bug-fix-missing-steps.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ …(17) ] to deeply equal []`

## Fix

Stop rule 3 ended on `Outcome: already-fixed` for every passing reproduction, even one that never followed the steps that show the bug. With no merged pull request proven to have fixed it and the exact steps missing (where, what triggers it, in what browser or data, or a level that lacks what they need), the skill now asks for the steps on the issue (`<!-- omni-bug:steps -->`) and, on a runner, through `omni runner ask` with its own `Steps` question, and ends on `Outcome: need-human`; a resume goes on from step 7 with the steps and never asks twice. No new outcome word: `need-human` already shows **Need human** on the Omni page.

## Guard

The reproduction, run by `pnpm test`: it holds stop rule 3, the outcome table, step 7's **Missing steps**, **Asking on a runner**, **Resuming with answers** and **Never** to the two ends, and its broken copies show each check failing. `kit/test/bug-fix-outcome-lines.test.ts` now lets stop rule 3 name `need-human` beside `already-fixed`.

## Mutation

`pnpm mutation:changed --base origin/main`: mutation: no changed core file against origin/main (588088af): nothing to mutate

## Still open

- `/omni:mega-bug-fix` step 7 (Each target) still ends a target whose reproduction passes on `already-fixed`, with no missing-steps case.

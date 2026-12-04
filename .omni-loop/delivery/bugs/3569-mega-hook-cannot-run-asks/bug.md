# Bug 3569: /omni:mega-bug-fix has no stop rule for a hook a target's machine cannot run its check

## Triage

- **Domain:** kit plugin, the `/omni:mega-bug-fix` skill: its outcome line, step 7 (each target), **Asking on a runner** and **Resuming with answers**
- **Risk:** medium — a runner mega bug fix whose target's git hook needs a tool the runner lacks ends `blocked` with no question on Omni; the workaround is a person reading the job's log and pushing by hand (Jev, 0.97)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/mega-bug-fix-hook-cannot-run.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected 'For each row of the fix plan, in orde…' to contain '**A hook a target\'s machine cannot r…'

## Fix

`/omni:bug-fix` took stop rule 8 in #3527, but `/omni:mega-bug-fix` never did, so a runner job whose target's hook could not run its check ended `blocked` and asked no one. The skill now holds the rule per target repository: step 7 never passes a hook's escape hatch alone and pushes nothing to a later target, **Asking on a runner** asks `/omni:bug-fix`'s `Check on the runner` question naming the target, and **Resuming with answers** resumes that target on what its remote holds, passing the escape hatch once, there only, on `Push without this check`.

## Guard

The outcome-lines guard (`kit/test/bug-fix-outcome-lines.test.ts`) now requires `/omni:mega-bug-fix`'s step 7 to name `need-human` and its **Asking on a runner** to name `blocked`, the two words stop rule 8 adds there; it failed on the default branch's text and passes on the fix branch.

## Mutation

mutation: no changed core file against origin/main (b2a49899): nothing to mutate

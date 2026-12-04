# Bug 3523: on a runner, /omni:bug-fix ends blocked and asks no one when a hook cannot run its check on the machine

## Triage

- **Domain:** kit plugin, the `/omni:bug-fix` skill: its stop rules, **Asking on a runner** and **Resuming with answers**
- **Risk:** medium — a runner bug fix in a repository whose hooks need a tool the runner lacks ends `blocked`, its fix on the runner's disk only and no question on Omni; the workaround is a person reading the job's log and pushing by hand (Jev, 0.84)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/bug-fix-hook-cannot-run.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected '' to contain 'this machine cannot run its check'

## Fix

The skill had no stop rule for a git hook that refuses because the machine cannot run its check, so a runner job that rightly did not pass the escape hatch ended `blocked` with its decision in the log's prose. Stop rule 8 now covers it: the skill never passes the escape hatch on its own, asks the person on the job (`Check on the runner`), ends `need-human`, and the `--answers` job goes on from the step that stopped on what the remote holds, passing the escape hatch once only on `Push without this check`.

## Guard

The outcome-lines guard (`kit/test/bug-fix-outcome-lines.test.ts`) now lists stop rule 8 and its two words, so an edit that drops the rule or names another word fails; it failed on the default branch's text (`stop rule 8 is missing`) and passes on the fix branch.

## Mutation

mutation: no changed core file against origin/main (cd185403): nothing to mutate

## Still open

- /omni:mega-bug-fix has no stop rule for a hook a target's machine cannot run, so its runner jobs end the same way.

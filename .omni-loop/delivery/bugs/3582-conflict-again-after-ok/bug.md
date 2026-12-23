# Bug 3582: a conflict that comes back after the fleet's conflict job ended ready waits on a person

## Triage

- **Domain:** missions (`apps/omni-app/src/missions/job.ts`, `conflictStep` / `conflictAgain`)
- **Risk:** medium — a mission stalls on a person until the base is merged by hand; the workaround exists
- **Regression:** new bug — no evidence this ever worked (#3441 bounded the fleet's turn on purpose; this end was never covered)

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** CI run on the reproduction commit b9ee892: `omni-loop-43: its conflict job ended ready and the pull request conflicts again: the fleet sends it again, and no person is asked` failed (also `sends it three times in all, then waits on a person`)

## Fix

`conflictAgain` ended the fleet's turn for any conflict job that did not end held, so a job that ended ready (its pull request mergeable) and a conflict that then came back sent the mission to a person. A job that ended ready resolved the conflict it was sent for: the new conflict now goes to the fleet again, within `RED_TRIES` (three) sends in all, then waits on a person as before. The held rule of #3441 is unchanged.

## Guard

The reproduction itself: the ready end sent again, and the third send followed by a wait on a person. With the old code both fail.

## Mutation

not run — `pnpm mutation:changed` found no changed delivery-core file

## Still open

- none

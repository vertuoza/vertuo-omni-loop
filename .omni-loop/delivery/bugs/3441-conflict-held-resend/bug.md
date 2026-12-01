# Bug 3441: a mission's conflict job that ended held on PRDs already on its branch is never sent again

## Triage

- **Domain:** missions: the supervisor's product join step (`apps/omni-app/src/missions/job.ts` › `conflictStep`)
- **Risk:** medium — a mission at Works alone stalls on a person for a conflict the fleet can resolve itself; workaround: a person resolves the conflict, or sends the job again, by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ Array(1) ] to deeply equal [ …(2) ]` (omni-loop-30: its conflict job ended held on omni-loop-28, on the branch: the fleet sends it again, and no person is asked)

## Fix

`conflictStep` sent a target pull request's conflict job once per head of the mission branch, and waited on a person once that job ended, whatever it ended on. It now reads the jobs sent for that head (`store.cared`): one that ended held only on PRDs now on the mission branch goes once more for the same head; one held on a PRD off the branch waits for it to join, then goes; a second held end, or any other end with the conflict still there, waits on a person, saying so first.

## Guard

The four cases in `job.product-conflict.test.ts` (bug #3441) and the store's `cared` read in `store.test.ts`.

## Mutation

mutation: no changed core file against origin/main (d326ae4b): nothing to mutate

## Still open

- A product build held only on in-scope PRDs already on the branch (not sent early) is read as a halfway end, so it spends one of mandate.resumes and waits on a person at resumes 0, while one held on an out-of-scope landed PRD goes once for free (supervisor.ts heldBuild/heldOutside).

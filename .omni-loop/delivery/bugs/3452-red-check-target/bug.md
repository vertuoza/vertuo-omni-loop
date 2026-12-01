# Bug 3452: a mission waits on a person when a target pull request's check fails

## Triage

- **Domain:** missions: the merge gate of a mission branch and the product PRD's join (`apps/omni-app/src/missions/join.ts`, `job.ts`)
- **Risk:** medium — a mission at Works alone stalls on a person for a red check its own fleet could rerun or fix; the workaround is to rerun the job by hand (Jev, 0.98)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-red-check.test.ts`
- **Level:** unit
- **Red:** × omni-loop-30: the fleet sends its build again to follow the red check, and no person is asked — AssertionError: expected [] to deeply equal [ Array(1) ]

## Fix

The product PRD's join now says which target pull request has a check that ended `failure` on its head (`failedChecks` in `gate.ts`, the `failed` flag of `joinProduct`). Once the Reviewer has nothing to send, the mission sends the PRD's build again (`/omni:ultra-yolo <key>-<n> --base-of …`, whose finish follows the target pull request's CI until it is green: it reruns a failure that is not the code's, or fixes it), as a care job, once per head of that pull request (its commit time, read by the new `committedAt`) and while the line was sent fewer than three times in all, a conflict's sends counted. Only then does it wait on a person, saying why. A cancelled, neutral or skipped check keeps its rule (BL-GATE-1), and a red check is never read green. The GitHub App holds `actions: read` only, so the mission does not rerun the job itself: the fleet's job does.

## Guard

The reproduction is the guard, with `apps/omni-app/src/missions/join.red-check.test.ts`: `failedChecks` names only checks that ended `failure` (never cancelled, neutral, skipped or timed out), `joinProduct` names the failed target, and `missionJoins.committedAt` reads the head's commit time.

## Mutation

mutation: no changed core file against origin/main (44fe34ec): nothing to mutate

## Still open

- The Omni GitHub App holds actions: read only, so a mission cannot rerun a failed CI job itself; rerunning needs actions: write in apps/omni-app/app.yml, its test and each installation's acceptance.

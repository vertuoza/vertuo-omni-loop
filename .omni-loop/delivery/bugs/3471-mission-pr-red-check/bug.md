# Bug 3471: at Works alone, a red check on the mission pull request never goes to the fleet

## Triage

- **Domain:** missions supervisor (`apps/omni-app/src/missions/job.ts`), with `/omni:pr-care` and `omni care state` in the kit
- **Risk:** medium — a mission at Works alone stalls on a red mission pull request until a person fixes the check by hand; the workaround is that person
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.mission-red-check.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [] to deeply equal [ '/omni:pr-care --pr 60 --once' ]

## Fix

Once every row joined the mission branch, the supervisor only wrote the mission pull request and waited on a person, whatever its checks said. At `alone`, a check that ended `failure` on the mission branch's head now sends one `/omni:pr-care --pr <n> --once` care job, once per head and three times at most, as a red target pull request's does (bug #3452), then waits on a person saying why; the drop line is left out while the fleet works. `omni care state --pr <n>` with no PRD reads a mission pull request, its round only its CI and its status, and `/omni:pr-care` documents the `--pr` form.

## Guard

The reproduction is the guard: `job.mission-red-check.test.ts` pins the job sent, its bound, a pending check and the level below `alone`, and `kit/bin/care-mission.test.ts` pins the PRD-less care state.

## Mutation

mutation: no changed core file against origin/main (2f851efd): nothing to mutate

## Still open

- A red check on another repository's mission pull request of a multi-repository mission still waits on a person: only the mission's own repository's goes to the fleet.

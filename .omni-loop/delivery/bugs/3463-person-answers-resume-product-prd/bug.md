# Bug 3463: a mission at Works alone never resumes a product PRD after a person answers its red-gate items

## Triage

- **Domain:** missions: the supervisor's state of a product PRD whose build ended on its red gate (`apps/omni-app/src/missions/supervisor.ts`, `redGate` → `redCleared`)
- **Risk:** medium — a mission at Works alone halts on a product PRD for good once a person answers its items; the only way on is to build it again by hand (Jev, 0.55)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-committee.test.ts`
- **Level:** unit
- **Red:** × sends /omni:ultra-yolo-fix once a person settled the items drifted after the red build ended — AssertionError: expected [ …(2) ] to deeply equal [ …(2) ] (run 2 was the last build sent, run 3 never was)

## Fix

Once the fleet's committee had answered some of a product PRD's items and the build sent after that ended red again, `redCleared` waited for a person whatever happened next: no fact carried the person's answers. The store now reads, for each item of the PRD's page, a person's settlement (`agreed` or `drifted`, an adoption left out) with its `settled_at`, and each job's `ended_at`. An answer settled after the latest red build ended sends the next run: `/omni:ultra-yolo-fix <key>-<n> --base-of …` (the red build's own last line, as the mission's overturn rework sends it) when one drifted, `/omni:ultra-yolo <key>-<n> --base-of …` when every one agreed. The run sent is sent after those answers, so a red end of it waits for a newer answer: each resend follows a person's answer, never a loop.

## Guard

The reproduction is the guard, with the store test in `apps/omni-app/src/missions/store.product.test.ts` (bug #3463), which fails on main's store: it reads the person's settlements (an adoption left out) and a job's end time from the rows.

## Mutation

mutation: no changed core file against origin/main (62e27def): nothing to mutate

## Still open

- A product PRD's drifted answers given on the page outside a run are named held by /omni:ultra-yolo-fix and reworked by no omni verb yet, so the run the mission sends reaches the gate without reworking them.

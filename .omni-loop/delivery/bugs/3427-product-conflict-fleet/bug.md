# Bug 3427: a product PRD's target PR that conflicts with the mission branch waits on a person instead of the fleet

## Triage

- **Domain:** missions — a product PRD's join to the mission branch (`apps/omni-app/src/missions/job.ts` › `joinStep`, `join.ts` › `joinProduct`)
- **Risk:** medium — a mission at `alone` stalls on a product PRD whose target PR conflicts with the mission branch after another PRD joined, until a person merges the branch in by hand; workaround: resolve the conflict by hand.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [] to deeply equal [ Array(1) ]` — no job was sent for the conflict, in each of the three cases

## Fix

The join read GitHub's "Pull Request has merge conflicts" as a plain wait, so the mission waited on a person. A merge refused for conflicts is now marked as one, and the mission sends the PRD's build again (`/omni:ultra-yolo <key>-<n> --base-of …`), whose finish merges the mission branch into each target and resolves the conflict, as a care job once per head of the mission branch; while it runs, the wait names the fleet's job. Once the fleet's merge moved the head, the Reviewer's round-1 pass no longer counts and its round 2 is sent, so the gate stays strict.

## Guard

The reproduction: three mission runs that fail when a conflict waits on a person, when the fleet's job is sent more than once per head of the branch, or when a pass on an older commit is not reviewed again; plus `join.test.ts` cases for the conflict flag and the branch's head time.

## Mutation

mutation: no changed core file against origin/main (3677496e): nothing to mutate

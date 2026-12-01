# Bug 3434: a product PRD's round-2 changes after a passed round 1 wait on a person instead of sending the fix

## Triage

- **Domain:** missions: the supervisor's Reviewer steps of a product PRD (`apps/omni-app/src/missions/supervisor.ts`, `reviewNext`)
- **Risk:** medium — a mission at alone stops on a person after any conflict merge the Reviewer finds fault with, though the fleet could fix it; workaround: a person decides the findings by hand.
- **Regression:** yes — #3428 (7072b847f) sends round 2 once the head moved past round 1's pass, and round 2's changes still read the "after the fix" row, which waits on a person

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** FAIL apps/omni-app/src/missions/job.product-conflict.test.ts > round 2's changes after round 1 passed, at alone (bug #3434) > omni-loop-32: sends the fix, and asks no person while it has not run — AssertionError: expected [ …(2) ] to deeply equal [ …(2) ]

## Fix

`reviewNext` read every round-2 "changes" as the changes after the fix, so once round 1 passed and the fleet's conflict merge sent round 2, its findings waited on a person though no fix had run. Once round 1 passed, the Reviewer's steps now read in the order they are sent (round 1, round 2, the fix): round 2's changes send `/omni:ultra-yolo-fix <key>-<n> --for-review --base-of …`, and a person decides once that fix ran, as the Reviewer posts two rounds at most. A round 1 that asked for changes keeps its order and its words; repository PRDs never send round 2 after a pass, so they are unchanged.

## Guard

Unit tests of `reviewNext` in `apps/omni-app/src/missions/supervisor.product.test.ts`: round 2's changes after a pass send the fix, the fix at work holds, the fix's end waits on a person, and a round 1 that asked for changes keeps its order. They fail on main's `reviewNext`.

## Mutation

mutation: no changed core file against origin/main (891fb594): nothing to mutate

## Still open

- After the fix of round 2's findings, the Reviewer cannot review a third time (it posts two rounds at most), so a person still checks that fix by hand; a third round after a pass is a product decision.

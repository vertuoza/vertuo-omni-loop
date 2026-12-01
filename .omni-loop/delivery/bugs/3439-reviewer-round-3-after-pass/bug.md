# Bug 3439: after the fix of round 2's findings on a product PRD whose round 1 passed, the Reviewer is never sent again

## Triage

- **Domain:** missions and the Reviewer: the supervisor's Reviewer steps of a product PRD (`apps/omni-app/src/missions/supervisor.ts`, `reviewNext`) and the kit's review rounds (`kit/lib/review/verdict.ts`, `/omni:review`)
- **Risk:** medium — after a pass and a conflict merge, a mission at alone still stops on a person once the fleet fixed round 2's findings, though the Reviewer could check that fix; workaround: a person reviews the fix and joins it by hand.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** FAIL apps/omni-app/src/missions/job.product-conflict.test.ts > round 2's changes after round 1 passed, at alone (bug #3434) > once the fix ran, sends round 3, whose pass joins

## Fix

Decided by pierrederval on 2026-12-01: the Reviewer gets a third round only after a round-1 pass, so it still asks for changes on a PRD's own code in two rounds at most. The kit's verdict takes round 3, `omni review post` refuses it unless round 1 passed, and `/omni:review` reviews round 3 when round 2's changes followed a pass and the fix ran. The mission sends round 3 (`…:review:3`, which a migration lets the job key take) after that fix: its pass joins, its changes wait on a person. The Reviewer's seat now reads "It asks for changes in two rounds at most."

## Guard

The reproductions are the guard: `reviewNext`'s table in `apps/omni-app/src/missions/supervisor.product.test.ts`, the verdict's round 3 in `kit/lib/review/verdict.test.ts`, round 3 refused without a round-1 pass in `kit/bin/review.test.ts`, the `…:review:3` key and its role in `supabase/checks/mission_product_prd.sql`, and the Reviewer's new limit in `apps/galaxy/src/virtual-fleets/roles-sql.test.ts`.

## Mutation

mutation: no changed core file against origin/main: nothing to mutate

# Bug 3445: a review after a conflict merge spends a Reviewer round, and a review job that posted nothing reads as a verdict

## Triage

- **Domain:** missions and the Reviewer: the supervisor's Reviewer steps of a product PRD (`apps/omni-app/src/missions/supervisor.ts`, `reviewNext`; `job.ts`, `joinStep`) and the kit's review rounds (`kit/lib/review/`, `omni review`, `/omni:review`)
- **Risk:** medium — a mission at alone waits on a person after a conflict merge (it ran out of rounds), or reads a review job that posted nothing as a verdict; workaround: a person reviews the pull request by hand and joins it (Jev, 0.95)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-conflict.test.ts`
- **Level:** unit
- **Red:** FAIL apps/omni-app/src/missions/job.product-conflict.test.ts > the review after a conflict merge counts no round, at alone (bug #3445) > omni-loop-30: round 2 passed and the conflict merge moved the head: a merge review goes, no person, and its pass joins

## Fix

Decided by pierrederval on 2026-12-01: "conflict merge and review from it should not count as 'round' otherwise we will quickly run out of it". The review of a head the fleet's conflict merge moved past a pass is now a merge review: the kit's verdict takes `"merge": true`, its marker ends `merge` and it keeps the pass's round, `omni review post` posts it only after that round's pass on an older commit, once per head, and `/omni:review` reads which review it owes from `omni review read` (the latest, its commit, and how many reviews asked for changes). The mission sends it as `…:review:<r>:merge:<j>` (a migration lets the job key take it): its pass joins, its changes send the fix while it was not sent, else a person decides, and the fix sends the round after the last round sent, so #3439's round 3 is left only for a pull request whose round 2 was posted on such a head before. A Reviewer job whose log posted no review while no review is on a target's head is no verdict: it is sent once more, then a person reviews it by hand.

## Guard

The reproductions are the guard: the four job-level cases in `apps/omni-app/src/missions/job.product-conflict.test.ts`, `reviewNext`'s table in `apps/omni-app/src/missions/supervisor.product.test.ts`, the merge marker in `kit/lib/review/verdict.test.ts` and `kit/lib/review/posted.test.ts`, the merge post, refusal and read in `kit/bin/review.test.ts`, the skill's table in `kit/test/review-skill.test.ts`, and the `…:review:<r>:merge:<j>` key and its role in `supabase/checks/mission_product_prd.sql` and `apps/galaxy/src/runners/mission-role.test.ts`.

## Mutation

mutation: no changed core file against origin/main: nothing to mutate

## Still open

- Mission #3319's omni-loop-32 resends its round-3 review once this is live: a runner box still on an older Reviewer skill posts nothing again, and the mission then waits on a person.

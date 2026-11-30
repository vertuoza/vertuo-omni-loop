# Bug 3430: the mission reads the Reviewer's changes on a product PRD as stopped, and waits on a person instead of sending the fix

## Triage

- **Domain:** missions — how the mission reads a product PRD's Reviewer step from its job's log (`apps/omni-app/src/missions/held.ts` › `stepEndedOf`)
- **Risk:** high — a mission with product PRDs stops on every Reviewer verdict: it resends a Reviewer that posts nothing, then waits on a person to land the PRD by hand; no workaround inside the mission
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/held.test.ts`, `apps/omni-app/src/missions/job.product-reviewer.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected null to be 'changes' // Object.is equality`

## Fix

The runner stamps its `PR: <link>` line (`19:05:26 PR: https://…`) as it stamps the hand-off before it, and the mission only skipped an unstamped one, so it read the PR line as the job's last and every Reviewer hand-off as a stop. Each line is now read without its stamp before the PR and failed-hook lines are skipped, so `/omni:ultra-yolo-fix <key>-<n> --for-review` reads `changes` (the fix is sent, then round 2) and `/omni:mega-pr-care <key>-<n>` reads `ready`. The review skill now says round 1's findings end on the fix hand-off alone, and `/omni:ultra-yolo-fix --for-review` pushes its fixes to the target PR's head branch, running `omni` from its home checkout.

## Guard

The reproduction's cases are the guard: they build the log as a real Reviewer job ends it (stamped hand-off, stamped `PR:` line, unstamped failed-hook line), for the step reading and for the mission's next run, including a round 1 already sent twice.

## Mutation

mutation: no changed core file against origin/main (8ce558d3): nothing to mutate

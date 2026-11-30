# Bug 3404: a mission's product PRD never gets the Reviewer, so it never joins the mission branch

## Triage

- **Domain:** missions — the supervisor's product PRD steps (`apps/omni-app/src/missions`) and the Reviewer (`/omni:review`)
- **Risk:** medium — every product PRD of a mission above with-you stops before its mission branch, waiting on a review nobody sends; the workaround is a person merging its target PRs into the mission branch by hand. (Jev, 0.77)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-reviewer.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [] to have a length of 1 but got +0

## Fix

A product PRD's build that ended ready went straight to the join, whose merge gate asks for the Reviewer's pass on each target pull request, and nothing ever sent the Reviewer for a product PRD. Now, while the gate lacks that pass, the mission sends `/omni:review <key>-<n>` under the ready build's run, then the fix (`/omni:ultra-yolo-fix <key>-<n> --for-review --base-of …`) and round 2 as a repository PRD's build sent for review goes; a person decides round 2's findings, with no new build and no repair. `/omni:review` and `omni review post|read` now take a product PRD's id and review each target pull request, and `/omni:ultra-yolo-fix --for-review` answers the Reviewer's threads on them.

## Guard

The reproduction and its rounds (`job.product-reviewer.test.ts`) drive a product PRD from a ready build through the real merge gate with a target pull request no Reviewer reviewed; the earlier product tests seeded that pass, which nothing in the flow posts, and so hid the bug.

## Mutation

mutation: no changed core file against origin/main (e9e89976): nothing to mutate

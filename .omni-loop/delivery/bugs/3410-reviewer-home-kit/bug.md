# Bug 3410: the Reviewer of a product PRD runs the PR head's older omni, so its review is refused

## Triage

- **Domain:** missions — the Reviewer (`kit/plugin/skills/review`) and how a mission reads its end (`apps/omni-app/src/missions`)
- **Risk:** medium — a mission's product PRD cannot join its mission branch: the Reviewer's review is refused and the mission waits on a person; workaround: a person takes the target PR to the branch by hand (Jev, 0.95)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/review-skill.test.ts`, `apps/omni-app/src/missions/held.test.ts`, `apps/omni-app/src/missions/supervisor.product.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected { next: 'waits', …(1) } to deeply equal { Object (next, step, ...) }

## Fix

The runner cuts each job's checkout from the default branch, whose kit matches the skill, but `/omni:review` ran `node .omni-loop/bin/omni.mjs` wherever it stood: with a target PR's head checked out (in its clone, or in the job's checkout itself) it ran that PR's own, older kit, which refused the product id, and one job posted under a bare number instead. The skill now reads `<home>` at step 0 and runs every `omni` as `node <home>/.omni-loop/bin/omni.mjs`, the PR head read only in its own worktree or clone and never checked out in `<home>`; it posts under the product id only, and a refusal stops on `review: omni <command> refused: …`. The mission reads that stop as the kit's (`kit-refused`) and sends the step once more than any other stop, and reads a hand-off before the runner's own `PR: <link>` line, which had hidden a pass. The merge gate is unchanged: the review marker carries no PRD id, and the gate judges each target PR whose body names its PRD, so a review on that PR is that PRD's.

## Guard

`kit/test/review-skill.test.ts` refuses a relative `node .omni-loop/bin/omni.mjs` anywhere in the Reviewer's skill and asks for the home kit, the product id and the kit-refusal stop line; the held and supervisor tests read a kit refusal and a trailing `PR:` line as the mission must.

## Mutation

mutation: no changed core file against origin/main (f4d9e798): nothing to mutate

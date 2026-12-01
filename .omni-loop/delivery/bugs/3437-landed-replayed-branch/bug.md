# Bug 3437: a blocker whose target PR merged into the mission branch counts as not landed once the branch is replayed

## Triage

- **Domain:** missions / product PRD blockers: `kit/lib/ultra/landed.ts` (`omni prd <key>-<m> --landed-in`, and the Omni App's `missionJoins().landed`)
- **Risk:** medium — a mission's build or conflict job ends held on a blocker that already joined its branch, so the mission waits on a person; the workaround is a person resolving the conflict or resending the job by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/prd-landed.test.ts`
- **Level:** unit
- **Red:** `landed: no · #83 into mission/19-settings, not in the base yet (origin/mission/19-settings)`

## Fix

On mission #3319, omni-loop-30's conflict job ended `held: PRD omni-loop-30 waits on PRD omni-loop-28`, though omni-loop-28's target PR #3303 had merged into the mission branch: the mission keeps its branch up with `main` by replaying its commits, so #3303's merge commit is no longer on the branch, and `omni prd --landed-in` only checked git ancestry. Now a pull request GitHub reports merged into the base's own branch counts as landed, its merge commit replayed or not: `landedIn` takes the base's branch, the kit's command reads it from `<ref>` (`origin/<branch>`, `refs/remotes/…`, `refs/heads/…`), and the Omni App's `missionJoins().landed` passes its mission branch. The `/omni:ultra-yolo` rule says so.

## Guard

The reproduction is the guard, beside unit cases in `kit/lib/ultra/landed.test.ts` and `apps/omni-app/src/missions/join.landed.test.ts`: each fails when a pull request merged into the base branch is counted by its merge commit's ancestry alone.

## Mutation

mutation: no changed core file against origin/main (f3c943b3): nothing to mutate

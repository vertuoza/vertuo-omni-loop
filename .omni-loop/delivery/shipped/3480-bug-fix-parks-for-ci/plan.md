# Plan: a runner's bug fix waits for CI without holding its slot

PRD #3480, spec in `spec.md` beside this plan. The feature branch `feat/bug-fix-parks-for-ci` goes
into `main` through the feature PR (`Closes #3480`). Each slice is a sub-PR from
`feat/bug-fix-parks-for-ci--<slice>` into the feature branch (`Part of #3480`).

## Slices

| id | slice | territory | blocked by | wave | tier |
| --- | --- | --- | --- | --- | --- |
| s1 | `omni bug ci --once` reads the runs once and exits 3 with `waiting: <sha>` when a side has not finished; `--fix none` proves the reproduction's red alone | `kit/lib/bug/ci` `kit/bin/commands/bug-ci.ts` `kit/bin/bug.test.ts` | — | 1 | build |
| s2 | the runner reads `Outcome: waiting-ci` and the `Waiting for CI:` line into `ciWait`, Omni stores it in `runner_jobs.ci_wait`, and `omni runner ci <job>` reads it back through `GET /api/runners/jobs/<id>/ci-wait` | `kit/lib/runner/log` `kit/lib/runner/api` `kit/bin/commands/runner.ts` `kit/bin/commands/runner.test.ts` `supabase/migrations/` `supabase/checks/runner_jobs_ci_wait.sql` `apps/galaxy/src/runners/runners.` `apps/galaxy/app/api/runners/jobs/[id]/ci-wait/` | — | 1 | deep |
| s3 | Omni continues a parked job when its awaited commit's checks have all completed, or after two hours: `shouldContinueCi`, called from the `check_suite` touch and the 15-minute sync, queues one relaunch with `--ci <job>` | `apps/galaxy/src/runners/continue-ci` `apps/galaxy/src/runners/runners.` `apps/galaxy/src/touched/` `apps/galaxy/src/stages/sync/` | s2 | 2 | deep |
| s4 | the Runners page shows a parked job as **Waiting for CI** in the Jobs list, counted under Running, in the waiting tone, with its PR link, `parked <span> ago` and when it continues | `apps/galaxy/src/runners/page/` | s2 | 2 | build |
| s5 | `/omni:bug-fix` parks at step 7 (`wait red`) and at step 12 level B (`wait green`) under `OMNI_UNATTENDED`, writes the hand-off lines, and resumes with `--ci <job>` | `kit/plugin/skills/bug-fix/` `kit/test/bug-fix-` | s1, s2 | 2 | build |
| s6 | #3403 comes back: the job's token asks `actions: read` when the installation holds it, and `docs/guide/api.md` lists the permission | `apps/galaxy/src/public-api/keys/github-app` `docs/guide/api.md` | s3, s5 | 3 | light |

**Shared ground.** `apps/galaxy/src/runners/runners.` is declared by s2 (it stores and serves
`ci_wait`) and s3 (it reads the parked jobs and queues the relaunch); s3 sits in wave 2, after s2.
`kit/dist/` and `apps/omni-app/api/` are generated and listed by no slice: each slice rebuilds them
only to test, and the wave rebuilds them once after merging. The migration of s2 is re-dated before
the feature PR is marked ready if `main` gained a newer one. #3403 comes back in the last slice, as
the design decided, so no token asks `actions: read` before a job can park on what it reads.

## Per slice: done when

### s1

- `omni bug ci <n> --once` with a side not finished prints `waiting: <short sha>` on stdout and
  exits 3, without sleeping (an injected `sleep` that throws stays untouched).
- With both sides finished, `--once` exits 0 or 1 exactly as `--wait` does today; without `--once`,
  `--wait` is unchanged.
- `--once --fix none` reads the reproduction's side alone: exit 0 writes `red.txt` only, exit 1
  gives level B's reason, exit 3 that it has not finished.
- AC-1 and AC-2 of the spec are green in `kit/lib/bug/ci.test.ts` and `kit/bin/bug.test.ts`.

### s2 (deep: a migration and the outcome check the runner API writes through)

- `kit/lib/runner/log.ts` reads `waiting-ci` as a bug fix outcome and the `Waiting for CI:` line
  into `ciWait` `{ repo, pr, wait, reproduction, fix, test, attempt }`; a line that does not read
  leaves `ciWait` null and the outcome `blocked`. The done report carries both.
- A migration adds `runner_jobs.ci_wait` (jsonb, null otherwise) and `waiting-ci` to
  `runner_jobs_outcome_check`; `supabase/checks/runner_jobs_ci_wait.sql` proves the column, the word,
  `ci_wait` set only with `waiting-ci`, and no write by a signed-in member.
- `GET /api/runners/jobs/<id>/ci-wait` answers the park and the minutes since it, 404 when the job
  did not park; `omni runner ci <job>` prints it as one line of JSON and exits 1 when there is none.
- AC-3, AC-4 and AC-8 of the spec are green.

### s3 (deep: two triggers racing on one continuation, guarded by `continues` being unique)

- `shouldContinueCi` is pure, and each of its conditions (done with `waiting-ci` and a `ci_wait`,
  not continued, cancel never asked, PR open, every check of the awaited commit completed with at
  least one, or two hours passed) fails alone in a test, the clock injected.
- `wait red` reads the reproduction commit and `wait green` the fix commit.
- A `check_suite` touch on a parked job's PR queues one relaunch carrying the key, maker, target,
  notify link and `continues`; a second touch, or the sync after it, queues none. A closed or merged
  PR queues nothing.
- AC-5 to AC-7 of the spec are green.

### s4 (`ui: yes`)

- A done job with outcome `waiting-ci` reads **Waiting for CI** in the Jobs list, in the waiting
  tone, counted under Running and never under Needs you, with its PR link, `parked <span> ago` and
  `continues by <time> at the latest`, as before/after 1.A draws it.
- Once continued it reads Done, and its continuation names it as the job it continues.
- AC-9 of the spec is green.

### s5

- The skill's text holds the two parks under `OMNI_UNATTENDED` only, the `Outcome: waiting-ci` and
  `Waiting for CI:` hand-off lines, no park on `gh failed: …`, and the `--ci <job>` continuation
  with `omni runner ci <job>`, level C straight after a red CI cannot see, and the attempts bound.
- A person's terminal (`OMNI_UNATTENDED` unset) keeps `--wait 30`, unchanged.
- The kit's skill tests (`kit/test/bug-fix-*.test.ts`) hold the parks, the lines and `--ci <job>`;
  AC-10 and AC-11 of the spec are green.

### s6 (light: one permission line and its doc, as #3403 had them)

- The job's token asks `actions: read` only when the App's installation holds Actions: read
  (`github-app.test.ts`), and `docs/guide/api.md` lists it again.
- AC-12 of the spec is green; the feature PR closes #3401 again.

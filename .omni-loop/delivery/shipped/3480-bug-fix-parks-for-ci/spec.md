---
prd: 3480
title: A runner's bug fix waits for CI without holding its slot
blocked-by: none
spec: file
phase0: server
---

## Problem

A `/omni:bug-fix` job on a runner takes its proof from the first level of step 12's ladder that works.
Level B reads CI: `omni bug ci` waits for the runs of the reproduction commit and of the fix commit,
30 minutes by default, polled inside the job. The job keeps its runner slot the whole time.

That is why #3403 (the job token asks `actions: read` when the App's installation holds it, merged
2026-11-30) was reverted the same day by #3409: on nimbus-backend-php#7974 the job ran about
an hour for about 4 minutes of work, through three Kernel CI rounds of 8 to 12 minutes each. Those
rounds were worth it. The run on `b60f348` showed the new test still failed with the fix (its fixture
line had no billable amount); `80e8c9b` fixed the test, then Code quality failed on
`vertuoza.specDatabaseWrite`; `9ed0c76` moved it to a fixture, green. The runner could build neither
the kernel stack (`ghcr` 401) nor its lint (PHP 8.2 for 8.5): CI was the only place the fix could be
proven. #3409's body names this PRD as what comes back later, and #3401 is still closed.

A second gap hides behind the first. Step 7 pushes the reproduction alone and opens the draft, then
step 8 pushes the fix a minute later. In repositories whose workflows set `cancel-in-progress`
(nimbus-apps `code-checks.yml`, the nimbus-backend-php Kernel), the second push cancels the
reproduction's run, so its red is never seen on CI and level B fails even with `actions: read`.

## Solution

On a runner (`OMNI_UNATTENDED` set), a bug fix **parks** where it would wait for CI: it ends its job
on a « Waiting for CI » state that keeps what it waits on, and frees its slot. Omni starts the job's
continuation when those runs finish, or after two hours. A person in a terminal (`OMNI_UNATTENDED`
unset) keeps today's `--wait 30`: nothing changes for them.

**1. `omni bug ci --once`** (`kit/bin/commands/bug-ci.ts`, `kit/lib/bug/ci.ts`). It reads the runs of
both commits once. When either side has not finished, it prints one line,
`waiting: <the short sha of each side not finished>`, to stdout and exits 3. When both have
finished it does what it does today (exit 0 with the folder of `red.txt` and `green.txt`, or exit 1
with level B's reason). `--once` with `--fix none` reads the reproduction's side alone: exit 0 means
its red is proven (it writes `red.txt` only), exit 1 gives the reason, exit 3 that it has not
finished. Without `--once`, `--wait` works as today.

**2. Two parks in `/omni:bug-fix`, under `OMNI_UNATTENDED` only.**

- **Park `red`, at step 7.** Once the reproduction is committed alone, pushed and the draft opened,
  the job runs `omni bug ci <n> --once --pr <pr> --reproduction <sha> --fix none --test <name> …`.
  Exit 3: the job writes **no fix**, and ends on the hand-off lines below with `wait red`. Exit 0 or
  1: it goes on to step 8 in the same job, as today.
- **Park `green`, at step 12 level B.** After the fix is pushed and level A did not produce a proof,
  the job runs `omni bug ci --once` on both commits. Exit 3: it ends on the hand-off lines with
  `wait green`. Exit 0 or 1: the ladder goes on as today.
- **The hand-off lines,** each plain text that starts its line, written once before the hand-off's
  closing line:

  ```text
  Outcome: waiting-ci
  Waiting for CI: <owner/repo>#<pr> · wait <red|green> · reproduction <sha> · fix <sha|none> · test <name> · attempt <k>
  ```

  `attempt` counts the red runs on fix commits seen so far (0 at the first park). The record's
  `## Still open` says the job parked and on what. Nothing else in the record changes.
- **No park** when `omni bug ci` printed `gh failed: …` (a 403 on the runs when the installation
  lacks Actions: read): the reason is level B's as today, and the ladder goes on to C and D.

**3. The runner reads the park.** `kit/lib/runner/log.ts` reads `waiting-ci` as one more bug fix
outcome and the `Waiting for CI:` line as the job's `ciWait`: `{ repo, pr, wait, reproduction, fix,
test, attempt }`. A line that does not read leaves `ciWait` null and the outcome `blocked`: a park
Omni cannot continue is never stored as one. The done report carries both.

**4. The park is stored.** A migration adds `runner_jobs.ci_wait` (jsonb, null for every other job),
written only with the outcome `waiting-ci` and never changed after, and adds `waiting-ci` to
`runner_jobs_outcome_check`. Nobody signed in writes `runner_jobs`: only the runner API, as the
service role, sets it.

**5. Omni continues the job** (`apps/galaxy/src/runners/continue-ci.ts`, a pure
`shouldContinueCi`, beside `continue.ts`). Two triggers call it:

- a `check_suite` touch (PRD 902): the Omni App already POSTs every check suite of the organisation's
  repositories to `/api/github/touched`, naming its pull requests; the parked jobs of that
  repository and pull request are read;
- the sync every 15 minutes (`/api/stages/sync`): every parked job not continued, so a lost touch or
  an expired park is caught.

It continues a job when all of these hold, each tested failing alone:

- the job is `done` with outcome `waiting-ci` and a `ci_wait`;
- no job continues it yet (`runner_jobs.continues` is unique);
- its cancel was never asked (BR-PRODUCT-134);
- the pull request is open;
- every check run of the awaited commit has completed, and there is at least one (`wait red`: the
  reproduction commit; `wait green`: the fix commit), read through the App's installation on the
  job's repository; **or** two hours have passed since the job ended.

The continuation is queued as a relaunch that carries the job on (PRD 2425 s7, BR-PRODUCT-125):
the line `/omni:bug-fix #<issue> --ci <job>`, the parked job's key and maker, its target, its notify
link, `continues` set to the parked job. A pull request closed or merged while parked continues
nothing: the job stays Done.

**6. The continuation, `--ci <job>`.** It runs step 0, then `omni runner ci <job>` (a new verb, as
`omni runner answers <job>` reads answers), which prints the job's `ci_wait` and the minutes since it
parked as one line of JSON, read through `GET /api/runners/jobs/<id>/ci-wait` (404 when the job did
not park); exit 1 (unreadable, or no park) is stop rule 6, `Outcome: blocked`,
touching nothing. It checks out the fix branch at the parked head, then:

- **after `wait red`:** it reads `omni bug ci --once --fix none` again. Red proven: step 8 onward as
  written. Any other reason (`job <name> skipped`, `every check passed on <commit>`, `no failed log
  names <test>`): it keeps that reason as level B's, writes the fix, and at step 12 goes **straight
  to level C**, never parking again: a red CI cannot see is never waited on twice. Still not
  finished (the two hours passed): level B's reason is
  `the runs did not finish within 120 minutes`, and the same.
- **after `wait green`:** level B again, once. Green with red proven: film and push the proof as
  today. Red on the fix commit: one more attempt (stop rule 5); under `limits.attempts`, fix, push,
  park again with `attempt` + 1; at it, `Outcome: stuck`. A red on the reproduction commit is never
  an attempt. Not finished after two hours: level B's reason as above, on to C.

**7. The Runners page** reads a done job with outcome `waiting-ci` as **Waiting for CI** in the Jobs list,
drawn in the waiting tone and counted under Running, with its pull request's link, `parked <span> ago`
and when it continues. It is never under Needs you: nothing waits on a person. Once
continued it reads Done, and its continuation names it as the job it continues, as a relaunch does.

**8. #3403 comes back, last.** The job's token asks `actions: read` when the App's installation holds
Actions: read, as #3403 did (`apps/galaxy/src/public-api/keys/github-app.ts`), and
`docs/guide/api.md` lists the permission again. #3401 is reopened and closed by the feature PR.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuoza/vertuo-omni-loop | cli | `--once` (flag of `omni bug ci`) | no written convention: follows `kit/bin/commands/bug-ci.ts:19` (`--wait`, a flag named for what it changes) |
| vertuoza/vertuo-omni-loop | cli | `omni runner ci <job>` | no written convention: follows `kit/bin/commands/runner.ts:606` (`answers`) |
| vertuoza/vertuo-omni-loop | cli | `waiting-ci` (outcome word) | no written convention: follows `kit/lib/runner/log.ts:96` (`BUG_FIX_OUTCOMES`, kebab-case words) |
| vertuoza/vertuo-omni-loop | cli | `--ci <job>` (skill input) | no written convention: follows `kit/plugin/skills/bug-fix/SKILL.md:50` (`--answers <job>`) |
| vertuoza/vertuo-omni-loop | db | `runner_jobs.ci_wait` | no written convention: follows `supabase/migrations/20270129220000_runner_jobs_parent.sql` (`parent_job_id`, snake_case column) |
| vertuoza/vertuo-omni-loop | api | `shouldContinueCi` in `continue-ci.ts` | no written convention: follows `apps/galaxy/src/runners/continue.ts:74` (`shouldContinue`) |
| vertuoza/vertuo-omni-loop | ui | `Waiting for CI` (page word) | no written convention: follows `apps/galaxy/src/runners/page/model.ts:67` (`Waiting on answers`) |

## Decisions

- **The continuation's trigger** is the `check_suite` touch, with the 15-minute sync as the catch-up.
  Asked; the person picked it over the sync alone (up to 15 minutes per CI round) and over the runner
  polling (logic in the runner kit).
- **The park on the reproduction's red** is in this PRD. Asked: without it `cancel-in-progress`
  keeps cancelling the red and level B fails anyway.
- **A park expires after two hours.** Asked: three Kernel rounds fit with margin, and a bug never
  sleeps half a day. At expiry Omni continues anyway; level B's reason is
  `the runs did not finish within 120 minutes`.
- **#3403 comes back as the last slice** of this PRD. Asked: without it level B reads a 403 and the
  park never happens.
- **Where the park lives: approach A**, the hand-off's `Waiting for CI:` line read by the runner and
  stored in `runner_jobs.ci_wait`. Approved over B (a `## Waiting for CI` section in the record on the
  fix branch, read by galaxy from GitHub at every touch) and C (a table of its own for four fields
  that live and die with a job).
- **The voice's objection, accepted.** persona:F-E Developer: « My bugs are component bugs, and their
  storybook job is skipped on a draft: this park waits on a CI that will never prove anything for
  me. » The design changed: a park `red` that wakes on `job <name> skipped` (or any reason that is
  not a red) never parks again, and the continuation goes straight to level C. The storybook
  condition itself is a nimbus-apps change, named under **Scope** as a dependency.
- **Proof video:** no (asked). The change lives in the kit and the server; only one word on the
  Runners page shows.

## User stories

- As a person who sends bug fixes to a runner, I want a fix that needs CI to stop holding a slot
  while CI runs, so that the runner keeps taking other jobs.
- As a reviewer of a bug fix's pull request, I want its proof to show the red on the reproduction
  and the green on the fix from CI, so that I trust a fix the runner could not run itself.
- As a person reading the Runners page, I want a parked job to read Waiting for CI with its pull
  request, so that I know it is not stuck and not done.
- As a person who runs `/omni:bug-fix` in a terminal, I want nothing to change, so that my fix still
  waits for CI in front of me.

## Scope

In:

- `omni bug ci --once`, and `--fix none` with it.
- The two parks and the `--ci <job>` continuation in `kit/plugin/skills/bug-fix/SKILL.md`, and
  `omni runner ci <job>`.
- The runner's reading of `Outcome: waiting-ci` and `Waiting for CI:`; the report's `ciWait`.
- The migration (`ci_wait`, the outcome word) with its check under `supabase/checks/`.
- `shouldContinueCi`, called from the `check_suite` touch and the sync; the relaunch it queues.
- The Runners page word **Waiting for CI**.
- #3403's token permission, back, with `docs/guide/api.md`.

Out, named as dependencies:

- **nimbus-apps skips its storybook job on drafts.** A front-end component bug's reproduction is a
  story; on a draft its job reads `skipped`, so level B stays out of reach for those bugs
  (nimbus-apps#2772 ended at level D) until nimbus-apps changes that condition. This PRD
  only makes the skip end fast.
- **The `buddiespatcho` App's installation may lack Actions: read** (nimbus-buddies#482
  created it with contents, pull requests and issues). Granting it is a person's step on GitHub; until
  then its jobs get no `actions: read`, `omni bug ci` reads a 403, and no park happens.
- `/omni:mega-bug-fix` does not park: it keeps today's ladder.

## Test seams

Per `omni kb show testing`: pure functions first, each condition failing alone; no test calls
GitHub.

- `kit/lib/bug/ci.ts`: which sides are not finished, and the `waiting:` line; the reproduction side
  alone (`--fix none`) proving a red.
- `kit/bin/commands/bug-ci.ts`: `--once` exits 3 without sleeping (an injected `sleep` that throws),
  exit 0 and 1 unchanged, `--wait` unchanged without `--once`.
- `kit/lib/runner/log.ts`: `waiting-ci` and the `Waiting for CI:` line read into `ciWait`; a broken
  line reads `blocked` with no `ciWait`.
- `kit/bin/commands/runner.ts`: `runner ci <job>` prints the park, exit 1 on none.
- `apps/galaxy/src/runners/continue-ci.ts`: each condition of `shouldContinueCi` failing alone, the
  two-hour expiry with an injected clock, `wait red` reading the reproduction commit and `wait green`
  the fix commit.
- The touch and the sync: a `check_suite` touch on a parked job's pull request queues one
  continuation; a second touch queues none (`continues` unique).
- `supabase/checks/runner_jobs_ci_wait.sql`: the column, the outcome word, `ci_wait` set only with
  `waiting-ci`, and no write by a signed-in member.
- The skill's text: the kit's skill tests hold the two parks, the hand-off lines and `--ci <job>`.
- `apps/galaxy/src/public-api/keys/github-app.permissions.test.ts`: `actions: read` asked only when
  the installation holds it, as #3403's test.

## Risks

Merging publishes a new kit release (the `omni` CLI and the bug-fix skill every runner pulls), a
database migration and a galaxy deploy. Rollback: revert the feature PR; the follow-up migration
drops `ci_wait` and restores `runner_jobs_outcome_check`. A job parked when the rollback lands is
never continued: it reads Done, its pull request a draft with its reproduction or its fix, which a
person reruns with `/omni:bug-fix #<issue>`.

- **Ordering.** The kit must not park before galaxy can continue: the migration and galaxy ship
  first, and the skill's parks last but one, before the token permission. A runner on an older kit
  never parks.
- **A park nobody continues** (galaxy down for hours): the sync continues it at the next run after
  two hours, at most 15 minutes late.
- **Notifications.** Each park and continuation is one job, so a fix may show three jobs where it
  showed one.

The Legal entries: L-GDPR-2 (credentials are never stored or logged in clear): `ci_wait` holds a
repository, a pull request, two commit shas and a test name, never a token, and the CI excerpts stay
masked as `omni bug ci` masks them. L-GDPR-4 (every log has a cap or a retention period): `ci_wait`
lives on its job's row and goes with it. L-AIACT-1 (content an agent makes says so): every comment
and commit of a continuation is signed as the skill signs today.

The locked laws:

- BR-PRODUCT-63: an agent link reads only repositories in its own workspace. If broken, a
  continuation could read the CI of another team's repository. The check runs are read through the
  App's installation on the parked job's own repository, in its workspace. Changing it needs
  @pierrederval or @dervalp to approve the pull request on GitHub.
- N-PRODUCT-15: only a person merges into the main branch. If broken, unreviewed work reaches every
  user. No park and no continuation merges or marks a pull request ready. Changing it needs
  @pierrederval or @dervalp to approve the pull request on GitHub.
- BR-PRODUCT-12: an answer never changes after it is given. If broken, a terminal acts on words the
  person no longer stands behind. A park stores no answer and rewrites none. Changing it needs
  @pierrederval or @dervalp to approve the pull request on GitHub.
- BR-PRODUCT-28, BR-PRODUCT-29, BR-PRODUCT-39, BR-PRODUCT-59, BR-PRODUCT-64, N-PRODUCT-16: if
  broken, a stranger could join or read a workspace, a session could leak, the AI key could be
  copied, a departed maker's agent could still read, or the ledger could be rewritten. No
  membership, ask session, AI key, agent link or ledger row is read or written. Changing any of them
  needs @pierrederval or @dervalp to approve the pull request on GitHub.

The business laws: BR-PRODUCT-125 (a job that resumes on a key stays the key's: same key, same
maker, notify link kept) is kept: the continuation is queued as a relaunch carrying those three.
BR-PRODUCT-134 (a job whose cancel was asked is never resumed) is kept: `shouldContinueCi` refuses a
parked job whose cancel was asked. BL-APPROVALS-1 (a later change to an approved file voids the approval) is kept: a continuation pushes only to a fix pull request that is still a draft, never to one a person has approved, and a push after an approval voids it as today. BL-ASK-1 (a person's answer is never reworded) is kept: a park and its continuation write only in the agent's own name, on its record and its pull request, and never touch an answer.

## Acceptance criteria

### AC-1 · test

```gherkin
Scenario: omni bug ci --once does not wait
  Given the runs of the fix commit have not finished
  When omni bug ci runs with --once
  Then it prints "waiting: <the fix's short sha>" and exits 3 without sleeping
```

### AC-2 · test

```gherkin
Scenario: a terminal run still waits
  Given OMNI_UNATTENDED is not set and the runs have not finished
  When omni bug ci runs without --once
  Then it polls until both sides finish or 30 minutes pass, as today
```

### AC-3 · test

```gherkin
Scenario: the runner reads a park
  Given a bug fix job's log ends with "Outcome: waiting-ci" and a "Waiting for CI:" line
  When the runner reads the log for the done report
  Then the report's outcome is waiting-ci and its ciWait holds the repository, pull request, wait, both commits, the test and the attempt
```

### AC-4 · test

```gherkin
Scenario: a park that does not read is never stored as one
  Given a log ends with "Outcome: waiting-ci" and a "Waiting for CI:" line missing its test
  When the runner reads it
  Then the report's outcome is blocked and it carries no ciWait
```

### AC-5 · test

```gherkin
Scenario: Omni continues a parked job once its runs finish
  Given a job done with outcome waiting-ci, waiting red on an open pull request, continued by no job
  And every check run of its reproduction commit has completed
  When a check_suite touch names that pull request
  Then one job "/omni:bug-fix #<issue> --ci <job>" is queued, continuing the parked job, with its key, maker and notify link
```

### AC-6 · test

```gherkin
Scenario: each condition holds the continuation back
  Given a parked job that would be continued
  When it is already continued, or its cancel was asked, or its pull request is closed, or a check run of the awaited commit is still running before two hours
  Then shouldContinueCi answers no, naming why
```

### AC-7 · test

```gherkin
Scenario: a park expires after two hours
  Given a parked job whose awaited runs are still running
  And two hours have passed since it ended
  When the sync runs
  Then its continuation is queued
```

### AC-8 · test

```gherkin
Scenario: the migration stores a park
  Given the migration has run
  When the runner API stores a done job with outcome waiting-ci and a ci_wait
  Then the row holds both, a ci_wait with another outcome is refused, and a signed-in member cannot write either
```

### AC-9 · test

```gherkin
Scenario: the Runners page names a parked job
  Given a job done with outcome waiting-ci on pull request 7974
  When the Runners page lists it
  Then it reads "Waiting for CI" in the Jobs list under Running, in the waiting tone, with a link to pull request 7974, and not under Needs you
```

### AC-10 · test

```gherkin
Scenario: the skill parks on the reproduction's red and writes no fix
  Given the bug-fix skill's text
  When a test reads step 7 under OMNI_UNATTENDED
  Then it runs omni bug ci --once --fix none after opening the draft, and on exit 3 ends with "Outcome: waiting-ci" and a "Waiting for CI:" line with wait red, before any fix is committed
```

### AC-11 · test

```gherkin
Scenario: a red CI cannot see is never waited on twice
  Given the bug-fix skill's text
  When a test reads the continuation after wait red
  Then a reason other than a proven red sends step 12 straight to level C with that reason, and no second park
```

### AC-12 · test

```gherkin
Scenario: the job token reads CI runs when the installation allows it
  Given the App's installation on the job's repository holds Actions: read
  When a job's token is minted
  Then it asks actions: read beside the permissions it asked before
```

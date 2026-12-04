# Bug 3579: omni bug ci names a skipped job when the reproduction run was cancelled

## Triage

- **Domain:** bug fix proof, level B (`kit/lib/bug/ci.ts`, `redJob`)
- **Risk:** medium — a person reading a bug-fix pull request is sent to a CI condition that is not the cause; the pull request stays a draft either way, and the runs page shows the cancelled job (Jev, 0.78)
- **Regression:** new bug — no evidence this ever worked: #3522 added the cancelled reason after the skipped one, so it never won while a job was skipped

## Reproduction

- **File:** `kit/lib/bug/ci.test.ts`
- **Level:** unit
- **Red:** `+   "line": "job deploy skipped",` (expected `"line": "the reproduction run was cancelled"`)

## Fix

`redJob` looked for a skipped job before a cancelled one, and the first skipped job won. A job that a CI skips on every pull request (a deploy job) then hid the cancelled reproduction run, even after `omni bug ci` had rerun it once, and level B's reason named that job. A cancelled run now comes before a skipped job, because it hides whether the test fails at all. A skipped job is still the reason when nothing was cancelled.

## Guard

The reproduction in `kit/lib/bug/ci.test.ts`: a skipped `deploy` job beside a cancelled run, read by `proveCi` and by `proveRed` (`--fix none`). With the old order it fails.

## Mutation

mutation: no changed core file against origin/main (b2a49899): nothing to mutate

## Still open

- At level B, a job a CI skips on every pull request (a deploy job) still hides every check passed: when the reproduction's checks all pass, omni bug ci names that skipped job instead.

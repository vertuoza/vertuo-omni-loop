# Bug 3587: omni bug ci fails level B with "gh failed: no output" when a CI job log is over 1 MB

## Triage

- **Domain:** kit: the bug-fix proof ladder, level B (`omni bug ci`, `kit/bin/commands/bug-ci.ts`)
- **Risk:** medium — whoever proves a bug fix from CI on a repository whose failing job logs more than 1 MB gets a false level B failure; the proof falls back to level C on the machine that made the fix, so there is a workaround.
- **Regression:** new bug — no evidence this ever worked: `gh()` has passed no `maxBuffer` since `omni bug ci` was added (e92e7a568, #2579)

## Reproduction

- **File:** `kit/bin/bug.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected 'gh failed: no output' to be '' // Object.is equality`

## Fix

`gh()` in `omni bug ci` ran with Node's default 1 MB buffer, so a job log of 2.9 MB made Node throw ENOBUFS with an empty stderr, which `ghReason` read as `no output`. `gh()` now runs with a 64 MB buffer, and an output past it is named `its output passed the 64 MB buffer (ENOBUFS)`.

## Guard

The reproduction itself: a real child process prints a log over 2.9 MB under the options `omni bug ci` passes to `gh`, so a call without a large enough `maxBuffer` fails it (red on the code before the fix).

## Mutation

mutation: no changed core file against origin/main (bb7fb755): nothing to mutate

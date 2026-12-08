# Bug 3600: omni bug ci stops on a failed job that has no log

## Triage

- **Domain:** kit · `omni bug ci` (level B of the bug-fix proof)
- **Risk:** medium — every repository whose CI declares a check run through the API and leaves it red (a label gate) never gets a CI proof: `/omni:bug-fix` falls to level C or D; workaround: build red.txt and green.txt by hand from the job logs
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/bug.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected 'gh failed: log not found: 12' to be '' // Object.is equality`

## Fix

`withLogs` read the log of every failed job through `gh run view --job <id> --log` and threw on the first error, so a check run declared through the API, listed among the jobs with no log, stopped the command. `jobLog` now reads gh's `log not found` as an empty log, and the search for the test goes on in the other jobs; any other gh error still stops it.

## Guard

none — the reproduction case in `kit/bin/bug.test.ts` is the guard.

## Mutation

not run — the worktree could not install its dependencies (401 on npm.pkg.github.com for `@vertuoza/*`)

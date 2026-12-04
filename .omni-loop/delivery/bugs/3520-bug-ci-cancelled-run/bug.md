# Bug 3520: omni bug ci reads a cancelled reproduction run as green

## Triage

- **Domain:** bug fix proof, level B (`kit/lib/bug/ci.ts`, `kit/bin/commands/bug-ci.ts`)
- **Risk:** high — a repository whose CI cancels in-progress runs on pull requests can never prove level B; the proof falls back to level C or D, with a misleading reason.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/bug.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected 'every check passed on aaaaaaa' to be 'the reproduction run was cancelled' // Object.is equality`

## Fix

`omni bug ci` only read a `failure` conclusion as red. With `cancel-in-progress`, pushing the fix cancels the reproduction commit's run, so its jobs end `cancelled`, and the command reported `every check passed` or a missing failed log. A finished side with a cancelled job and no failed one is now rerun once per run with `gh run rerun` (the same commit; the fix's runs only after the reproduction's have finished, since a rerun cancels the other commit's run in such a CI), and its new conclusion is waited for within `--wait`. When the rerun is refused or cancelled again, level B's reason is `the reproduction run was cancelled`.

## Guard

The unit tests in `kit/bin/bug.test.ts` (a cancelled run is rerun then read as red, a refused rerun, `--once`, the fix's run), `kit/lib/bug/ci.test.ts`, and `kit/lib/bug/proof-body.test.ts` for the new reason.

## Mutation

mutation: no changed core file against origin/main (cd185403): nothing to mutate

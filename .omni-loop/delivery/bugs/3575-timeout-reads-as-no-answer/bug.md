# Bug 3575: a slow Supervisor reply reads "the app answered no …" instead of timed out

## Triage

- **Domain:** kit runner — the Supervisor seat's calls to the Omni app (`kit/lib/runner/api.ts`)
- **Risk:** low — only the runner's log line is wrong: whoever reads it looks for a fault in the app's replies instead of a slow app; the next look works and no job is affected
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/runner/supervisor-api.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected RunnerRefused: refused (the app answered … to be an instance of RunnerUnreachable`

## Fix

A call's 10 s timeout also bounds reading the reply's body, and `json()` turned a body cut while it was read into `{}`, so the schema check blamed the app ("the app answered no messages"). Now a body read that fails throws `RunnerUnreachable` naming the call, `timed out` or `unreachable`, as a fetch that fails already does; the seat's own stop still passes through as it is.

## Guard

The reproduction, beside two tests in the same file: a connection dropped while the body is read says unreachable (an empty reply still reads as none), and the seat's own stop passes through unchanged. Each fails on the old `json()`.

## Mutation

mutation: no changed core file against origin/main (b2a49899): nothing to mutate

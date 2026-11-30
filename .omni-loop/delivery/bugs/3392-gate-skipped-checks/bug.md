# Bug 3392: the mission gate holds a pull request on checks skipped by design

## Triage

- **Domain:** missions: the merge gate of a mission branch (`apps/omni-app/src/missions/gate.ts`)
- **Risk:** medium — every mission whose target repository skips CI jobs by design stalls at the join; a person can still merge into the mission branch by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/gate.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected { decision: 'waits', lacks: [ …(4) ] } to deeply equal { decision: 'merge' }`

## Fix

The gate read a check run that ended `skipped` or `neutral` as "not judged", so a pull request whose deciding checks all passed waited forever on the jobs it skips on purpose (deploy, token, watch, matrix placeholders). It now leaves those runs out, as the ready check's `ciCheck` does (`kit/lib/ready/checks.ts`), never counting them a pass (BL-GATE-1): when only left-out runs are on the head, it waits with "no check that decides has run on its head". A `cancelled` run stays "not judged", with its reason: it ended without deciding, it never passes, and a repair's fix is not refused for it (`judgeFix` in `repair.ts` reads the same checks).

## Guard

none — the reproduction cases in `gate.test.ts` and `supervisor.repair.test.ts` are the guard; a parity test against the ready check's `ciCheck` would need a new export of a private function

## Mutation

mutation: no changed core file against origin/main (ca307839): nothing to mutate

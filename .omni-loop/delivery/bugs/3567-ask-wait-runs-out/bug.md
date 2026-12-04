# Bug 3567: omni ask reads its own wait running out as 'cannot reach' and abandons the round

## Triage

- **Domain:** kit — ask mode, `omni ask question` and `omni ask wait` (PRD 1831): `kit/lib/ask/question.ts` (`settle`) and `kit/lib/ask/round.ts` (`awaitRound`)
- **Risk:** medium — an agent asking through `omni ask question` or `omni ask wait` sometimes gets exit 3 and "cannot reach" with its round abandoned on the page when its wait simply ran out; rare outside CI, and the agent can ask again in its chat
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/ask/question.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected { kind: 'elsewhere', …(2) } to deeply equal { kind: 'open', round: 'round-1' }` (received reason `cannot reach omni.example.com: allow it in your environment's network access`)

## Fix

`settle` read a wait call that timed out as the wait running out only once `Date.now()` had reached the deadline. The call's timeout is a timer on libuv's monotonic clock, which can fire up to a millisecond before `Date.now()` gets there. When it did, the timeout was read as a network failure: the round was abandoned and the command exited 3 with "cannot reach". On CI that made `kit/bin/ask-question.test.ts` flaky, since its fake server holds each wait for 50 ms, as long as the test's whole wait. Now `awaitRound` decides it with no clock: a call cut by its own timeout, when that timeout was the time left, is the wait running out (`open`). Every other failure is still `failed`, and the hook, which treats both alike, does not change.

## Guard

The new `awaitRound` case in `kit/lib/ask/round.test.ts`: a last call cut by its own timeout is `open` whatever the clock reads, while a timeout on a call given `callMs` with more time left, an unreachable page, and a timeout reply with a status are still `failed`. It fails on the default branch's `awaitRound`.

## Mutation

`pnpm mutation:changed --base origin/main`: no changed core file against origin/main (9094321b), nothing to mutate. `kit/lib/ask/` is not in the mutation core.

## Still open

- The CLI cuts each wait call at `CALL_MS` (50 000 ms in `kit/lib/ask/question.ts`), the same as the server's own hold (`WAIT_MS`, 50 000 ms in `apps/galaxy/src/ask/api.ts`), with no margin, while the hook uses 60 000 ms: a call the server holds for its full 50 s can time out on the client first and be read as a failure.

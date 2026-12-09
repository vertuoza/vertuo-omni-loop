# Bug 3613: a parked bug-fix job fails after 3 resumes when a notification wakes it past its hand-off

## Triage

- **Domain:** runner — the claude adapter's `waiting` reading (`kit/lib/runner/agents/claude.ts`) and the bounded resume in `kit/lib/runner/job.ts`
- **Risk:** medium — a hosted bug fix that parks on CI while a background command of its own later notifies fails instead of parking, so its fix is never written; a person relaunching the job is the workaround (Jev, 0.59)
- **Regression:** yes — 36d8c98ce (#3289, the `waiting` reading and its three resumes) reads the hand-off of a park that 779bae1f4 (#3483, PRD 3480) brought as waiting, as soon as the last turn names a notification or the background

## Reproduction

- **File:** `kit/lib/runner/agents/claude.waiting.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected true to be false // Object.is equality` (reads a run that wrote its hand-off as finished, whatever a later turn says of a notification or the background)

## Fix

The cause, from the failed job's own log: the session wrote its park hand-off (`Outcome: waiting-ci` and a valid `Waiting for CI:` line), then a background lint wait it had started earlier finished. Its notification woke one more turn, which said "That notification is just the lint wait finishing; it changes nothing." The `waiting` reading took "wait" plus "notification" as a session waiting on its background work and resumed it. Each resume answered "Nothing of mine is still running in the background…" and repeated the hand-off, whose `Waiting for CI:` line matches "wait", so it read as waiting again until the third resume failed the job. The job was never recorded as parked and its `--ci` continuation never ran. The adapter now reads a run that said its skill's hand-off (an `Outcome:` line standing alone, in a `result` or a message of its own, never in text it was given) as finished, whatever it said after it.

## Guard

`kit/lib/runner/job.wake.test.ts` runs the failed job's stream shape (a park hand-off, a background command's notification, then a turn naming "wait" and "notification") through `runJobProcess`: one run, no resume, the `Waiting for CI:` line in the log. It fails on the default branch's adapter and passes with the fix.

## Mutation

Mutation: not set here — `kit/lib/runner/` is outside the delivery core `stryker.config.ts` mutates; `pnpm mutation:changed` mutates no file of this change.

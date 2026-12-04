# Bug 3550: a runner sends a job's save again and again once the app holds it

## Triage

- **Domain:** runner · job saves (`kit/lib/runner/checkpoint.ts`, `sendSave`)
- **Risk:** high — The job's work is safe in the app, but each sweep and restart uploads another copy of the bundle (up to 100 MB) that nothing records, and the runner log reports a failure; no workaround. (Jev, 0.90)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/runner/checkpoint.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected { kind: 'local', …(2) } to match object { kind: 'portable', why: null }

## Fix

When the app recorded a save but its answer timed out, the runner never marked the save sent, so every sweep and restart uploaded the bundle again and the app refused each record with a 409, the job's save already in the bucket. The record call now turns that 409 into its own refusal, `SaveHeld`, and `sendSave` marks the save sent on it, so no sweep sends it again; the runner prints that its save was in the app already.

## Guard

The reproduction in `checkpoint.test.ts` (a 409 on the portable record marks the save sent) and a case in `api.checkpoint.test.ts` (a 409 on record throws `SaveHeld`).

## Mutation

mutation: no changed core file against origin/main (6c12839e): nothing to mutate

## Still open

- Each send of a save the app already held uploaded one more bundle that no record names, so the bucket keeps those copies until something removes them.
- The app's checkpoint route timed out answering the runner (link and record), which is how the first send was recorded but unseen.

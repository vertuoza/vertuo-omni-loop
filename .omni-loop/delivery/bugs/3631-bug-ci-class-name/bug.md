# Bug 3631: omni bug ci misses a PHPUnit red named by its class, and a park push cancels the reproduction's run

## Triage

- **Domain:** bug fix proof, level B (`kit/lib/bug/runners.ts`) and the bug-fix skill's **Parking for CI**
- **Risk:** high — a PHPUnit reproduction named by its class (the name agents give it) never proves level B, and the reason shown, a cancelled run, sends the reader to the wrong cause; with A and C failing too the pull request never leaves draft.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/bug/runners.test.ts`, `kit/lib/bug/ci.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected { kind: 'none' } to deeply equal { kind: 'red', runner: 'phpunit' }`

## Fix

`namesTest` matched a name against the tail of a runner's title only, so `PhotoNoteTest` never named `PhotoNoteTest::testKeepsTheLetters with data set #0`: the failed PHPUnit logs read as `none`, and the reason that surfaced was the `Merge Protection` run the job's own park-record push had cancelled. A name may now also stop short of the test: a file, class or group names every test it holds. The skill's **Parking for CI** now says a park pushes nothing after the commit it waits on; the continuation writes the `Parked for CI` line.

## Guard

The unit tests in `kit/lib/bug/runners.test.ts` (a class names its failed methods, data rows included; another class does not) and `kit/lib/bug/ci.test.ts` (the shape seen on a nimbus-soft pull request: a failed PHPUnit job naming the class beside a cancelled run proves the red).

## Mutation

mutation: not run here

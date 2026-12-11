# Bug 3636: omni bug ci cannot read a vitest red when gh prints its colours as ^[ text and a project label precedes the file

## Triage

- **Domain:** kit · `omni bug ci`, level B of the bug-fix proof (`kit/lib/bug/runners.ts`, `kit/lib/bug/ci.ts`)
- **Risk:** medium — every vitest red in a coloured CI log, read through `gh run view --log` (which prints ESC as `^[`), is missed at level B: a bug fix whose red only CI sees cannot prove it there, and its job never writes the fix; level C helps only when the reproduction ran on the machine that made the fix (Jev, 0.67)
- **Regression:** yes — #3607 (`232a86aa5`, PRD 3606: the runner table), v0.0.793..v0.0.794: on the two commits of demo-org/nimbus-apps#3047, v0.0.793's `omni bug ci --once` exits 0, v0.0.801's exits 1 with `no known test runner in the failed log of unit-tests`

## Reproduction

- **File:** `kit/lib/bug/ci.test.ts`, `kit/lib/bug/runners.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected 'no known test runner in the failed lo…' to be 'proven' // Object.is equality`

## Fix

`gh run view --log` prints each ESC of a coloured log as the two characters `^[`, and `runners.ts` stripped real ESC sequences only, so no line of a vitest log read as vitest's; and a vitest project's label (` FAIL   unit  src/a.test.ts > t`, or `|unit|` with no colour) stood where `VITEST_HEADER` wanted the file, so the named test was never found. Both forms of escape are now stripped (`uncoloured`), the header allows a label between `FAIL` and the file, and `ci.ts` reads and excerpts the log's lines without their colours, so `red.txt` and `green.txt` carry plain text. Seen in production on demo-org/nimbus-apps#3047: the fixed bundle exits 0 there and writes both files.

## Guard

The unit tests in `kit/lib/bug/runners.test.ts` (a vitest log as gh prints it reads red; a header with a project label, coloured or not, names its file and test, and a suite that did not load still reads as one; a passing listing printed with `^[` reads as passed) and `kit/lib/bug/ci.test.ts` (the shape seen in production: a failed `unit-tests` job printed with `^[` and a project label proves the red, and both excerpts carry no colour code). Each fails on `main`'s `runners.ts` and `ci.ts` and passes on the fix.

## Mutation

mutation: no changed core file against origin/main (930353cb): nothing to mutate

## Still open

- omni bug ci writes green.txt from the last 20 lines of a passing job's log when the log does not name the test (Vitest's dot reporter never does), so it shows the job's cleanup, not the runner's Test Files and Tests summary.
- omni bug ci leaves gh's job, step and timestamp prefix on the first line of each step in red.txt and green.txt: gh puts a byte order mark before that line's timestamp, which GH_PREFIX in kit/lib/bug/ci.ts does not allow.

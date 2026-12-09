---
id: s4-02-failure-around-tests-read-as-the-named-one
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

When a failed job shows a file that did not load, or a setup step that broke, but does not say which tests that file held, should it count against the named test?

## The decision, in plain words

Yes, unless the same log lists the named test as passed: runners do not print the tests of a file that never loaded, so the red is refused and the proof moves to level C, where this machine runs the test. Two setup errors the logs print like a failure in the test itself (PHPUnit's, and a Jest hook's without a code frame) stay accepted, as every red was before.

## The intro, for fun

A file fell over before roll call, and nobody wrote down who was in it.

## The punchline, for fun

So the named test is marked absent, not failed, and gets checked in person at level C.

## The options, in plain words

A. A. Refuse the red with the failure's class unless the log lists the named test as passed (built).
B. B. Ignore a failure outside every test: the job says nothing of the named test, and the reason becomes no failed log names it.
C. C. Refuse only when the failure names the test's file, which needs the file in --test.

## What I had to decide

Should a failure outside every test refuse the red when the log does not list the named test as passed, or should it be ignored and the job read as saying nothing of the test?

## What I did meanwhile

The red is refused with the failure's class, and the proof goes on to level C.

## What it costs to change later

A constant: one line of readRed in kit/lib/bug/runners.ts and its test.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- A load failure in another test file of the same job is put on the named test: a false refusal, never a false red, and level C still proves the red. (author)
- A PHPUnit setUp error and a Jest hook error with no code frame stay accepted as reds, as every red was before this slice: the logs print them like an error in the test's body. (author)

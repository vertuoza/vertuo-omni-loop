---
id: s4-03-bug-test-red-log-runner-shaped
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
excuses: [kit/bin/bug.test.ts]
---

## The question, in plain words

The existing end-to-end tests of omni bug ci used a red log that no test runner writes, and they now fail on the stricter reading. Changing them touches a test file outside this slice's territory: is that change welcome?

## The decision, in plain words

The tests' fake red log now carries the line Vitest prints for a failing test, through one new constant, and the seven places that expected the old line read the new one. Nothing else in that file changed, and every test in it passes.

## The intro, for fun

The old fake log said FAIL in a voice no real runner uses.

## The punchline, for fun

It now speaks fluent Vitest, one constant and seven lines later.

## The options, in plain words

A. A. Change the fake red log of the command's own tests here, with the slice that makes it fail (built).
B. B. Leave that test file to the slice that owns it, which fixes the failing tests after this one merges.

## What I had to decide

Keep the change to kit/bin/bug.test.ts in this slice, or move it into the slice that owns that file?

## What I did meanwhile

The change stays in this slice's pull request: without it, the omni bug ci tests of that file fail.

## What it costs to change later

A constant: one test constant and seven expectations in kit/bin/bug.test.ts.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Slice s1 owns kit/bin/bug.test.ts in the same wave: the two changes touch different lines, but the wave merges them one after the other and may need to resolve them. (author)

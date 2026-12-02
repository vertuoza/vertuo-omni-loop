---
id: s1-02-version-two-read-when-dimensions-declared
prd: 3475
slice: s1
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
---

## The question, in plain words

A law variants file is read as the new kind only when it lists its dimensions, so a new-kind file that forgets them is told its version must be 1. Is that the right message?

## The decision, in plain words

A file is read as the new kind when it lists dimensions, and as the old kind otherwise. Every old file reads, fails and explains itself exactly as before, and a file that says version 2 but lists no dimensions is told to be version 1.

## The intro, for fun

Two shapes of file, one door to check them both.

## The punchline, for fun

The door looks for dimensions first, then asks for the version.

## The options, in plain words

A. A. Read as version 2 a file that lists dimensions, as version 1 any other, so old files fail as they always did (built).
B. B. Read by the stated version: a file saying version 2 is checked as the new kind and told its dimensions are missing.
C. C. Read by the stated version, and say 'version — must be 1 or 2' for any other number.

## What I had to decide

How the check tells an old file from a new one: by whether it lists dimensions (built), or by the version number it states.

## What I did meanwhile

parseLawVariants reads a file with a dimensions key against version 2's schema and any other against version 1's. A file stating version 2 with no dimensions gets version 1's problems, first among them 'version — must be 1', as the PRD 3375 tests expect.

## What it costs to change later

Switching to the version number is one condition in parseLawVariants and the expectation of one test of PRD 3375 (business-laws-load.test.ts) and two of this slice.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec says both versions read, but not which schema judges a file that matches neither; the rule kept the PRD 3375 tests' expectations untouched, as the plan asks (author).

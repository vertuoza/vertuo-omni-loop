---
id: s2-01-evidence-skips-fixes-records
prd: 3606
slice: s2
rank: medium
bears-on: none
raised: 2026-12-09
wave: 2
---

## The question, in plain words

Should a mega bug fix, whose code lives in other repositories, also have its Path and Handed cause lines read again?

## The decision, in plain words

The new checks read the pull request body of a single-repository bug fix against the base branch. A mega bug fix keeps its code in the pull requests of its rows, so there is no base branch here to compare with: its body is not read for these two lines, and a line that names no symbol and file counts as a fault.

## The intro, for fun

Some fixes live in one place, some in many.

## The punchline, for fun

A check cannot read a map the other repositories hold.

## The options, in plain words

A. A. Skip the Path and Handed cause checks for a record with a Fixes section (as built).
B. B. Read them against each row's repository, in a later slice.

## What I had to decide

Confirm that a record with a Fixes section skips the Path and Handed cause checks, or ask for them per row.

## What I did meanwhile

A mega bug fix body is graded for its proof only, as before.

## What it costs to change later

A constant: removing the skip in the bug command turns the checks on for those records.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec does not say how a Fixes record is graded for these lines (author)

---
id: s4-01-refused-red-class-order
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

When a test's failure fits two of the refused classes at once, for example an import of a file that does not exist, which class should the refusal name?

## The decision, in plain words

The refusal names the most specific cause first: a missing module, class or function, then a syntax or fatal error, then a file that did not load, then a setup hook. A syntax error counts as fatal only when the file itself did not load; inside a test, it is the code under test failing and the red is accepted.

## The intro, for fun

Two labels fit the same broken import, and the log only has room for one.

## The punchline, for fun

The most specific label wins, the way a doctor names the fracture before the limp.

## The options, in plain words

A. A. Most specific first: missing symbol, fatal error, suite did not load, setup failed; a syntax error in a test body is accepted (built).
B. B. Where it failed first: suite did not load or setup failed whenever the failure is outside a test, whatever the message says.
C. C. A single class for any failure outside the test's body, with no finer reason.

## What I had to decide

Is this order right: missing symbol, then fatal error, then suite did not load, then setup failed, with a syntax error inside a test body still accepted as a red?

## What I did meanwhile

omni bug ci names the classes in that order. Every class is refused the same way and sends the proof to level C, so only the word in the reason changes.

## What it costs to change later

A constant: the order of four checks in kit/lib/bug/runners.ts and their tests.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec lists the four classes but not which one wins when two fit; AC-8 calls a failed import 'suite did not load', which this order keeps for an import that throws, and names 'missing symbol' for an import of a file that is not there. (author)
- BR-PRODUCT-17 (a failing test named by file, groups and title joined by ' > ') is followed for the test's name, and P-PRODUCT-60 (a check turns red only on a finding it can show) for refusing nothing it cannot read.

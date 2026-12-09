---
id: s7-01-ten-cases-are-invented
prd: 3606
slice: s7
rank: medium
bears-on: none
raised: 2026-12-09
wave: 4
---

## The question, in plain words

The ten test cases that prove the new checks are made up, not taken from the real fixes that went wrong. Is a made-up case close enough, or should someone check the checks against the real fixes by hand before this ships?

## The decision, in plain words

The ten cases are small invented stories, each standing for one kind of slip seen in real fixes, because the code base may hold no real pull request, customer or project.

## The intro, for fun

Ten stories, every one of them fiction, each one based on a slip that really happened.

## The punchline, for fun

The question is whether the rehearsal is close enough to the real show.

## The options, in plain words

A. A. Keep the invented cases and ship as is.
B. B. Keep the invented cases, and have a person run the checks once on the real fixes outside the repository, reporting counts and verdicts only.
C. C. Hold the PRD until that run on the real fixes is done and its verdicts match.

## What I had to decide

A keeps the invented cases and ships. B keeps them in the code base and adds a one-time manual run of the new checks on the real fixes, outside the repository, with only counts and verdicts reported. C holds the PRD until such a run has been done.
Decided by: Jev (hardToRevert 0.58) · agent said true

## What I did meanwhile

The invented cases are built and merged into the feature branch; the feature PR stays a draft until this is answered.

## What it costs to change later

B or C is one afternoon of a person running omni bug and omni bug ci on the real pull requests and comparing the verdicts with the ones the cases expect; nothing in the code base changes unless a verdict differs.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether the invented cases cover every kind of slip the real fixes showed was judged from the PRD's own list, not re-checked against the real pull requests.

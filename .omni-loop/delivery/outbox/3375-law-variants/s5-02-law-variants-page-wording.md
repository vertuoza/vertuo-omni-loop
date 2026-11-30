---
id: s5-02-law-variants-page-wording
prd: 3375
slice: s5
rank: medium
bears-on: none
raised: 2026-11-30
wave: 3
---

## The question, in plain words

The spec leaves a few small things on the Law variants page open. Do you agree with how they were settled?

## The decision, in plain words

A file with no variant reads like no file and names where to add one, the notice shortens the commit, and an id the pack or the product does not hold shows as plain text, not a link.

## The intro, for fun

A page with nothing on it still has to say something.

## The punchline, for fun

It says it in seven words or fewer.

## The options, in plain words

A. A. These settings, as built.
B. B. The full commit id in the notice, and every id a plain link to the Business laws or Legal section.

## What I had to decide

Choices the spec does not settle: an empty variants file reads as 'No law variant yet.' with 'Add one to <file>.'; the unreadable notice shortens the commit to 7 characters; a Laws id links to the law's file at the pack's commit (the Business laws table has no per-law anchor), a Legal id links to its page only when the product holds it active; the sub-menu count is 0 with no file and hidden when the file does not read; the matrix is drawn with the design system's Table (the page's own raw table is refused by the design ratchet), which has no row under a row, so each variant's On and off disclosure sits under its feature in the first cell, not on a row of its own as the mockup draws it; the demo's fictional variant text was shortened (in the loader, outside the territory) so the word pass finds nothing on the demo's Law variants page.

## What I did meanwhile

All of it is in law-variants-section.ts, one constant or one line each.

## What it costs to change later

Changing any of them is one line in that file and its test; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec gives the empty and unreadable texts and the matrix columns, not these small points; the design screen file does not either.

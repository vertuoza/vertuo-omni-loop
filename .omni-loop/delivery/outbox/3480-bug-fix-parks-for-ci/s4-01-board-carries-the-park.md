---
id: s4-01-board-carries-the-park
prd: 3480
slice: s4
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The Runners page can only show a job waiting for the checks if the job list it reads carries that wait. Should this slice add it there, although those files belong to other slices?

## The decision, in plain words

Yes: the job list now carries the waiting word and what the job waits on, a small change in the two shared runner files, so the page can show it.

## The intro, for fun

The page was asked to paint a parked car, but nobody had told it the car was parked.

## The punchline, for fun

So the job list got two small new fields, and the page got its paint.

## The options, in plain words

A. Add the waiting word and its detail to the job list here: a thirty-line change in the shared runner files, next to the page.
B. Leave the shared files to the slice that owns them: this slice waits for it, then the page reads what it adds.

## What I had to decide

Keep the small addition to the shared runner files inside this slice (A), or have the other slice that owns those files add it and this slice wait (B).
Decided by: Jev (hardToRevert 0.40) · agent said false

## What I did meanwhile

The job list now accepts the waiting word and carries what the job waits on, only for a job that parked; every other end reads as before, and the terminal's view of a PRD's jobs is unchanged.

## What it costs to change later

Option B moves about thirty lines to another slice and delays this one until it lands: under an hour, and no stored data changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The plan lists the page folder alone for this slice, yet the job list the page reads is built in the shared runner files; the spec does not say which slice adds the field.

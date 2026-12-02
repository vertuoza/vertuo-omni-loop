---
id: s4-02-park-reads-done-after-two-hours
prd: 3480
slice: s4
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The page cannot see whether a parked job's pull request was closed or its cancel was asked, so Omni will never continue it. When should the page stop showing it as waiting?

## The decision, in plain words

Two hours after it parked: past that point, if nothing continued it, the page shows it as Done instead of waiting forever.

## The intro, for fun

A job waiting for a bus that was cancelled should not wait at the stop until Christmas.

## The punchline, for fun

So after two hours with no bus, the page lets it go home as Done.

## The options, in plain words

A. Treat two hours after the park as the end of the wait on the page, the same span Omni uses to continue anyway.
B. Keep every parked job waiting until a continuation exists, and let a closed pull request stay waiting.

## What I had to decide

Show a parked job as Done once its two hours have passed with nothing continuing it (A), or keep it waiting until a continuation appears (B).
Decided by: Jev (hardToRevert 0.52) · agent said false

## What I did meanwhile

A parked job reads Waiting for CI until two hours after it parked, then Done unless a job continues it; a continuation that arrives late still names it.

## What it costs to change later

Option B means the page asks the server whether the pull request is still open for each parked job: about half a day, no stored data changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec says a closed or merged pull request leaves the job Done, but the page has no read of the pull request's state.

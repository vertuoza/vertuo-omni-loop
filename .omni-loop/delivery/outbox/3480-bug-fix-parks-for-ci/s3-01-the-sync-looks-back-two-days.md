---
id: s3-01-the-sync-looks-back-two-days
prd: 3480
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The 15-minute catch-up looks at parked bug fixes that were not carried on. How far back should it look, and how many should it read each time?

## The decision, in plain words

It reads the parked bug fixes that ended in the last two days, at most a hundred each run, oldest first. Older ones were carried on already or their pull request closed.

## The intro, for fun

The catch-up has a good memory, just not an infinite one.

## The punchline, for fun

Two days back is where it stops reminiscing.

## The options, in plain words

A. Two days back, a hundred at most each run.
B. Every parked bug fix never carried on, however old, with no limit.
C. A shorter window, such as six hours, to read GitHub less often.

## What I had to decide

The spec says the sync reads every parked job not continued. Read unbounded, the list grows with every closed pull request whose park never continues, and each one costs a GitHub read every 15 minutes.

## What I did meanwhile

The sync reads parks ended in the last 48 hours, at most 100 per run, oldest first. A park continues two hours after it ended at the latest, so 48 hours leaves a galaxy down for a day room to catch up.

## What it costs to change later

Two constants: the look-back and the batch size. No data to migrate.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- How many bug fixes park at once on the busiest workspace (author)

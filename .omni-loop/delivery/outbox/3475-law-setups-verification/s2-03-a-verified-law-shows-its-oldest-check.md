---
id: s2-03-a-verified-law-shows-its-oldest-check
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

When a law is verified on several countries, which check should its Verified line show, and which of two checks of the same day decides?

## The decision, in plain words

A verified law shows the oldest of the checks that keep it verified, the one that will go stale first. Of two checks of the same day on the same country, the one written later in the file decides.

## The intro, for fun

Two checks of the same day both raise their hand to speak for the law.

## The punchline, for fun

The one written last gets the microphone, and the oldest one sets the clock.

## The options, in plain words

A. Show the oldest check that keeps the law verified; the later of two same-day checks decides (built).
B. Show the newest check; the later of two same-day checks decides.
C. Show the oldest check; of two same-day checks, a live or code one decides over an untestable one.

## What I had to decide

Which record a verified law's status text names (the spec's example shows one record, `live 2026-11-30 · v3.16.0`, for a law covered on several values), and how a tie on the day between two records of one value is broken (the spec says only the freshest decides).

## What I did meanwhile

lawStatusText in kit/lib/knowledge/law-checks.ts names, for a verified law, the record of its verified values with the most days; freshest takes the later record in the file on the same day.

## What it costs to change later

A constant each: a reduce in lawStatusText and a comparison in freshest. No file format changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec shows a verified line with one record only and does not say which, nor how a same-day tie is broken.

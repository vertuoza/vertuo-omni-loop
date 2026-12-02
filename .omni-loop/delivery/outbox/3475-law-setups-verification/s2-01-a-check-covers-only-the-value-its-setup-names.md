---
id: s2-01-a-check-covers-only-the-value-its-setup-names
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

When a country must be covered, should a check that names no country count for every country, at least when it says the law cannot be tested?

## The decision, in plain words

A check counts for a country only when its setup names that country, even a check that says the law cannot be tested. A law covered by country with only a check naming no country reads never checked for each country.

## The intro, for fun

A note pinned to no country at all walks into a room that asks for one per country.

## The punchline, for fun

It is told politely that it has to pick one.

## The options, in plain words

A. A check counts only for the covered values its setup names, untestable included (built).
B. An untestable check that leaves a covered dimension out counts for every value of it; a live or code check still needs the value.
C. Any check that leaves a covered dimension out counts for every value of it.

## What I had to decide

Whether a law check whose setup leaves out a covered dimension counts for each value of that dimension. The spec says the freshest record whose setup has that value decides, yet its own example records an untestable Legal entry with an empty setup.

## What I did meanwhile

lawStatus in kit/lib/knowledge/law-checks.ts matches a covered value only against records whose setup names it (setup[dimension] === value), untestable records included. With no covered dimension, any record of the id counts for the single slot.

## What it costs to change later

A constant: one filter in valueStatus. Letting an untestable record with no value cover every value is a two-line change, no file changes and no migration.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec's own example, an untestable L-PRIVACY-2 with an empty setup, reads never checked under this rule once a dimension is covered; the spec does not say whether that is intended.
- (author) Whether a live or code check naming no covered value should ever cover them all was not asked; it does not, here.

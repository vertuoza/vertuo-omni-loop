---
id: s7-01-demo-legal-entry-has-no-check
prd: 3475
slice: s7
rank: medium
bears-on: none
raised: 2026-12-02
wave: 4
---

## The question, in plain words

In the demo with no database, the Legal entry on show has no verification record, so its Verified block does not appear there. Should the demo's fictional checks gain a record for it?

## The decision, in plain words

The Verification section, the Verified column and the Holds in chip show in the demo. A Legal entry's page shows its Verified block only when a check names it, and the demo's checks name none, so that one block is never seen without a database.

## The intro, for fun

A block that only shows when someone checked, in a demo where nobody did.

## The punchline, for fun

The demo is now honest about what it has not verified.

## The options, in plain words

A. A. Leave the demo as it is: the Legal entry's Verified block is seen only with a database.
B. B. Add one fictional record for the demo's Legal entry in the demo's checks file, in a small follow-up slice.

## What I had to decide

This slice may not edit the demo's data (business-laws-load.ts belongs to an earlier slice), so it kept the page as the spec says: a block only for an entry a check names. The page and its tests are proven with a read that carries a record. Adding one fictional record for the demo's Legal entry is a one-line change in the demo's checks file.
Decided by: Jev (hardToRevert 0.64) · agent said false

## What I did meanwhile

Everything else of the Verification section shows in the demo; the Legal entry's page shows no Verified block there.

## What it costs to change later

One fictional record in the demo's checks file, outside this slice's territory.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the spec's "Demo mode shows the blocks" meant the Legal entry's block too (author)

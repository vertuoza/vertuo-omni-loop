---
id: s3-03-the-continuation-acts-for-the-same-person
prd: 3480
slice: s3
rank: high
bears-on: BR-PRODUCT-125
raised: 2026-12-02
wave: 2
---

## The question, in plain words

When a parked bug fix is carried on, the spec lists what the new job keeps: its key, who made it, where it runs and its link. Should it also keep whom the job was acting for?

## The decision, in plain words

Yes: the new job acts for the same person the parked one did, so it is still credited and shown to them. It is the same fix carried on, not a new request.

## The intro, for fun

The bug fix took a coffee break while CI ran.

## The punchline, for fun

It came back still working for the same boss.

## The options, in plain words

A. Keep whom the parked job acted for.
B. Keep only what the spec lists, and let the continuation act for nobody.

## What I had to decide

The spec names the key, the maker, the target, the notify link and continues. A key's job can also act for someone (acting_for). Dropping it would make the continuation read as the key's own work on the page.

## What I did meanwhile

The continuation copies acting_for from the parked job, beside the key, the maker, the target and the link, as the relaunch of a key's job does (BR-PRODUCT-125: a job that resumes on a key stays the key's).

## What it costs to change later

One field in the insert. No data to migrate.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the page shows a continuation's acting-for any differently from a relaunch's (author)

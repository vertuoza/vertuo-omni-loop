---
id: s3-04-an-app-sent-park-is-not-continued
prd: 3480
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

A parked bug fix is carried on in the name of the person who sent it, but some jobs are sent by Omni itself with no person behind them. Should those be carried on too?

## The decision, in plain words

No: a parked bug fix with no person behind it, or whose sender left the workspace, is not carried on. It stays done, and a person can rerun the fix by hand.

## The intro, for fun

A job with no sender is a letter with no return address.

## The punchline, for fun

We do not post the reply to nobody.

## The options, in plain words

A. Do not carry on a park with no member behind it.
B. Carry it on in the Omni app's name, with no membership check.

## What I had to decide

The continuation is queued in the sender's name, after the same membership and target checks as when they sent it. A job the Omni app sent has no person to check, and the answered-items continuation already refuses it.

## What I did meanwhile

A park whose sender is no member (or none) is held back with the same reason the answered-items continuation gives; the sync keeps asking until the look-back ends, and nothing is queued.

## What it costs to change later

A constant: a branch that queues an app-sent park in the app's name. No data to migrate.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the Omni app sends bug fixes that can park today (author)

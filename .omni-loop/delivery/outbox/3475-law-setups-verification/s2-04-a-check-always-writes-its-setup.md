---
id: s2-04-a-check-always-writes-its-setup
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

Should every check in the verification file have to write its setup, even an empty one, or may it leave the setup out?

## The decision, in plain words

Every check must write its setup, an empty one when nothing is to be named, and one that leaves it out is refused, naming where. Its release, reason and note may still be left out.

## The intro, for fun

A check arrives without saying where it looked.

## The punchline, for fun

The door asks it to write at least an empty address.

## The options, in plain words

A. A check must write its setup, empty when there is nothing to name (built).
B. A check that leaves out its setup reads as an empty setup.

## What I had to decide

Whether checks[].setup is required or defaults to an empty setup. The spec's field table lists setup as an object, with defaults for release and note only, and does not say.

## What I did meanwhile

The schema in kit/lib/knowledge/law-checks.ts requires setup; a check without it is refused as `checks[<n>].setup — is missing`. release, reason and note default to null.

## What it costs to change later

A constant: adding a default to one schema field. Accepting a missing setup later breaks no file; refusing it later would.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec's field table gives setup no default; BR-PRODUCT-179 lets a variant's check leave fields out, but it is about law-variants.json, not this file.

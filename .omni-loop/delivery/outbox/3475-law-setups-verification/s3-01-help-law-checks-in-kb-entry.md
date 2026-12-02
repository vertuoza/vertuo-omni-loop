---
id: s3-01-help-law-checks-in-kb-entry
prd: 3475
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 3
---

## The question, in plain words

The plan asks that the help screen for the new law-checks command exists, but the help table only allows one entry per top-level command and law-checks is part of the kb command. Is it enough that the kb help entry describes it?

## The decision, in plain words

The new law-checks command is described in the kb help entry (its usage line and its text), so the help for kb shows it; there is no separate help entry named law-checks.

## The intro, for fun

A new command moved in, and the building has no spare doorbell.

## The punchline, for fun

It shares the kb doorbell, and the sign above it now names it.

## The options, in plain words

A. A. Describe the command in the kb help entry only (built).
B. B. Add a top-level law-checks command that forwards to kb law-checks, with its own help entry, in a later slice.
C. C. Teach the help command to resolve a kb sub-command name to the kb entry, in a later slice.

## What I had to decide

Describe omni kb law-checks in the kb help entry, since the help table's guard allows one entry per top-level command and the plan's territory does not hold the command table.

## What I did meanwhile

The kb help entry's usage lists omni kb law-checks [--domain <key>] [--base <ref>] and its text says what it prints; the guide's knowledge page names omni help kb for it.

## What it costs to change later

A separate help law-checks entry would need a top-level law-checks command in the command table, a change to the table's guard counts and a file outside this slice's territory.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The plan says omni help law-checks describes the command; omni help kb does, and omni help law-checks answers that no command has that name.

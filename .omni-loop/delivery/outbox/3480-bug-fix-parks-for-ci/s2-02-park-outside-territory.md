---
id: s2-02-park-outside-territory
prd: 3480
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
excuses: [kit/lib/runner/runner.ts, kit/lib/runner/runner.test.ts, .github/workflows/supabase.yml, supabase/database.types.ts]
---

## The question, in plain words

This part had to touch four files its plan did not list, so that the runner's report, the database check and the database's description all know about a paused bug fix. Is that all right?

## The decision, in plain words

It touched them, keeping each change as small as it could: the runner's report now carries what a paused bug fix waits on, the database check runs the new proof on every pull request, and the database's description gains the new column.

## The intro, for fun

The plan drew a fence around this part, and the work needed to reach over it in four places.

## The punchline, for fun

Every reach is a few lines long, and each one is listed here for a person to see.

## The options, in plain words

A. A. Keep the four small changes in this part: the runner's report, its tests, one step of the database check and the database's description.
B. B. Move them to a part of their own, and hold this part until it lands.

## What I had to decide

Keep the four small changes here (A), or move them to a part of their own (B).

## What I did meanwhile

The four changes ship in this part: the runner's report and its tests, one new step in the database check, and the regenerated database description, which now matches what the migrations produce.

## What it costs to change later

Option B means taking the four changes out into a part of their own and holding this part until it lands: about an hour, and nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The plan lists the runner's log reader and its API client but not the runner itself, which is what sends the report (author).

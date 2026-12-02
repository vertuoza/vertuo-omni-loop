# Settled outbox items — PRD 3480

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s2-01-waiting-ci-its-own-word -->

## s2-01-waiting-ci-its-own-word — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 1

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s2-01-waiting-ci-its-own-word
prd: 3480
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
---

## The question, in plain words

Should a bug fix that is waiting for its checks count as one of the seven ways a bug fix ends, or be kept apart as a pause?

## The decision, in plain words

It is kept apart: waiting for the checks is a pause, not an end, so the seven endings stay as they are, and a program reading a job through an API key sees no ending for a paused bug fix yet.

## The intro, for fun

A bug fix waiting for its checks is like a cake in the oven: done is not the word yet.

## The punchline, for fun

So the pause got its own label instead of a seat at the endings table.

## The options, in plain words

A. A. Keep the pause apart: its own word, stored as an outcome, not one of the seven endings; an API key reads no outcome for it.
B. B. Make it the eighth ending: add it to the list the skill and the public API share.

## What I had to decide

Keep the pause apart from the seven endings (A), or add it as an eighth ending everywhere they are listed (B).

## What I did meanwhile

The runner reads the pause into its own word and the server stores it; the bug fix skill's list of seven endings, and the public API's list of outcomes, are unchanged.

## What it costs to change later

Option B means touching the bug fix skill's ending check and the public API's outcome list, outside this slice: about an hour, and no stored data changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec names waiting-ci as an outcome but does not say whether it joins the seven endings the skill checks (author).

```

<!-- /omni-outbox-settled: s2-01-waiting-ci-its-own-word -->

<!-- omni-outbox-settled: s2-02-park-outside-territory -->

## s2-02-park-outside-territory — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 1

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s2-02-park-outside-territory -->

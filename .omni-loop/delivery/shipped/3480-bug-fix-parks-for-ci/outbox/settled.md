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
- Became: BR-PRODUCT-184, P-PRODUCT-137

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
- Stays here: A one-off scoping choice for this slice; ADR-0169 already covers the regenerated types, and nothing else here is lasting.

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

<!-- omni-outbox-settled: s3-01-the-sync-looks-back-two-days -->

## s3-01-the-sync-looks-back-two-days — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s3
- Wave: 2
- Became: ADR-0176

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s3-01-the-sync-looks-back-two-days -->

<!-- omni-outbox-settled: s3-02-any-touch-on-the-pull-request-asks -->

## s3-02-any-touch-on-the-pull-request-asks — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s3
- Wave: 2
- Became: BR-PRODUCT-185

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s3-02-any-touch-on-the-pull-request-asks
prd: 3480
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The signal Omni receives names a pull request but not what happened on it, while the spec wakes a parked bug fix only when a round of checks finishes. Should any signal naming the pull request wake it?

## The decision, in plain words

Any signal naming the pull request asks whether its parked bug fix can carry on. The decision itself still waits until every check has finished, so an early signal only costs one look at GitHub.

## The intro, for fun

GitHub knocked on the door, but did not say why.

## The punchline, for fun

So we open every time and check who is there.

## The options, in plain words

A. Any signal naming the pull request asks; the decision filters out the early ones.
B. Only a finished round of checks asks: the App first says which event it is sending.
C. Only the 15-minute sync asks, and signals are ignored for parked bug fixes.

## What I had to decide

The touch route receives a repository and a pull request, with no event kind. Either every touch naming the pull request asks for the decision, or the touch must first carry its event kind (a change to the App that sends it, outside this slice's territory).

## What I did meanwhile

Every touch naming a pull request runs the decision for the jobs parked on it, after the response is sent. The decision reads the pull request and the check runs, and queues nothing while a run is still going, so an unrelated touch reads GitHub at background priority and changes nothing.

## What it costs to change later

A constant: filter the touch on its event kind once the App sends one. No data to migrate.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the App could cheaply add the event kind to the touch it sends (author)

```

<!-- /omni-outbox-settled: s3-02-any-touch-on-the-pull-request-asks -->

<!-- omni-outbox-settled: s3-04-an-app-sent-park-is-not-continued -->

## s3-04-an-app-sent-park-is-not-continued — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s3
- Wave: 2
- Became: BR-PRODUCT-186

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s3-04-an-app-sent-park-is-not-continued -->

<!-- omni-outbox-settled: s4-01-board-carries-the-park -->

## s4-01-board-carries-the-park — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s4
- Wave: 2
- Stays here: A one-off choice about which slice carries a thirty-line change; nothing lasting about how the product behaves or is built.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-01-board-carries-the-park
prd: 3480
slice: s4
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The Runners page can only show a job waiting for the checks if the job list it reads carries that wait. Should this slice add it there, although those files belong to other slices?

## The decision, in plain words

Yes: the job list now carries the waiting word and what the job waits on, a small change in the two shared runner files, so the page can show it.

## The intro, for fun

The page was asked to paint a parked car, but nobody had told it the car was parked.

## The punchline, for fun

So the job list got two small new fields, and the page got its paint.

## The options, in plain words

A. Add the waiting word and its detail to the job list here: a thirty-line change in the shared runner files, next to the page.
B. Leave the shared files to the slice that owns them: this slice waits for it, then the page reads what it adds.

## What I had to decide

Keep the small addition to the shared runner files inside this slice (A), or have the other slice that owns those files add it and this slice wait (B).
Decided by: Jev (hardToRevert 0.40) · agent said false

## What I did meanwhile

The job list now accepts the waiting word and carries what the job waits on, only for a job that parked; every other end reads as before, and the terminal's view of a PRD's jobs is unchanged.

## What it costs to change later

Option B moves about thirty lines to another slice and delays this one until it lands: under an hour, and no stored data changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The plan lists the page folder alone for this slice, yet the job list the page reads is built in the shared runner files; the spec does not say which slice adds the field.

```

<!-- /omni-outbox-settled: s4-01-board-carries-the-park -->

<!-- omni-outbox-settled: s4-02-park-reads-done-after-two-hours -->

## s4-02-park-reads-done-after-two-hours — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s4
- Wave: 2
- Became: BR-PRODUCT-187, P-PRODUCT-138

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-02-park-reads-done-after-two-hours
prd: 3480
slice: s4
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The page cannot see whether a parked job's pull request was closed or its cancel was asked, so Omni will never continue it. When should the page stop showing it as waiting?

## The decision, in plain words

Two hours after it parked: past that point, if nothing continued it, the page shows it as Done instead of waiting forever.

## The intro, for fun

A job waiting for a bus that was cancelled should not wait at the stop until Christmas.

## The punchline, for fun

So after two hours with no bus, the page lets it go home as Done.

## The options, in plain words

A. Treat two hours after the park as the end of the wait on the page, the same span Omni uses to continue anyway.
B. Keep every parked job waiting until a continuation exists, and let a closed pull request stay waiting.

## What I had to decide

Show a parked job as Done once its two hours have passed with nothing continuing it (A), or keep it waiting until a continuation appears (B).
Decided by: Jev (hardToRevert 0.52) · agent said false

## What I did meanwhile

A parked job reads Waiting for CI until two hours after it parked, then Done unless a job continues it; a continuation that arrives late still names it.

## What it costs to change later

Option B means the page asks the server whether the pull request is still open for each parked job: about half a day, no stored data changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec says a closed or merged pull request leaves the job Done, but the page has no read of the pull request's state.

```

<!-- /omni-outbox-settled: s4-02-park-reads-done-after-two-hours -->

<!-- omni-outbox-settled: s3-03-the-continuation-acts-for-the-same-person -->

## s3-03-the-continuation-acts-for-the-same-person — agreed

- Verdict: agreed
- Approved by: rossitto23
- Approved at: 2026-12-02T19:46:17Z
- Channel: feature pull request #3483
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3483#issuecomment-7356695284
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: high
- Bears on: BR-PRODUCT-125
- Raised: 2026-12-02
- Slice: s3
- Wave: 2

### The answer, as it was given

```text
A. Keep whom the parked job acted for.
```

### The item, as it was raised

```text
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

```

- Became: BR-PRODUCT-183

<!-- /omni-outbox-settled: s3-03-the-continuation-acts-for-the-same-person -->

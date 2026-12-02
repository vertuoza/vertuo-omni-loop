# Settled outbox items — PRD 3475

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s1-01-render-test-fixture-outside-territory -->

## s1-01-render-test-fixture-outside-territory — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s1
- Wave: 1

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-01-render-test-fixture-outside-territory
prd: 3475
slice: s1
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
excuses: [apps/galaxy/src/product-knowledge/product-knowledge.render.test.ts]
---

## The question, in plain words

The page's main display test builds a law variants example by hand in the old shape, which the new shape would break. May this slice change how that test builds its example, keeping every check it makes?

## The decision, in plain words

The example in that test is now built through the new reader's converter from the very same old-shape file. Nothing the test checks was changed, and the page shows the same thing.

## The intro, for fun

One test still wrote its example the old way.

## The punchline, for fun

It now hands the same example through a translator, and says the same things.

## The options, in plain words

A. A. Change only how the test builds its example, through the converter, its expectations untouched (built).
B. B. Leave the test as it is and let it fail until a later slice that owns it fixes it.
C. C. Keep the old shape readable by every reader as well, so no test outside the territory changes.

## What I had to decide

Whether a slice may adjust how a test outside its declared ground builds its example, when the change of shape it makes would otherwise break that test and none of the test's expectations change.

## What I did meanwhile

The one example in the render test of the knowledge page is wrapped in lawVariantsOfVersion1(...); its import is added. Every expectation of the file is unchanged.

## What it costs to change later

Undoing it is reverting two lines of one test file; the later slices that own this test (s5, s6, s7) build on it as is.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The plan did not list the render test in s1's territory, though s1 changes the shape that test builds by hand (author).

```

<!-- /omni-outbox-settled: s1-01-render-test-fixture-outside-territory -->

<!-- omni-outbox-settled: s1-02-version-two-read-when-dimensions-declared -->

## s1-02-version-two-read-when-dimensions-declared — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s1
- Wave: 1

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-02-version-two-read-when-dimensions-declared
prd: 3475
slice: s1
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
---

## The question, in plain words

A law variants file is read as the new kind only when it lists its dimensions, so a new-kind file that forgets them is told its version must be 1. Is that the right message?

## The decision, in plain words

A file is read as the new kind when it lists dimensions, and as the old kind otherwise. Every old file reads, fails and explains itself exactly as before, and a file that says version 2 but lists no dimensions is told to be version 1.

## The intro, for fun

Two shapes of file, one door to check them both.

## The punchline, for fun

The door looks for dimensions first, then asks for the version.

## The options, in plain words

A. A. Read as version 2 a file that lists dimensions, as version 1 any other, so old files fail as they always did (built).
B. B. Read by the stated version: a file saying version 2 is checked as the new kind and told its dimensions are missing.
C. C. Read by the stated version, and say 'version — must be 1 or 2' for any other number.

## What I had to decide

How the check tells an old file from a new one: by whether it lists dimensions (built), or by the version number it states.

## What I did meanwhile

parseLawVariants reads a file with a dimensions key against version 2's schema and any other against version 1's. A file stating version 2 with no dimensions gets version 1's problems, first among them 'version — must be 1', as the PRD 3375 tests expect.

## What it costs to change later

Switching to the version number is one condition in parseLawVariants and the expectation of one test of PRD 3375 (business-laws-load.test.ts) and two of this slice.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec says both versions read, but not which schema judges a file that matches neither; the rule kept the PRD 3375 tests' expectations untouched, as the plan asks (author).

```

<!-- /omni-outbox-settled: s1-02-version-two-read-when-dimensions-declared -->

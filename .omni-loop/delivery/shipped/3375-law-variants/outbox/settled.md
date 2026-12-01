# Settled outbox items — PRD 3375

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s1-01-size-warning-in-notes -->

## s1-01-size-warning-in-notes — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-27
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-27
- Slice: s1
- Wave: 1
- Stays here: This is a local choice about which output stream carries a warning. It is cheap to move later and leaves no lasting product guarantee to record.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-01-size-warning-in-notes
prd: 3375
slice: s1
rank: medium
bears-on: none
raised: 2026-11-27
wave: 1
---

## The question, in plain words

Where should the knowledge check show its warning that a product's variants file is getting too big to reach the Omni page?

## The decision, in plain words

The warning is printed with the check's other notes, as one line starting with the word warning, and it never fails the check.

## The intro, for fun

A file can grow quietly until the page stops seeing it.

## The punchline, for fun

So the check clears its throat once it passes half the limit.

## The options, in plain words

A. Keep the warning among the check's notes, as built.
B. Print it on standard error with the check's other warnings, through a warnings list the grade returns.
C. Drop the warning and rely on the pack leaving the file out to be noticed on the page.

## What I had to decide

Whether the size warning of the law variants file stays among the check's notes on standard output, or moves to the warnings the check prints on standard error beside its wishes.

Decided by: Jev (hardToRevert 0.44) · agent said false

## What I did meanwhile

A file over 512 KiB prints `warning: <file>: <n> KiB — over 512 KiB: a pack leaves out a file over 1 MiB, and the Omni page would not see it.` among the notes of `omni check knowledge`, and the check still passes.

## What it costs to change later

Moving it is a few lines in `kit/bin/commands/check.ts` and `check-knowledge.ts` (a `warnings` list returned by `gradeKnowledge`), and one test expectation.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The command that prints the check's warnings on standard error, `kit/bin/commands/check.ts`, is outside this slice's territory, so the warning rides the online Legal read's notes, which it already prints.
- (author) The same file does not pass its clock to `gradeKnowledge`, so the refusal of a check dated after today reads the machine's clock there; the tests pass their own.

```

<!-- /omni-outbox-settled: s1-01-size-warning-in-notes -->

<!-- omni-outbox-settled: s1-02-check-fields-may-be-left-out -->

## s1-02-check-fields-may-be-left-out — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-27
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-27
- Slice: s1
- Wave: 1
- Became: BR-PRODUCT-179

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-02-check-fields-may-be-left-out
prd: 3375
slice: s1
rank: medium
bears-on: none
raised: 2026-11-27
wave: 1
---

## The question, in plain words

When a variant says how it was checked, may the person writing the file leave out the day, the release and the note instead of writing them as empty?

## The decision, in plain words

They may be left out: a missing day, release or note reads as empty, and a live or code check still needs its day.

## The intro, for fun

Writing the word nothing three times is a small tax on every variant.

## The punchline, for fun

So silence now counts as nothing, except where a day is owed.

## The options, in plain words

A. Let the day, the release and the note be left out, read as empty, as built.
B. Require all three to be written, as empty when there is nothing to say.
C. Require only the day, and let the release and the note be left out.

## What I had to decide

Whether `checked.on`, `checked.release` and `checked.note` may be left out of `law-variants.json` (read as `null`), or must always be written, as the spec's table reads them (`text or null`).

## What I did meanwhile

The schema defaults the three to `null` when absent; `live` or `code` with no day is still refused, by path. An audience's `note` is optional but must be text when written, never `null`.

## What it costs to change later

Requiring them is one change per field in the schema of `kit/lib/knowledge/law-variants.ts` and one test; a file written meanwhile without them would then be refused by path.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec says `text or null` and does not say whether the key may be absent; its example writes every one.
- (author) Two wordings the spec leaves open, chosen here: a variant that maps no audience `on` reads `Differs for: none — …`, and an unchecked variant's line drops its release (`· not checked` alone).
- (author) The `--base` diff names a change of release or note as its own field, `checked.release` and `checked.note`, beside `checked: live 2026-11-01 → live 2026-11-27`.

```

<!-- /omni-outbox-settled: s1-02-check-fields-may-be-left-out -->

<!-- omni-outbox-settled: s4-01-read-carries-its-own-clock -->

## s4-01-read-carries-its-own-clock — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-30
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-30
- Slice: s4
- Wave: 2
- Became: ADR-0174

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-01-read-carries-its-own-clock
prd: 3375
slice: s4
rank: medium
bears-on: none
raised: 2026-11-30
wave: 2
---

## The question, in plain words

The Business laws table says how old each variant's check is, in days. Should the age be counted from the moment the page read the laws, or from the moment each part of the page is drawn?

## The decision, in plain words

The read of the laws notes the day it was made, and every part of the page counts a check's age from that one day, so the section and a domain's page always agree.

## The intro, for fun

Every check on the page now agrees on what day it is.

## The punchline, for fun

Nobody has to ask the clock twice.

## The options, in plain words

A. A. The read carries the day it was made, and the badges count from it, as built.
B. B. Each component asks for the current day when it draws.

## What I had to decide

Whether the age of a variant's check, shown as `live · 12d`, comes from a day carried by the read of the pack (`today` in the read, set once per request, fixed in the demo), or from each component asking for the current day when it draws. Built as the first.

## What I did meanwhile

`business-laws-load.ts` sets `today` on the read; `business-laws-section.ts` computes every check badge from it, so the badges are pure and the tests fix the day. The Business laws section and a domain's page need no clock of their own.

## What it costs to change later

Changing it is one field removed from the read and one argument given by each caller; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec says the clock is always passed in, but not where it comes from on the page.

```

<!-- /omni-outbox-settled: s4-01-read-carries-its-own-clock -->

<!-- omni-outbox-settled: s4-02-differs-column-without-a-file -->

## s4-02-differs-column-without-a-file — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-30
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-30
- Slice: s4
- Wave: 2
- Stays here: Whether a column and dashes are drawn is a choice about the table's look, cheap to change in one condition, with no lasting product guarantee to record.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-02-differs-column-without-a-file
prd: 3375
slice: s4
rank: medium
bears-on: none
raised: 2026-11-30
wave: 2
---

## The question, in plain words

A product with no law variants file has nothing to show in the Differs for column. Should the Business laws table still show the column, with a dash on every law, or leave it out until a product adds a file?

## The decision, in plain words

The column shows for every product, with a dash on each law, and only a variants file that cannot be read takes it away.

## The intro, for fun

An empty column is still a column, until the file turns up.

## The punchline, for fun

A row of dashes tells people where the answer will go.

## The options, in plain words

A. A. Show the column with a dash on every law when there is no file, as built.
B. B. Leave the column out until the product adds a file.

## What I had to decide

Whether the Differs for column is drawn when the product has no `law-variants.json`. The spec names the unreadable file as the one state that draws the table without its column, and says a law no variant names shows a dash, so it was built to draw the column in every state but the unreadable file.

## What I did meanwhile

`hasDiffersColumn` is false only when the file did not read; with no file every law shows a dash. The tests pin both states.

## What it costs to change later

Hiding the column with no file is one condition in `business-laws-section.ts` and the test that pins it; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec does not say what a product with no file sees in the table.

```

<!-- /omni-outbox-settled: s4-02-differs-column-without-a-file -->

<!-- omni-outbox-settled: s5-01-territory-count-and-legal-block -->

## s5-01-territory-count-and-legal-block — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-30
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-30
- Slice: s5
- Wave: 3
- Stays here: A one-off territory exception for this slice; it records no lasting product behaviour or build convention worth keeping beyond the ledger.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s5-01-territory-count-and-legal-block
prd: 3375
slice: s5
rank: medium
bears-on: none
raised: 2026-11-30
wave: 3
---

## The question, in plain words

The Law variants count in the sub-menu and the block on a Legal entry's page need small changes in files this slice was not given. Do you agree they are made here?

## The decision, in plain words

Six files outside the slice's list were touched by a few lines each: the shape of the Knowledge tab gains a variants count, the loader that already counts the laws counts the variants too, the table's variant reader also matches Legal entries, one line of the table is shared with the Legal page, and the Legal page's region reads the laws as the domain page does.

## The intro, for fun

The menu wanted a number and the number lived next door.

## The punchline, for fun

Six small knocks on the neighbours' doors, and nobody was out.

## The options, in plain words

A. A. Make the small changes in those files, as built.
B. B. Keep to the slice's list: no count on the sub-menu entry and no Differs for block on a Legal entry's page.

## What I had to decide

Touched outside the territory: product-knowledge.contract.ts (an optional lawVariants count on the tab), business-laws-load.ts (loadLawCount also puts the variants count), business-laws-section.ts (variantsOfLaw also matches a variant's legal ids, as the kit's variantLines does), BusinessLawsSection.tsx (VariantLine exported), BusinessLawsRegion.tsx (EntryRegion also reads the laws for a Legal entry). The sub-menu count and the Legal block cannot be built without them.

## What I did meanwhile

Each change is a few lines, optional and backwards compatible: a tab with no lawVariants draws no count, and a Legal page given no laws draws no block.

## What it costs to change later

Undoing it is reverting those few lines and dropping the count and the block; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec and the plan name no file for the sub-menu count or the Legal page region, and the plan row lists none of them.

```

<!-- /omni-outbox-settled: s5-01-territory-count-and-legal-block -->

<!-- omni-outbox-settled: s5-02-law-variants-page-wording -->

## s5-02-law-variants-page-wording — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-11-30
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-11-30
- Slice: s5
- Wave: 3
- Stays here: Local wording and presentation choices, one line each in law-variants-section.ts. The no-dead-link behaviour is already guarded by P-PRODUCT-48, so nothing new needs keeping.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s5-02-law-variants-page-wording
prd: 3375
slice: s5
rank: medium
bears-on: none
raised: 2026-11-30
wave: 3
---

## The question, in plain words

The spec leaves a few small things on the Law variants page open. Do you agree with how they were settled?

## The decision, in plain words

A file with no variant reads like no file and names where to add one, the notice shortens the commit, and an id the pack or the product does not hold shows as plain text, not a link.

## The intro, for fun

A page with nothing on it still has to say something.

## The punchline, for fun

It says it in seven words or fewer.

## The options, in plain words

A. A. These settings, as built.
B. B. The full commit id in the notice, and every id a plain link to the Business laws or Legal section.

## What I had to decide

Choices the spec does not settle: an empty variants file reads as 'No law variant yet.' with 'Add one to <file>.'; the unreadable notice shortens the commit to 7 characters; a Laws id links to the law's file at the pack's commit (the Business laws table has no per-law anchor), a Legal id links to its page only when the product holds it active; the sub-menu count is 0 with no file and hidden when the file does not read; the matrix is drawn with the design system's Table (the page's own raw table is refused by the design ratchet), which has no row under a row, so each variant's On and off disclosure sits under its feature in the first cell, not on a row of its own as the mockup draws it; the demo's fictional variant text was shortened (in the loader, outside the territory) so the word pass finds nothing on the demo's Law variants page.

## What I did meanwhile

All of it is in law-variants-section.ts, one constant or one line each.

## What it costs to change later

Changing any of them is one line in that file and its test; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec gives the empty and unreadable texts and the matrix columns, not these small points; the design screen file does not either.

```

<!-- /omni-outbox-settled: s5-02-law-variants-page-wording -->

<!-- omni-outbox-settled: s1-03-legal-proof-reads-variants -->

## s1-03-legal-proof-reads-variants — agreed

- Verdict: agreed
- Approved by: BounoiderThomas
- Approved at: 2026-11-30T12:51:09Z
- Channel: feature pull request #3376
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3376#issuecomment-7279011103
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: high
- Bears on: BR-PRODUCT-113
- Raised: 2026-11-27
- Slice: s1
- Wave: 1
- Stays here: the answer agrees with what was built and changes no rule; BR-PRODUCT-113's text and its proof's behaviour are unchanged.

### The answer, as it was given

```text
A. Keep the variants' Legal check in the same read as the rules', as built and as the spec asks.
```

### The item, as it was raised

```text
---
id: s1-03-legal-proof-reads-variants
prd: 3375
slice: s1
rank: high
bears-on: BR-PRODUCT-113
raised: 2026-11-27
wave: 1
---

## The question, in plain words

The check that proves a rule about Legal entries now also checks the Legal entries a product's law variants name. Does the rule's owner agree its proof still holds?

## The decision, in plain words

The check reads the Legal entries the variants name together with those the rules serve, in one read of the product, and treats both the same way; what it did for the rules is unchanged.

## The intro, for fun

One read of the product page now answers two questions instead of one.

## The punchline, for fun

The first question still gets the very same answer.

## The options, in plain words

A. Keep the variants' Legal check in the same read as the rules', as built and as the spec asks.
B. Move it to a file of its own, leaving the rule's proof file exactly as it was.

## What I had to decide

Whether the online Legal read of `omni check knowledge`, the file named in BR-PRODUCT-113's `Enforced by:` line, may also verify the `legal` ids of `product/law-variants.json`, as the spec asks, or whether that check moves to a file of its own and leaves the proof file as it was.

Decided by: Jev (hardToRevert 0.48) · agent said false

## What I did meanwhile

`kit/lib/knowledge/check-knowledge-legal.ts` verifies a variant's Legal id as it verifies a served one (`<file>: variants[i].legal[j] — names L-…, which product … does not hold.`), notes it with the served ones when the page cannot answer, and adds the 512 KiB warning to its notes. A served id's messages and notes are unchanged: `kit/bin/knowledge.test.ts` and `kit/bin/kb-business-laws.test.ts` pass untouched.

## What it costs to change later

Moving the variants' read out is one new file beside the check and a few lines in `kit/bin/commands/check.ts` to call it; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) BR-PRODUCT-113 is about the source line of a Legal entry; the file its Enforced by line names only reads the product's active Legal entries, so the coverage guard flags this change by file, not because the rule's behaviour moved.

```

<!-- /omni-outbox-settled: s1-03-legal-proof-reads-variants -->

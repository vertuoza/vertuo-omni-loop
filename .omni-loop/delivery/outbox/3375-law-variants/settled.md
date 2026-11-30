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

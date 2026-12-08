# Settled outbox items — PRD 3594

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s3-01-import-sends-description -->

## s3-01-import-sends-description — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-08
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-08
- Slice: s3
- Wave: 3

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s3-01-import-sends-description
prd: 3594
slice: s3
rank: medium
bears-on: none
raised: 2026-12-08
wave: 3
---

## The question, in plain words

When a plan repository copies its list of repositories into a product, should it carry each repository's one-line description, even though the plan gave that piece of the kit to no slice?

## The decision, in plain words

Yes: the copy now carries each description. Without it, a tool repository could not be copied at all, since the product refuses a tool with no description, and a description written on the product page would be wiped by the next copy.

## The intro, for fun

The plan had a gap the size of one line, right where the descriptions were supposed to cross over.

## The punchline, for fun

One line later, the review bot makes it across with its description in hand.

## The options, in plain words

A. A. Keep it: the import sends each target's description, null when it has none (built).
B. B. Take it out, and plan the import's description as a slice of its own.

## What I had to decide

Keep the change, or take it out and plan the import as its own slice.

## What I did meanwhile

The feature branch sends each target's description when a plan repository's targets are imported into a product.

## What it costs to change later

Taking it out is one revert of one small commit; the import then refuses a tool target until it is redone.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- No knowledge entry settles which slice owns kit/lib/product/import.ts; the spec's Solution says the import carries description, the plan's territories left the kit side out (author).

```

<!-- /omni-outbox-settled: s3-01-import-sends-description -->

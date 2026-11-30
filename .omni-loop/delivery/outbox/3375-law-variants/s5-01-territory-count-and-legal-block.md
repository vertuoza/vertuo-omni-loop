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

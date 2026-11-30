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

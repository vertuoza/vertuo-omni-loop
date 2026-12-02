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

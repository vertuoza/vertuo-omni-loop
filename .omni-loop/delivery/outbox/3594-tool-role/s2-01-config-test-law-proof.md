---
id: s2-01-config-test-law-proof
prd: 3594
slice: s2
rank: high
bears-on: BR-PRODUCT-23
raised: 2026-12-08
wave: 2
---

## The question, in plain words

The tests for a repository's new one-line description were added to the same test file that proves the rule on the signature's name and email. Is it fine that they live there?

## The decision, in plain words

They were added there as a separate group of tests, beside the config's other groups. Nothing that proves the signature rule was changed, and every test in the file passes.

## The intro, for fun

A new tenant moved into the building where the signature rule lives, and the doorman wants a signature.

## The punchline, for fun

The tenant never touched the signature rule's door: it only needs your nod.

## The options, in plain words

A. A. Keep them in the config's test file, as their own group beside the others (built)
B. B. Move them to a test file of their own, so the signature rule's proof file stays untouched

## What I had to decide

Keep the tests where they are, or move them to a file of their own.

## What I did meanwhile

The description tests sit in the config's test file as their own group; the signature tests are as they were.

## What it costs to change later

Moving them later is one small commit that changes no behaviour.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The guard cannot tell an added test group from a change to a law's proof, so it asks a person for any change to the file (author).

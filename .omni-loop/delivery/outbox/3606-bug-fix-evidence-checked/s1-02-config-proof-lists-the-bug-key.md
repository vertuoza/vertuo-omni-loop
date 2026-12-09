---
id: s1-02-config-proof-lists-the-bug-key
prd: 3606
slice: s1
rank: high
bears-on: BR-PRODUCT-23
raised: 2026-12-09
wave: 1
---

## The question, in plain words

The test that proves the rules on the signature and on the laws' owner settings also lists every part of the setup file, and the new bug part was added to that list: is that edit fine as it is?

## The decision, in plain words

One word, bug, joins the test's list of the setup file's parts, while what the test checks about the signature and the owner settings stays exactly as it was.

## The intro, for fun

A rule's guard dog got one new name on its list of who lives in the house.

## The punchline, for fun

Same dog, same bark, one more name.

## The options, in plain words

A. A. Keep the one-word edit as built.
B. B. Check the new part in a test of its own and put the rules' test back as it was.

## What I had to decide

A keeps the edit as built. B moves the new key's check out of the rules' proof into a test of its own, leaving config.test.ts as it was on main.
Decided by: rule (a change to a law's proof is ranked high)

## What I did meanwhile

The edit is merged into the feature branch; the feature PR stays a draft until this is answered.

## What it costs to change later

B is one small test file and a revert of the one-word edit; nothing else changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether BR-PRODUCT-117 also wants its proof kept free of unrelated keys was not asked of its owner.

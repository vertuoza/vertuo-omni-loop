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

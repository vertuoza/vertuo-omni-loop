---
id: s1-01-bug-fix-reaches-tools
prd: 3655
slice: s1
rank: high
bears-on: BR-ACCESS-1, BR-ACCESS-8
raised: 2026-12-22
wave: 1
---

## The question, in plain words

A bug fix may write only in the repository it fixes, so it cannot save its proof in the team's separate
evidence repository. May it also write in the repositories the product marks as tools?

## The decision, in plain words

Yes, for bug fixes only. An owner chooses which repositories are tools, and a key limited to some
repositories stays limited to them. The product's other code stays out of reach.

## The intro, for fun

The detective solved the case, then found the evidence room locked.

## The punchline, for fun

It now has a key to the evidence room, and still none to the neighbours' houses.

## The options, in plain words

A. A bug fix also reaches the repositories marked as tools (built).
B. A bug fix reaches every repository of its product, as a mega bug fix does.
C. A new role for evidence only, so a bug fix never reaches the other tools.

## What I had to decide

BR-ACCESS-1 gives a bug fix its own repository alone. The branch widens it to the links with the role
`tool`, and rewrites the rule's sentence to say so.

BR-ACCESS-8 is unchanged: the new cases only sit in the test file that also proves it, beside its own.

## What I did meanwhile

The branch holds option A, its tests, the rule's new sentence and the guide.

## What it costs to change later

B is one line. C needs a migration for the new role and a change on the product's page.

## What I could not know

- Which repositories are linked as tools today: each one becomes writable by its product's bug fixes. (author)

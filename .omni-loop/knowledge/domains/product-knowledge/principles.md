# Product knowledge principles

## P-PRODUCTKNOWLEDGE-1

A knowledge page always names who answers for it: the people who can actually change it where it is read from.

Why: Readers need to know who to ask about a page, and naming someone who cannot change it would send them to the wrong person.
Source: .omni-loop/delivery/shipped/2419-knowledge-tree-page/outbox/settled.md, entry s1-01-owners-of-records-and-defaults, PRD #2419
Merged: @pierrederval, 2026-10-27, PR #2510
Proposed: harvest 2026-10-27

## P-PRODUCTKNOWLEDGE-2

A product's knowledge shows as its repositories only those the product actually links, never one it merely draws pages from.

Why: Listing an unlinked repository as the product's own would mislead people about what the product is made of.
Source: .omni-loop/delivery/shipped/2419-knowledge-tree-page/outbox/settled.md, entry s1-02-which-repositories-get-a-card, PRD #2419
Merged: @pierrederval, 2026-10-27, PR #2510
Proposed: harvest 2026-10-27

## P-PRODUCTKNOWLEDGE-3

The knowledge history records every real change to product knowledge, and only real changes.

Why: A history padded with saves that changed nothing hides the edits people actually need to trace.
Source: .omni-loop/delivery/shipped/2779-open-personas/outbox/settled.md, entry s1-02-unchanged-edit-not-recorded, PRD #2779
Merged: @pierrederval, 2026-11-13, PR #2781
Proposed: harvest 2026-11-13

## P-PRODUCTKNOWLEDGE-4

An edit made by naming a piece of product knowledge never lands on an entry it was not meant for; when the name is not certain, nothing is changed.

Why: Names are not unique, so a loose match could silently change the wrong persona and mislead every agent that reads it.
Source: .omni-loop/delivery/shipped/2779-open-personas/outbox/settled.md, entry s1-03-find-by-exact-name, PRD #2779
Merged: @pierrederval, 2026-11-13, PR #2781
Proposed: harvest 2026-11-13

## P-PRODUCTKNOWLEDGE-5

A knowledge entry's last-changed date means a person changed it; a change the system makes is still written in the knowledge history, attributed to no person.

Why: Readers trust the changed date to show human edits, while the history must still account for every change.
Source: .omni-loop/delivery/shipped/2779-open-personas/outbox/settled.md, entry s1-04-rename-keeps-changed-date, PRD #2779
Merged: @pierrederval, 2026-11-13, PR #2781
Proposed: harvest 2026-11-13

## P-PRODUCTKNOWLEDGE-7

Copying a plan repository's repositories into a product carries everything the product needs to accept them, so a valid repository is never refused for something the copy left out.

Why: The product refuses a tool with no description, so an import that dropped descriptions could not copy tool repositories at all.
Source: .omni-loop/delivery/shipped/3594-tool-role/outbox/settled.md, entry s3-01-import-sends-description, PRD #3594
Merged: @Serghok, 2026-12-09, PR #3595
Proposed: harvest 2026-12-09

---
id: s1-03-holds-legal-ids-in-the-legal-check
prd: 3475
slice: s1
rank: high
bears-on: BR-PRODUCT-113
raised: 2026-12-02
wave: 1
---

## The question, in plain words

The knowledge check now also asks the Omni page about each Legal entry a law variants file says holds only in some setups, in the same file that proves how a Legal entry's source is accepted. Do you agree this leaves that rule as it was?

## The decision, in plain words

Legal entries named under where a law holds are now checked against the product, exactly as Legal entries a variant names already were. How a Legal entry's source line is accepted is not touched.

## The intro, for fun

A new list of Legal entries joins the queue at the same desk.

## The punchline, for fun

The desk checks them the same way, and its old rule stays on the wall.

## The options, in plain words

A. A. Keep the new check of the Legal ids holds names in the same online read, the source-line rule untouched (built).
B. B. Move the new check out of the file that proves how a Legal entry's source is accepted, into a file of its own.
C. C. Leave the Legal ids holds names unchecked online until a later slice.

## What I had to decide

Whether a change to the file that also enforces BR-PRODUCT-113 is acceptable when it adds a new reader of Legal ids (the ids holds restricts) and leaves the source-line rule untouched.

## What I did meanwhile

verifyServedLegal in check-knowledge-legal.ts adds each L-<CODE>-<n> key of holds (version 2) to the Legal ids it asks the product about, named `<file>: holds.<id>`; a missing sign-in or an unreachable page stays a note. Nothing about a Legal entry's source line changed; BR-PRODUCT-113's checks (supabase/checks/product_knowledge.sql) are untouched.

## What it costs to change later

Undoing it is removing one list from verifyServedLegal; the spec (section 4, Online) asks for this check, so dropping it leaves a wrong Legal id in holds unrefused.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The coverage guard reads any edit to a file an Enforced by line names as a change to that law's proof, so this edit needs a person's look though it adds a check beside the rule rather than changing it (author).

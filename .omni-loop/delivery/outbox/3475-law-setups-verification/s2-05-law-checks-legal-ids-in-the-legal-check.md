---
id: s2-05-law-checks-legal-ids-in-the-legal-check
prd: 3475
slice: s2
rank: high
bears-on: BR-PRODUCT-113
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The knowledge check now also asks the Omni page about each Legal entry the verification file names, in the same file that proves how a Legal entry's source is accepted. Do you agree this leaves that rule as it was?

## The decision, in plain words

Legal entries named in the verification file are now checked against the product, exactly as Legal entries the variants file names already were. How a Legal entry's source line is accepted is not touched.

## The intro, for fun

One more list of Legal entries joins the queue at the same desk.

## The punchline, for fun

The desk checks them as it checks the others, and its old rule stays on the wall.

## The options, in plain words

A. Keep the check of the Legal ids the verification file names in the same online read, the source-line rule untouched (built).
B. Move the verification file's online read out of the file that proves how a Legal entry's source is accepted, into a file of its own.
C. Leave the Legal ids the verification file names unchecked online until a later slice.

## What I had to decide

Whether a change to the file that also enforces BR-PRODUCT-113 is acceptable when it adds a new reader of Legal ids (those law-checks.json names) and two notes, and leaves the source-line rule untouched.

## What I did meanwhile

verifyServedLegal in check-knowledge-legal.ts adds each L-<CODE>-<n> id of law-checks.json to the Legal ids it asks the product about, named `<file>: checks[<n>].id`; it also warns past 512 KiB and notes once when law-variants.json does not read, so the setups are not graded. A missing sign-in or an unreachable page stays a note. Nothing about a Legal entry's source line changed; BR-PRODUCT-113's checks (supabase/checks/product_knowledge.sql) are untouched.

## What it costs to change later

Undoing it is removing one list and two notes from verifyServedLegal; the spec (section 4, Online) asks for this check, so dropping it leaves a wrong Legal id in law-checks.json unrefused.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The coverage guard reads any edit to a file an Enforced by line names as a change to that law's proof, so this edit needs a person's look though it adds a check beside the rule rather than changing it.
- (author) Slice s1 raised the same kind of question for the ids holds names (s1-03); this one is for the ids law-checks.json names.

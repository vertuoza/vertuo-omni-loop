---
id: s2-02-product-wide-laws-count-in-every-domain
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

Should a law of the whole product count in every domain's verification summary, so a domain is complete only when the product's own laws are verified too?

## The decision, in plain words

A law of the whole product counts in every domain's summary, as the business laws table already lists it under every domain. A product with only such laws gets one summary row of its own, named product.

## The intro, for fun

One law of the whole product shows up at every domain's roll call.

## The punchline, for fun

It answers present each time, and each domain counts it.

## The options, in plain words

A. A product-wide law counts in every domain's summary (built).
B. Product-wide laws count in a product row of their own and in no domain.
C. Product-wide laws count in no domain summary.

## What I had to decide

Which domains a product-wide business law counts in. The spec says a law counts in its domain and each Also: domain, as the Business laws table already lists it; a product law has no domain, and the table lists it under every domain.

## What I did meanwhile

domainSummary in kit/lib/knowledge/law-checks.ts counts a law listed in the domain as the page's filterLaws does: its folder, an Also: key, or the whole product's. domainSummaries lists every domain a law's folder or Also: names, in first-seen order, and the product alone when it has only product laws.

## What it costs to change later

A constant: one predicate in domainSummary. Counting product laws in no domain, or in a product row of their own, is a one-line change, no stored data.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec names only a law's domain and its Also: domains; product-wide laws are counted by following the table it points to.

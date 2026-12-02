---
screen: product-law-verification
status: draft
kind: page
mock: product-law-verification.html
implements: [apps/galaxy/src/product-knowledge/VerificationSection.tsx, apps/galaxy/src/product-knowledge/verification-section.ts, apps/galaxy/src/product-knowledge/knowledge-sections.ts]
reads: [apps/galaxy/src/product-knowledge/business-laws-load.ts, kit/lib/knowledge/law-checks.ts, kit/lib/knowledge/law-variants.ts]
routes: [/app/products/<id>/knowledge/verification]
supersedes: null
---

## Purpose

Whether each business law was verified against the running product, read from the law home's
`product/law-checks.json`, summed up per domain so a person can sign off a domain as complete. Nothing is
edited or stored here.

## Regions

- **The sub-menu:** Verification, right after Law variants.
- **Where they live:** "Read from `<home>` · newest merge".
- **The domains:** a row per domain: Domain (linked to its laws), Laws, Verified, Stale, Not testable,
  Never checked, and Status: **Complete** when no law is stale or never checked, else what blocks it.
- **To verify:** a row per law that is not verified: its id, its status, and the setup to check (the
  values that are stale or never checked, and the record that decided each).
- **The action:** a link to the file on GitHub.

## States

- **No file:** "No check yet." then "Add `product/law-checks.json` in `<home>`."
- **Does not read:** a notice, "`law-checks.json` does not read at `<sha>`.", the first problem under it.
- **No law home, no pack, unreadable:** the texts Business laws says.
- **Every domain complete:** To verify is absent.

## Words

Verification · Verified · Stale · Not testable · Never checked · Complete · To verify · Setup to check.

## Refusals

- No sign-off button and no stored sign-off: the summary is what a person signs off from.
- No edit of a check: a check changes in its file, through a pull request.

## Open questions

- Does a product with many domains need the domains table sortable by what blocks them?

## Source

- /omni:brainstorm, PRD 3475: .omni-loop/delivery/shipped/3475-law-setups-verification/before-after.html

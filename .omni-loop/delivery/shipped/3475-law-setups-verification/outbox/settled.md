# Settled outbox items — PRD 3475

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s1-01-render-test-fixture-outside-territory -->

## s1-01-render-test-fixture-outside-territory — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s1
- Wave: 1
- Stays here: A one-off adjustment to how one test builds its fixture; it states no product behaviour or lasting build choice worth keeping beyond the ledger.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s1-01-render-test-fixture-outside-territory -->

<!-- omni-outbox-settled: s1-02-version-two-read-when-dimensions-declared -->

## s1-02-version-two-read-when-dimensions-declared — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s1
- Wave: 1
- Became: ADR-0175

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-02-version-two-read-when-dimensions-declared
prd: 3475
slice: s1
rank: medium
bears-on: none
raised: 2026-12-02
wave: 1
---

## The question, in plain words

A law variants file is read as the new kind only when it lists its dimensions, so a new-kind file that forgets them is told its version must be 1. Is that the right message?

## The decision, in plain words

A file is read as the new kind when it lists dimensions, and as the old kind otherwise. Every old file reads, fails and explains itself exactly as before, and a file that says version 2 but lists no dimensions is told to be version 1.

## The intro, for fun

Two shapes of file, one door to check them both.

## The punchline, for fun

The door looks for dimensions first, then asks for the version.

## The options, in plain words

A. A. Read as version 2 a file that lists dimensions, as version 1 any other, so old files fail as they always did (built).
B. B. Read by the stated version: a file saying version 2 is checked as the new kind and told its dimensions are missing.
C. C. Read by the stated version, and say 'version — must be 1 or 2' for any other number.

## What I had to decide

How the check tells an old file from a new one: by whether it lists dimensions (built), or by the version number it states.

## What I did meanwhile

parseLawVariants reads a file with a dimensions key against version 2's schema and any other against version 1's. A file stating version 2 with no dimensions gets version 1's problems, first among them 'version — must be 1', as the PRD 3375 tests expect.

## What it costs to change later

Switching to the version number is one condition in parseLawVariants and the expectation of one test of PRD 3375 (business-laws-load.test.ts) and two of this slice.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec says both versions read, but not which schema judges a file that matches neither; the rule kept the PRD 3375 tests' expectations untouched, as the plan asks (author).

```

<!-- /omni-outbox-settled: s1-02-version-two-read-when-dimensions-declared -->

<!-- omni-outbox-settled: s2-01-a-check-covers-only-the-value-its-setup-names -->

## s2-01-a-check-covers-only-the-value-its-setup-names — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 2
- Became: BR-PRODUCT-180, P-PRODUCT-135

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s2-01-a-check-covers-only-the-value-its-setup-names
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

When a country must be covered, should a check that names no country count for every country, at least when it says the law cannot be tested?

## The decision, in plain words

A check counts for a country only when its setup names that country, even a check that says the law cannot be tested. A law covered by country with only a check naming no country reads never checked for each country.

## The intro, for fun

A note pinned to no country at all walks into a room that asks for one per country.

## The punchline, for fun

It is told politely that it has to pick one.

## The options, in plain words

A. A check counts only for the covered values its setup names, untestable included (built).
B. An untestable check that leaves a covered dimension out counts for every value of it; a live or code check still needs the value.
C. Any check that leaves a covered dimension out counts for every value of it.

## What I had to decide

Whether a law check whose setup leaves out a covered dimension counts for each value of that dimension. The spec says the freshest record whose setup has that value decides, yet its own example records an untestable Legal entry with an empty setup.

## What I did meanwhile

lawStatus in kit/lib/knowledge/law-checks.ts matches a covered value only against records whose setup names it (setup[dimension] === value), untestable records included. With no covered dimension, any record of the id counts for the single slot.

## What it costs to change later

A constant: one filter in valueStatus. Letting an untestable record with no value cover every value is a two-line change, no file changes and no migration.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec's own example, an untestable L-PRIVACY-2 with an empty setup, reads never checked under this rule once a dimension is covered; the spec does not say whether that is intended.
- (author) Whether a live or code check naming no covered value should ever cover them all was not asked; it does not, here.

```

<!-- /omni-outbox-settled: s2-01-a-check-covers-only-the-value-its-setup-names -->

<!-- omni-outbox-settled: s2-02-product-wide-laws-count-in-every-domain -->

## s2-02-product-wide-laws-count-in-every-domain — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 2
- Became: BR-PRODUCTKNOWLEDGE-6, P-PRODUCTKNOWLEDGE-6

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s2-02-product-wide-laws-count-in-every-domain -->

<!-- omni-outbox-settled: s2-03-a-verified-law-shows-its-oldest-check -->

## s2-03-a-verified-law-shows-its-oldest-check — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 2
- Became: BR-PRODUCT-181, P-PRODUCT-136

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s2-03-a-verified-law-shows-its-oldest-check
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

When a law is verified on several countries, which check should its Verified line show, and which of two checks of the same day decides?

## The decision, in plain words

A verified law shows the oldest of the checks that keep it verified, the one that will go stale first. Of two checks of the same day on the same country, the one written later in the file decides.

## The intro, for fun

Two checks of the same day both raise their hand to speak for the law.

## The punchline, for fun

The one written last gets the microphone, and the oldest one sets the clock.

## The options, in plain words

A. Show the oldest check that keeps the law verified; the later of two same-day checks decides (built).
B. Show the newest check; the later of two same-day checks decides.
C. Show the oldest check; of two same-day checks, a live or code one decides over an untestable one.

## What I had to decide

Which record a verified law's status text names (the spec's example shows one record, `live 2026-11-30 · v3.16.0`, for a law covered on several values), and how a tie on the day between two records of one value is broken (the spec says only the freshest decides).

## What I did meanwhile

lawStatusText in kit/lib/knowledge/law-checks.ts names, for a verified law, the record of its verified values with the most days; freshest takes the later record in the file on the same day.

## What it costs to change later

A constant each: a reduce in lawStatusText and a comparison in freshest. No file format changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec shows a verified line with one record only and does not say which, nor how a same-day tie is broken.

```

<!-- /omni-outbox-settled: s2-03-a-verified-law-shows-its-oldest-check -->

<!-- omni-outbox-settled: s2-04-a-check-always-writes-its-setup -->

## s2-04-a-check-always-writes-its-setup — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s2
- Wave: 2
- Became: BR-PRODUCT-182

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s2-04-a-check-always-writes-its-setup
prd: 3475
slice: s2
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

Should every check in the verification file have to write its setup, even an empty one, or may it leave the setup out?

## The decision, in plain words

Every check must write its setup, an empty one when nothing is to be named, and one that leaves it out is refused, naming where. Its release, reason and note may still be left out.

## The intro, for fun

A check arrives without saying where it looked.

## The punchline, for fun

The door asks it to write at least an empty address.

## The options, in plain words

A. A check must write its setup, empty when there is nothing to name (built).
B. A check that leaves out its setup reads as an empty setup.

## What I had to decide

Whether checks[].setup is required or defaults to an empty setup. The spec's field table lists setup as an object, with defaults for release and note only, and does not say.

## What I did meanwhile

The schema in kit/lib/knowledge/law-checks.ts requires setup; a check without it is refused as `checks[<n>].setup — is missing`. release, reason and note default to null.

## What it costs to change later

A constant: adding a default to one schema field. Accepting a missing setup later breaks no file; refusing it later would.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec's field table gives setup no default; BR-PRODUCT-179 lets a variant's check leave fields out, but it is about law-variants.json, not this file.

```

<!-- /omni-outbox-settled: s2-04-a-check-always-writes-its-setup -->

<!-- omni-outbox-settled: s6-01-matrix-group-header-in-one-row -->

## s6-01-matrix-group-header-in-one-row — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s6
- Wave: 2
- Stays here: A purely visual, local layout choice worked around a component limit; it changes no behaviour and is cheap to redo in its own slice.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s6-01-matrix-group-header-in-one-row
prd: 3475
slice: s6
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The Law variants table can only have one header row today, but the spec asks for a two-row header with one group per dimension. How should the groups be drawn?

## The decision, in plain words

Each value column names its dimension on a first line of its header, with the value under it, so the groups read as a two-row header without changing the shared table component.

## The intro, for fun

A table with one row of headings was asked to wear two.

## The punchline, for fun

It stacked the words instead of growing a second row.

## The options, in plain words

A. Name the dimension on a first line of each column's header, built in the page (built).
B. Add a header-groups option to the shared table component, and draw a true two-row header with spanning cells.

## What I had to decide

The shared table component lives outside this slice's territory and the design check refuses a raw table in a page, so a true spanning header was not possible here. A one-dimension file is unchanged.

## What I did meanwhile

The page shows the dimension name above the first column of each group, and blank above the rest.

## What it costs to change later

Adding a header-groups option to the shared table component is a small change in its own slice.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether a spanning header, which needs a change to the shared table component, was wanted over a stacked label.

```

<!-- /omni-outbox-settled: s6-01-matrix-group-header-in-one-row -->

<!-- omni-outbox-settled: s3-01-help-law-checks-in-kb-entry -->

## s3-01-help-law-checks-in-kb-entry — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s3
- Wave: 3
- Stays here: A local documentation placement choice forced by the help table's one-entry-per-command guard; nothing lasting about product behaviour to keep.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s3-01-help-law-checks-in-kb-entry
prd: 3475
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 3
---

## The question, in plain words

The plan asks that the help screen for the new law-checks command exists, but the help table only allows one entry per top-level command and law-checks is part of the kb command. Is it enough that the kb help entry describes it?

## The decision, in plain words

The new law-checks command is described in the kb help entry (its usage line and its text), so the help for kb shows it; there is no separate help entry named law-checks.

## The intro, for fun

A new command moved in, and the building has no spare doorbell.

## The punchline, for fun

It shares the kb doorbell, and the sign above it now names it.

## The options, in plain words

A. A. Describe the command in the kb help entry only (built).
B. B. Add a top-level law-checks command that forwards to kb law-checks, with its own help entry, in a later slice.
C. C. Teach the help command to resolve a kb sub-command name to the kb entry, in a later slice.

## What I had to decide

Describe omni kb law-checks in the kb help entry, since the help table's guard allows one entry per top-level command and the plan's territory does not hold the command table.

## What I did meanwhile

The kb help entry's usage lists omni kb law-checks [--domain <key>] [--base <ref>] and its text says what it prints; the guide's knowledge page names omni help kb for it.

## What it costs to change later

A separate help law-checks entry would need a top-level law-checks command in the command table, a change to the table's guard counts and a file outside this slice's territory.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The plan says omni help law-checks describes the command; omni help kb does, and omni help law-checks answers that no command has that name.

```

<!-- /omni-outbox-settled: s3-01-help-law-checks-in-kb-entry -->

<!-- omni-outbox-settled: s7-01-demo-legal-entry-has-no-check -->

## s7-01-demo-legal-entry-has-no-check — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-02
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-02
- Slice: s7
- Wave: 4
- Stays here: A local choice about demo data, outside this slice's territory, with nothing lasting the product guarantees; it stays in the ledger.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s7-01-demo-legal-entry-has-no-check
prd: 3475
slice: s7
rank: medium
bears-on: none
raised: 2026-12-02
wave: 4
---

## The question, in plain words

In the demo with no database, the Legal entry on show has no verification record, so its Verified block does not appear there. Should the demo's fictional checks gain a record for it?

## The decision, in plain words

The Verification section, the Verified column and the Holds in chip show in the demo. A Legal entry's page shows its Verified block only when a check names it, and the demo's checks name none, so that one block is never seen without a database.

## The intro, for fun

A block that only shows when someone checked, in a demo where nobody did.

## The punchline, for fun

The demo is now honest about what it has not verified.

## The options, in plain words

A. A. Leave the demo as it is: the Legal entry's Verified block is seen only with a database.
B. B. Add one fictional record for the demo's Legal entry in the demo's checks file, in a small follow-up slice.

## What I had to decide

This slice may not edit the demo's data (business-laws-load.ts belongs to an earlier slice), so it kept the page as the spec says: a block only for an entry a check names. The page and its tests are proven with a read that carries a record. Adding one fictional record for the demo's Legal entry is a one-line change in the demo's checks file.
Decided by: Jev (hardToRevert 0.64) · agent said false

## What I did meanwhile

Everything else of the Verification section shows in the demo; the Legal entry's page shows no Verified block there.

## What it costs to change later

One fictional record in the demo's checks file, outside this slice's territory.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the spec's "Demo mode shows the blocks" meant the Legal entry's block too (author)

```

<!-- /omni-outbox-settled: s7-01-demo-legal-entry-has-no-check -->

<!-- omni-outbox-settled: s1-03-holds-legal-ids-in-the-legal-check -->

## s1-03-holds-legal-ids-in-the-legal-check — agreed

- Verdict: agreed
- Approved by: BounoiderThomas
- Approved at: 2026-12-02T14:24:43Z
- Channel: feature pull request #3476
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3476#issuecomment-7348499093
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: high
- Bears on: BR-PRODUCT-113
- Raised: 2026-12-02
- Slice: s1
- Wave: 1
- Stays here: The answer confirms what was built; BR-PRODUCT-113's source-line rule is unchanged, and the extra online check of these Legal ids is the spec's own (section 4, Online), so there is no new lasting rule to record.

### The answer, as it was given

```text
A. A. Keep the new check of the Legal ids holds names in the same online read, the source-line rule untouched (built).
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s1-03-holds-legal-ids-in-the-legal-check -->

<!-- omni-outbox-settled: s2-05-law-checks-legal-ids-in-the-legal-check -->

## s2-05-law-checks-legal-ids-in-the-legal-check — agreed

- Verdict: agreed
- Approved by: BounoiderThomas
- Approved at: 2026-12-02T14:24:43Z
- Channel: feature pull request #3476
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3476#issuecomment-7348499093
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: high
- Bears on: BR-PRODUCT-113
- Raised: 2026-12-02
- Slice: s2
- Wave: 2
- Stays here: The answer confirms what was built; BR-PRODUCT-113's source-line rule is unchanged, and the extra online check of these Legal ids is the spec's own (section 4, Online), so there is no new lasting rule to record.

### The answer, as it was given

```text
A. Keep the check of the Legal ids the verification file names in the same online read, the source-line rule untouched (built).
```

### The item, as it was raised

```text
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

```

<!-- /omni-outbox-settled: s2-05-law-checks-legal-ids-in-the-legal-check -->

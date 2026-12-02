# Plan: a business law says in which setups it holds and when it was verified

PRD #3475, specified in `spec.md` beside this plan. The feature branch `feat/law-setups-verification` goes
into `main` with `Closes #3475`; each slice is a sub-PR from `feat/law-setups-verification--<slice>` into
the feature branch, with `Part of #3475`.

## Slices

| id | slice | territory | blocked by | wave | tier |
| --- | --- | --- | --- | --- | --- |
| s1 | `law-variants.json` version 2 reads (dimensions, `holds`, `cover`), a version 1 file reads into the same model, `omni check knowledge` refuses what is wrong in version 2 by path, and every existing reader still prints and draws a version 1 file exactly as today | `kit/lib/knowledge/law-variants` `kit/lib/knowledge/check-knowledge.ts` `kit/lib/knowledge/check-knowledge-legal.ts` `kit/lib/knowledge/check-knowledge-law-variants.test.ts` `kit/lib/knowledge/business-laws-text.ts` `apps/galaxy/src/product-knowledge/business-laws-load` `apps/galaxy/src/product-knowledge/business-laws-section` `apps/galaxy/src/product-knowledge/law-variants-section` | — | 1 | deep |
| s2 | `product/law-checks.json` reads, a law's status and a domain's summary are computed on the caller's clock, and `omni check knowledge` refuses what is wrong in the file by path offline, and a Legal id the product does not hold online | `kit/lib/knowledge/law-checks` `kit/lib/knowledge/check-knowledge.ts` `kit/lib/knowledge/check-knowledge-legal.ts` `kit/lib/knowledge/check-knowledge-law-checks.test.ts` | s1 | 2 | deep |
| s6 | the Law variants matrix draws one header group per dimension with `any` cells, and a Holds in table under it; a one-dimension file draws as today | `apps/galaxy/src/product-knowledge/LawVariantsSection.tsx` `apps/galaxy/src/product-knowledge/law-variants-section` `apps/galaxy/src/product-knowledge/knowledge.css` `apps/galaxy/src/product-knowledge/product-knowledge.render.test.ts` | s1 | 2 | build |
| s3 | `omni kb business-laws` prints Holds in, Differs for by dimension and Verified; `omni kb law-checks [--domain] [--base]` prints the domains, what to verify and what changed; `omni kb law-variants` prints by dimension | `kit/lib/knowledge/business-laws-text.ts` `kit/lib/knowledge/business-laws-home.ts` `kit/bin/commands/kb.ts` `kit/bin/kb-business-laws.test.ts` `kit/bin/kb-law-variants.test.ts` `kit/bin/kb-law-checks.test.ts` `kit/lib/help/entries.ts` `docs/guide/knowledge.md` | s2 | 3 | build |
| s4 | `get_knowledge` on a law or a Legal entry appends Holds in and Verified paragraphs | `kit/lib/knowledge/entries.ts` `kit/lib/knowledge/entries.test.ts` | s2 | 3 | build |
| s5 | the Business laws table shows the Holds in chip, Differs for grouped by dimension and the Verified column, read with the checks from the pack; a domain's page shows its summary line; the demo carries a two-dimension variants file and a checks file | `apps/galaxy/src/product-knowledge/business-laws-load` `apps/galaxy/src/product-knowledge/BusinessLawsSection.tsx` `apps/galaxy/src/product-knowledge/BusinessLawsRegion.tsx` `apps/galaxy/src/product-knowledge/business-laws-section` `apps/galaxy/src/product-knowledge/knowledge.css` `apps/galaxy/src/product-knowledge/product-knowledge.render.test.ts` | s2 | 3 | build |
| s7 | the Verification section draws the domains and To verify with its three states, and a Legal entry's page shows its Verified and Holds in block | `apps/galaxy/src/product-knowledge/VerificationSection.tsx` `apps/galaxy/src/product-knowledge/verification-section` `apps/galaxy/src/product-knowledge/knowledge-sections` `apps/galaxy/src/product-knowledge/KnowledgeItem.tsx` `apps/galaxy/src/product-knowledge/KnowledgeNav.tsx` `apps/galaxy/src/product-knowledge/product-knowledge.contract.ts` `apps/galaxy/src/product-knowledge/knowledge.css` `apps/galaxy/src/product-knowledge/product-knowledge.render.test.ts` `apps/galaxy/app/app/products/[id]/knowledge/[section]/page.tsx` | s5 | 4 | build |

**Shared ground.**

- `kit/lib/knowledge/check-knowledge.ts` and `check-knowledge-legal.ts` are declared by s1 and s2: both
  grade a file and add Legal ids to the online read. s2 is blocked by s1 (it validates setups against the
  dimensions s1 adds), so they sit in waves 1 and 2.
- `kit/lib/knowledge/business-laws-text.ts` is declared by s1 (the version 1 line kept byte-identical on
  the version 2 model) and s3 (the new lines): waves 1 and 3.
- `apps/galaxy/src/product-knowledge/business-laws-load*`, `business-laws-section*` and
  `law-variants-section*` are declared by s1, which only moves them onto the version 2 model with no
  visible change (the demo file included), and by s5 and s6, which draw the new things: waves 1, 3 and 2.
- `apps/galaxy/src/product-knowledge/knowledge.css` and `product-knowledge.render.test.ts`, the page's one
  stylesheet and its render test, are declared by s5, s6 and s7: waves 3, 2 and 4, so they never merge
  together.
- `kit/lib/knowledge/law-variants.ts` is s1's and `law-checks.ts` s2's; every later slice imports them and
  none edits them.
- `kit/dist/` and `apps/omni-app/api/` are built from these sources: each slice rebuilds them only to
  test, and the wave rebuilds them once after merging.

## Per slice: done when

### s1 (deep: a schema migration every reader depends on)

- The version 2 example of the spec passes `omni check knowledge`; `"BETTA"` under `rollout` fails with
  `law-variants.json: variants[0].audiences.rollout.BETTA — not a value of rollout`; a `holds` value `ES`
  fails naming `holds.BL-INVOICING-3.country[0]`; a duplicate dimension or value, an undeclared dimension,
  and an unknown `holds` id are each refused by path (`law-variants.test.ts`,
  `check-knowledge-law-variants.test.ts`).
- A version 1 file reads into one dimension `audience`, with no `holds` and nothing covered; every 3375
  test (`law-variants.test.ts`, `check-knowledge-law-variants.test.ts`, `kit/bin/kb-law-variants.test.ts`,
  `kit/bin/kb-business-laws.test.ts`, the galaxy tests) passes with no edit to its expectations.
- A variant's state in a setup reads on, off, unknown or any, as the spec says; the diff of a version 1
  file against its version 2 rewrite lists dimension changes only.
- BR-PRODUCT-179 holds: a variant's check may still leave out its day, release and note.

### s2 (deep: the status rollup is the rule every surface shows)

- Every field rule of `law-checks.json` is refused by path: an unknown id, a setup key or value off the
  dimensions, a setup outside `holds` (`BL-INVOICING-3` with `"country": "FR"`), `untestable` with no
  reason, a reason on another `how`, a missing or future `on`, an unknown key (`law-checks.test.ts`,
  `check-knowledge-law-checks.test.ts`).
- With an unreadable `law-variants.json`, setups are not graded and one note says so.
- `lawStatus`: with `country` covered, a fresh France record alone gives `never checked — Belgium`; adding
  Belgium gives `verified`; 31 days after the Belgium record gives `stale — Belgium (live <day> ·
  <release>)`, day 30 still `verified`; only `untestable` records give `not testable — <reason>`; a verified
  and an untestable value give `verified`.
- `domainSummary` counts each law in its domain and its `Also:` domains, and reads complete only with no
  stale or never-checked law.
- Online, stubbed, a Legal id the product does not hold is a violation; with no sign-in it is a note.

### s6 (`ui: yes`)

- The version 2 demo file draws a header group per dimension, a column per value in file order, `any`
  for a dimension a variant does not name, and a Holds in table; the version 1 example draws its one
  header row as today (`law-variants-section.test.ts`, the render test).

### s3

- `omni kb business-laws` prints, for the spec's example, `Differs for: Rollout group Internal, Beta; Pack
  Enterprise — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9`,
  `Holds in: Country Belgium` for `BL-INVOICING-3`, and a `Verified:` line only when `law-checks.json`
  exists; a version 1 file prints exactly today's line (`kb-business-laws.test.ts`).
- `omni kb law-checks` prints a summary line per domain, `· complete` where it applies, and each law not
  verified with its setup; `--domain` keeps one domain; `--base HEAD~1` after changing one record's `on`
  prints `on: <old> → <new>` for it alone; with no file it names the file to add
  (`kb-law-checks.test.ts`, with `makeRepo()`).
- `omni help law-checks` describes the command; the guide's knowledge page shows both shapes and the
  commands.

### s4

- `get_knowledge` on a restricted law returns Holds in and Verified paragraphs after Differs for, the same
  text as the terminal; a Legal entry with a record returns its Verified paragraph; without
  `law-checks.json` no Verified paragraph is added (`entries.test.ts`).

### s5 (`ui: yes`)

- With `law-checks.json`, the Business laws table shows a Verified column (`live · <n>d`,
  `stale · Belgium`, `never · France`, `not testable` with its reason in the title); without it, no such
  column; a restricted law shows its Holds in chip; Differs for groups its badges per dimension.
- A file that does not read shows its note, and the table draws without the Verified column.
- A domain's laws show the summary line, with Complete when it is.
- Demo mode shows all of it with no database (`business-laws-section.test.ts`, `business-laws-load.test.ts`,
  the render test).

### s7 (`ui: yes`)

- The Verification section, right after Law variants in the sub-menu, shows a row per domain with its
  counts and Complete or what blocks it, and To verify naming each law's setup; with no file it says "No
  check yet." and names the file; with a file that does not parse, a notice names the commit and the first
  problem (`verification-section.test.ts`, the render test).
- A Legal entry with a record shows a Verified block, and Holds in when restricted; one with neither shows
  no block.
- Demo mode shows the section with no database.

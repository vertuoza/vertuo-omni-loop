---
prd: 3475
title: A business law says in which setups it holds and when it was verified
blocked-by: none
spec: file
phase0: server
areas: [product-knowledge]
---

## Problem

PRD 3375 let a product say, in `product/law-variants.json`, for whom a business law plays out differently.
That file declares **one flat list of audiences**. A product that sells in several countries, in several
packs, to several rollout groups, cannot say what it needs:

- a variant that is "on for Beta, only on the top pack": rollout group and pack are two different axes,
  and one flat list mixes them;
- a law that holds **only in one country** (an invoice mention one country's law requires): nothing says
  where a law holds;
- **whether a law was verified at all**, against the running product, on which setup, when, and on which
  release. The variants carry a `checked` block; the laws themselves carry nothing.

So nobody can say "every law of this domain is verified and fresh", and a law that went stale is invisible.
A team working towards a knowledge base verified against its product needs, per law, the setups it holds in
and its verification, and per domain a summary a person can sign off from.

## Solution

Two product files in the law home's knowledge folder, both carried by the pack as `law-variants.json`
already is, at the same commit as the laws. Two pure kit modules own them; every reader (the check, the
terminal, the knowledge MCP, the page) goes through them.

### 1. `product/law-variants.json` version 2: dimensions

```json
{
  "version": 2,
  "staleAfterDays": 30,
  "dimensions": [
    { "id": "country", "label": "Country", "cover": true,
      "values": [{ "id": "FR", "label": "France" }, { "id": "BE", "label": "Belgium" }] },
    { "id": "rollout", "label": "Rollout group",
      "values": [{ "id": "INTERNAL", "label": "Internal" }, { "id": "BETA", "label": "Beta" },
                 { "id": "GENERAL", "label": "General" }, { "id": "FINAL", "label": "Final" }] },
    { "id": "pack", "label": "Pack",
      "values": [{ "id": "starter", "label": "Starter" }, { "id": "pro", "label": "Pro" },
                 { "id": "enterprise", "label": "Enterprise" }] },
    { "id": "tenant", "label": "Tenant",
      "values": [{ "id": "new", "label": "New tenants", "note": "created after the flag was turned on" },
                 { "id": "existing", "label": "Existing tenants" }] }
  ],
  "holds": { "BL-INVOICING-3": { "country": ["BE"] } },
  "variants": [
    {
      "id": "smart-planning",
      "condition": { "kind": "flag", "key": "smart-planning" },
      "feature": "Planning suggests a crew",
      "on": "The planning proposes a crew for each new job",
      "off": "Crews are picked by hand",
      "audiences": {
        "rollout": { "INTERNAL": "on", "BETA": "on", "GENERAL": "off", "FINAL": "off" },
        "pack": { "starter": "off", "pro": "off", "enterprise": "on" }
      },
      "laws": ["BL-PLANNING-2"],
      "legal": [],
      "checked": { "how": "live", "on": "2026-11-27", "release": "v3.15.9", "note": null }
    }
  ]
}
```

| field | rule |
|---|---|
| `version` | `1` or `2` |
| `about`, `staleAfterDays` | as in version 1 |
| `dimensions[]` (v2) | at least one; `id` (non-empty, unique), `label` (non-empty), `cover` optional boolean (default `false`), `values[]` at least one, each `id` (unique in its dimension), `label`, `note` optional |
| `holds` (v2) | optional object; each key a business-law id of this folder or an id shaped `L-<CODE>-<n>`; each value maps one or more declared dimension ids to a non-empty list of that dimension's value ids |
| `variants[].audiences` (v2) | at least one dimension; each key a declared dimension id, each value a map of that dimension's value ids to `"on"` or `"off"`, at least one entry |
| every other variant field | as in version 1 (BR-PRODUCT-179 holds: a check may leave out its day, release and note) |

**What a variant means.** A variant is on in a setup when every dimension it names maps the setup's value
to `on`; off when one maps it to `off`; unknown otherwise. A dimension it does not name allows any value.

**What `holds` means.** A law or Legal entry in `holds` holds only in setups whose value, on each dimension
it names, is in its list. One left out holds everywhere.

**What `cover` means.** A dimension marked `cover: true` is one a verification must cover: each of its
values the law holds in needs its own check (below). A product with no covered dimension needs one check
per law.

**Version 1 keeps reading.** `parseLawVariants` accepts both versions and always returns the version 2
model: a version 1 file becomes one dimension `{ id: "audience", label: "Audience" }` whose values are its
`audiences`, each variant's map moved under `audience`, no `holds`, nothing covered. Every reader works on
that one model.

### 2. `product/law-checks.json` version 1: the verification of each law

```json
{
  "version": 1,
  "staleAfterDays": 30,
  "checks": [
    { "id": "BL-INVOICING-3", "how": "live",
      "setup": { "country": "BE", "rollout": "GENERAL", "pack": "pro" },
      "on": "2026-11-30", "release": "v3.16.0", "reason": null, "note": null },
    { "id": "L-PRIVACY-2", "how": "untestable", "setup": {},
      "on": "2026-11-28", "release": null, "reason": "Only visible in the database", "note": null }
  ]
}
```

| field | rule |
|---|---|
| `version` | `1` |
| `about` | optional; one line |
| `staleAfterDays` | optional whole number ≥ 1; default `30` |
| `checks[]` | may be empty |
| `checks[].id` | a business-law id of this folder, or an id shaped `L-<CODE>-<n>` |
| `checks[].how` | `live` (seen in the running product), `code` (read in the code only) or `untestable` |
| `checks[].setup` | an object; each key a declared dimension of `law-variants.json`, each value one of its value ids; it lies inside the id's `holds`. With no `law-variants.json`, `{}` |
| `checks[].on` | a real `YYYY-MM-DD` day, not after today; required |
| `checks[].release` | text or `null`; default `null` |
| `checks[].reason` | non-empty text when `how` is `untestable`; else `null` |
| `checks[].note` | text or `null`; default `null` |

Unknown keys are refused. **Never checked is the absence of a record**: there is no `unchecked` value, so the
file never claims a check nobody made. A law may hold several records, one per setup checked.

### 3. A law's status, and a domain's

`lawStatus(id, variants, checks, today)` is pure and takes the caller's clock. The **values to cover** are,
for each covered dimension, the values the id holds in (all of them when `holds` does not restrict it); with
no covered dimension, one single slot. For each value, the freshest record whose setup has that value (any
record, for the single slot) decides:

- `live` or `code`, aged `staleAfterDays` days or less → **verified**; older → **stale**;
- `untestable`, aged the same way → **not testable** (stale past the limit: it is reassessed too);
- no record → **never checked**.

The law takes the worst of its values, in the order never checked, stale, then verified; it reads **not
testable** only when every value is not testable. Day 30 of 30 is fresh; day 31 is stale. A status other
than verified always carries **the setup behind it**: the values that are stale or never checked, and the
record that decided each.

`domainSummary` counts a domain's laws (a law counts in its domain and in each `Also:` domain, as the
Business laws table already lists it) as verified, stale, not testable and never checked. **A domain is
complete when none of its laws is stale or never checked.** Nothing is stored for a sign-off: the summary
is what a person signs off from.

### 4. The check

`omni check knowledge`, in the repository holding the files:

- **`law-checks.json`, offline, refused**, each problem named by the file and its JSON path
  (`law-checks.json: checks[4].setup.country — ES is not a value of country`): JSON that does not parse; a
  field off the schema; an unknown key; an id that is none of this folder's business laws nor shaped
  `L-<CODE>-<n>`; a setup key that is no declared dimension or a value that is not one of its values; a
  setup outside the id's `holds`; `untestable` with no reason, or a reason on another `how`; an `on` that is
  missing, not a real day, or after today.
- **`law-variants.json` version 2, offline, refused:** a dimension or value id used twice; a variant mapping
  an undeclared dimension or value; a `holds` key that is no known law nor shaped `L-<CODE>-<n>`; a `holds`
  dimension or value that is not declared.
- **Warned:** either file over 512 KiB. When `law-variants.json` does not read, the setups of
  `law-checks.json` are not graded, and one note says so.
- **Online**, riding the read `check-knowledge-legal.ts` already makes: a Legal id in `law-checks.json` or in
  `holds` the product does not list as active is a violation; no sign-in, the page unreachable or no product
  is a note.
- No file: nothing is read and nothing is printed.

### 5. The terminal

- **`omni kb business-laws`** (and `--domain`, `--spec`), under each law, after the lines it prints today:
  - `Holds in: Country Belgium`, only when `holds` restricts it (dimensions joined with `; `);
  - each `Differs for:` line names its dimensions: `Differs for: Rollout group Internal, Beta; Pack
    Enterprise — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9`. **A file
    with one dimension prints exactly today's line** (`Differs for: Internal, New tenants — …`), so every
    version 1 file reads as it does today;
  - `Verified: live 2026-11-30 · v3.16.0`; `Verified: stale — Belgium (live 2026-10-02 · v3.14.0)`;
    `Verified: never checked — France`; `Verified: not testable — Only visible in the database`. Printed only
    when `law-checks.json` exists.
- **`omni kb law-checks`**: a line per domain,
  `invoicing  12 laws · 9 verified · 1 stale · 1 not testable · 1 never checked`, or `… · complete`; then
  each law that is not verified, with its status and the setup behind it; then the Legal entries the file
  names. `--domain <key>` keeps one domain. `--base <ref>` prints what changed since `<ref>` (records
  added, removed, and per changed record each field as `old → new`), as `kb law-variants --base` does, and
  `law checks: no change since <ref>` when nothing did. No file: `No law check yet: add
  product/law-checks.json in <home>.`
- **`omni kb law-variants`** prints, per variant, who gets `on` and `off` dimension by dimension, and lists
  `holds`. `--base` compares the two models, so a move from version 1 to version 2 reads as dimension
  changes (`rollout.BETA: — → on`), never as JSON noise.

### 6. The knowledge MCP

- `get_knowledge` on a business law appends a **Holds in** paragraph (when restricted) and a **Verified**
  paragraph (when `law-checks.json` exists), the same text as the terminal, after **Differs for**.
- `get_knowledge` on a Legal entry appends the same, for the entries `holds` or `law-checks.json` names.
- No new entry kind. Both files come from the law home's pack, as the laws do (`entries.ts`).

### 7. The Omni page

The read of the law home's newest pack (`business-laws-load.ts`, one per request) also returns the checks,
parsed by the kit module. Everything stays read-only: a check changes in its file, through a pull request.

1. **Business laws table:** a **Holds in** chip under the law's id when it is restricted (`BE`, its label in
   the title); the **Differs for** badges grouped per dimension (`Rollout Internal · Beta`, `Pack
   Enterprise`), one group per line; a new **Verified** column after Differs for, shown only when
   `law-checks.json` exists: `live · 3d`, `stale · Belgium` (warning tone), `never · France` (muted),
   `not testable` (its reason in the title).
2. **Law variants:** the matrix gets a two-row header, one group per dimension with a column per value in file
   order; a cell reads `on`, `off`, `—` (unknown) or `any` (a dimension the variant does not name, muted). A
   one-dimension file draws its single header row as today. Under the matrix, a **Holds in** table: one row
   per id in `holds`, its dimensions and values.
3. **Verification**, a new sub-menu section (`verification`) right after Law variants: a lede "Read from
   `<home>` · newest merge"; a table with a row per domain (Domain, Laws, Verified, Stale, Not testable,
   Never checked, Status: **Complete** or what blocks it); then **To verify**, a row per law that is not
   verified: its id linked to its domain's laws, its status, the setup behind it. States:
   - no file: "No check yet." then "Add `product/law-checks.json` in `<home>`.";
   - a file that does not read: a notice, "`law-checks.json` does not read at `<sha>`.", the first problem on
     its own line; the Business laws table still draws, without its Verified column;
   - no law home, no pack, unreadable: the texts Business laws already says.
4. **A domain's page:** the domain's summary line above its laws, with **Complete** when it is.
5. **A Legal entry's page:** a **Verified** block, and **Holds in** when restricted, under Differs for.
6. **Demo mode:** a fictional two-dimension variants file and a fictional checks file, so every surface above
   shows with no database.

### A file that does not read

Every reader treats a missing file as none and a file that does not read as one note
(`law checks: <file> does not read — <first problem>`), the rest shown as today. None throws. A
`law-checks.json` that reads beside a `law-variants.json` that does not shows its setups as raw ids.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuo-omni-loop | cli | `product/law-checks.json` (the file) | ← `kit/lib/knowledge/law-variants.ts:30` (`LAW_VARIANTS_FILE`, a product file named after what it holds) |
| vertuo-omni-loop | cli | `kit/lib/knowledge/law-checks.ts`, `LAW_CHECKS_FILE`, `parseLawChecks`, `lawCheckProblems`, `lawStatus`, `domainSummary`, `lawChecksDiff`, `readLawChecks`, `lawChecksOfPackFiles` | ← `kit/lib/knowledge/law-variants.ts:30` (`LAW_VARIANTS_FILE`, `parseLawVariants`, `lawVariantProblems`, `lawVariantsDiff`, `readLawVariants`, `lawVariantsOfPackFiles`) |
| vertuo-omni-loop | cli | `dimensions`, `holds`, `cover` (fields of version 2) | no written convention: follows `kit/lib/knowledge/law-variants.ts` (plain English field names, `audiences`, `checked`) |
| vertuo-omni-loop | cli | `omni kb law-checks [--domain <key>] [--base <ref>]` | ← `kit/bin/commands/kb.ts` (`kb law-variants [--base <ref>]`) |
| vertuo-omni-loop | ui | section key `verification`, label `Verification` | ← `apps/galaxy/src/product-knowledge/knowledge-sections.ts:13` (`law-variants`, `Law variants`) |
| vertuo-omni-loop | ui | `VerificationSection.tsx`, `verification-section.ts` | ← `apps/galaxy/src/product-knowledge/LawVariantsSection.tsx` and `law-variants-section.ts` |
| vertuo-omni-loop | ui | the labels **Verified**, **Holds in**, **To verify**, **Complete** | no written convention: follows the page's plain column headers (`BusinessLawsSection.tsx`, "Differs for", "Domains") |

## Decisions

- **The verification lives in a separate product file, `product/law-checks.json`,** over a line in
  `business-laws.md` and over a section of `law-variants.json`. Legal entries live on the server, so no
  markdown line can hold theirs; a line would make every verification run a change to the law file, which
  needs its owner's approval; and the variants and the checks have different writers (a flag tool, a QA
  run), so one generated file would conflict. *Chosen by the person.*
- **Where a law holds lives in `law-variants.json` (`holds`),** next to the dimensions it uses, over a
  `Holds:` line in `business-laws.md`: it works the same for Legal entries, and the law format stays as it is
  (3375's decision). *Chosen by the person.*
- **One record per setup,** over one record per law: a law that holds in two countries is verified only when
  each covered value has a fresh check. *Chosen by the person.*
- **The sign-off is the summary,** with nothing stored: "complete" when no law of the domain is stale or
  never checked. No table, route or migration. *Chosen by the person.*
- **A variant is on when every dimension it names allows it;** a dimension it does not name allows any
  value. "New tenants" becomes a dimension (`tenant`) of its own, not an audience. A version 1 file is one
  dimension, `audience`. *Assumed in the design, shown to the person, not corrected.*
- **`cover` is opt-in per dimension,** so a product with no country split needs one check per law.
- **Never checked is the absence of a record,** so the file cannot claim a check nobody made.
- **An `untestable` record ages too:** "not testable" is reassessed past the limit like any check.
- **Without `law-checks.json`, nothing on the Business laws table or in `kb business-laws` changes:** a
  product that has not adopted it sees no wall of "never checked". The Verification section and
  `kb law-checks` still say what is missing.
- **The voice's objection, accepted.** Lead Engineer (persona:Lead Engineer): a law now spreads over three
  files and the rollup is a rule nobody sees; a bare "stale" does not say which setup to check again.
  Settled `accepted`: every status other than verified names the setup behind it, on every surface
  (`stale — Belgium (live 2026-10-02)`, `never checked — France`).
- **No proof video** (the person said no). E2E is off in this repository.
- **The examples are fictional** (never#11): the products, packs, laws and flags in this PRD, its fixtures
  and its demo are made up.

## User stories

- As a PM reading a business law on the Omni page, I see where it holds, for whom it plays out differently
  dimension by dimension, and whether it was verified recently, on which setup.
- As the person signing off a domain, I open Verification and see, per domain, how many laws are verified,
  stale, not testable or never checked, and which setup to check for each one that is not.
- As an agent judging a spec against a law (`omni kb business-laws --spec`, `get_knowledge`), I read where the
  law holds and whether it was verified, so I do not assume one country's rule for all.
- As the owner of a Legal entry, I see on its page whether it was verified, or why it cannot be.
- As a lead engineer reviewing a pull request that rewrites `law-checks.json`, I read
  `omni kb law-checks --base origin/main` and see what changed in words.
- As the person maintaining a product's knowledge, `omni check knowledge` tells me by path what in either
  file is wrong before it merges, and my version 1 variants file keeps working untouched.

## Scope

In:

- `kit/lib/knowledge/law-variants.ts`: version 2 (dimensions, `holds`, `cover`), the version 1 model, the
  multi-dimension lines and diff, all pure.
- `kit/lib/knowledge/law-checks.ts` (new): the schema, the parser, the problems, `lawStatus`,
  `domainSummary`, the lines and the `--base` diff, all pure.
- `omni check knowledge`: the offline grade of both files and the online Legal check.
- `omni kb business-laws` lines, `omni kb law-variants` by dimension, `omni kb law-checks [--domain] [--base]`,
  and its `omni help` entry.
- The knowledge MCP's law and Legal bodies.
- The Omni page: the Business laws table (Holds in, grouped Differs for, Verified), the Law variants matrix
  and its Holds in table, the Verification section, the domain summary, the Legal entry block, the demo.
- The guide page on knowledge (`docs/guide/knowledge.md`): both shapes and the commands.
- `kit/dist/` and `apps/omni-app/api/` rebuilt by the wave.

Out:

- Writing `law-checks.json` from QA runs or any tool: the product's own generator does that.
- Any change to the format of a business law or a Legal entry.
- Editing a variant, a hold or a check on the page; a stored sign-off.
- Any database table, migration or API route.
- Several variants or checks files per product.
- Moving any product's own files to version 2: each product does it in its own repository.

## Test seams

Following `omni kb show testing`, each beside its code, at the narrowest level that proves the risk; no test
calls GitHub or the network; the clock is always passed in.

- `kit/lib/knowledge/law-variants.test.ts` (pure): version 2 field rules and refusals by path (a duplicate
  dimension or value, an undeclared dimension or value in a variant or in `holds`, an unknown `holds` id); a
  version 1 file read as one dimension `audience`; the multi-dimension `Differs for:` line and the
  one-dimension line unchanged; a variant's state in a setup (on, off, unknown, any); the diff from a version
  1 to a version 2 file. The 3375 tests stay untouched and pass: they guard version 1.
- `kit/lib/knowledge/law-checks.test.ts` (new, pure): every field rule; `lawStatus` with no covered dimension,
  with a covered dimension restricted by `holds`, worst-wins, not testable only when all are, day 30 and
  31, and the setup behind each status; `domainSummary` and "complete"; the lines; the diff.
- `kit/lib/knowledge/check-knowledge-law-checks.test.ts` (new): a setup outside `holds`, an unknown value, an
  untestable with no reason, a future day; the setups not graded with an unreadable variants file; the online
  read stubbed for a Legal id not active, and no sign-in as a note.
- `kit/bin/kb-law-checks.test.ts` with `makeRepo()`: `kb business-laws` prints Holds in and Verified;
  `kb law-checks` prints the summary and `--domain`; `--base` against a fixture commit prints a changed
  record.
- `kit/lib/knowledge/entries.test.ts`: a law's and a Legal entry's body carry Holds in and Verified.
- `apps/galaxy/src/product-knowledge/`: a new `verification-section.test.ts` (pure: rows, statuses, states)
  and render tests for the Verified column, the Holds in chip, the grouped Differs for, the two-row matrix
  header and `any` cells, the Verification section and its states, the domain summary, the Legal block, and
  the demo.

## Risks

- **What merging publishes:** the kit (`kit/dist/omni.mjs`, the plugin) gains the version 2 reader, the new
  file's check and the commands; the arcade's app pages gain the column, the matrix header, the section and
  the blocks on the next production deploy. No database change. **Rollback:** revert the pull request; a
  repository holding version 2 or `law-checks.json` keeps its files, and the older kit refuses a version 2
  variants file by its `version` (a note on the page, the laws shown as today) until it is upgraded.
- **A version 1 file reads differently.** The 3375 tests stay untouched and must pass, and the one-dimension
  line is byte-identical; a product's own v1 file is never rewritten by the kit.
- **A product moves to version 2 before its readers upgrade:** an older kit or page sees `version: 2` as a
  file that does not read and says so in one note; nothing breaks, the variants just stop showing until
  then. The guide says to upgrade the kit first.
- **"Verified" read as more than it is:** each status shows its age and its setup, a stale check is never
  shown as verified, never checked is never hidden, and `untestable` always shows its reason.
- **A generated file grows past 1 MiB** and a pack leaves it out silently: the check warns at 512 KiB for
  both files.
- **Reads stay as they are:** both files ride the same pack read as the laws, as the signed-in person, so
  row-level security decides what each read returns, and only merged knowledge shows
  (BL-PRODUCTKNOWLEDGE-4: a merge that changes either file reaches the page with nobody doing anything).
- **BR-PRODUCT-179** (a variant's check may leave out its day, release and note) holds in version 2
  unchanged. `law-checks.json` is a new file with its own rule: its `on` is required.
- **The Legal entries:** none touched. Both files only name Legal ids; no entry, owner or history changes.
- **The locked laws:** none touched (`omni kb laws --paths` on the files above printed no locked law).

## Acceptance criteria

1. A version 1 `law-variants.json` (the 3375 example) passes `omni check knowledge` and prints, through
   `omni kb business-laws`, exactly the `Differs for:` line it printed before this PRD; every 3375 test
   passes unchanged.
2. The version 2 example above passes `omni check knowledge`; changing `"BETA"` to `"BETTA"` under
   `rollout` fails it with `law-variants.json: variants[0].audiences.rollout.BETTA — not a value of rollout`,
   and a `holds` value `ES` under `country` fails it naming `holds.BL-INVOICING-3.country[0]`.
3. `omni kb business-laws` prints, for `BL-PLANNING-2`, `Differs for: Rollout group Internal, Beta; Pack
   Enterprise — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9`, and for
   `BL-INVOICING-3`, `Holds in: Country Belgium`.
4. In `law-checks.json`, a record for `BL-INVOICING-3` with `"country": "FR"` is refused as outside its
   holds; `untestable` with no reason, an `on` after today, an unknown key and an unknown id are each refused,
   named by path.
5. With `country` covered and `BL-PLANNING-2` holding everywhere, a fresh live record on France alone makes
   its status `never checked — Belgium`; adding a fresh Belgium record makes it `verified`; with today 31 days
   after the Belgium record, it reads `stale — Belgium (live <day> · <release>)`.
6. A law whose only records are `untestable` reads `not testable — <reason>`; one with a verified and an
   untestable value reads `verified`.
7. `omni kb law-checks` prints one summary line per domain, `· complete` for a domain with no stale or never
   checked law, and lists each law that is not verified with the setup behind it; `--base HEAD~1` after
   changing one record's `on` prints that record's `on: <old> → <new>` and nothing else.
8. `get_knowledge BL-PLANNING-2` returns a body with Holds in (when restricted) and Verified paragraphs;
   `get_knowledge` on a Legal entry with a record does too.
9. On the Omni page, with `law-checks.json` present, the Business laws table shows a Verified column
   (`live · <n>d`, `stale · Belgium`, `never · France`, `not testable`); without the file it shows no such
   column; a restricted law shows its Holds in chip.
10. The Law variants matrix of the version 2 example shows a header group per dimension, a column per value,
    `any` for a dimension a variant does not name, and a Holds in table; the version 1 example draws as it
    does today.
11. The Verification section shows a row per domain with its counts and **Complete** or what blocks it, and
    a To verify list naming each law's setup; with no file it says "No check yet." and names the file; with a
    file that does not parse, a notice names the commit and the first problem, and the Business laws table
    still draws without its Verified column.
12. A domain's page shows its summary line; a Legal entry with a record shows a Verified block.
13. In demo mode, the Verified column, the two-dimension matrix, the Verification section and the blocks show
    with no database.

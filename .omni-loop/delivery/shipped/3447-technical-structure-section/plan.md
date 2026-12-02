# Plan: the Technical tab shows the structure of each use case

PRD #3447, its spec beside this plan (`spec.md`). The feature branch `feat/technical-structure-section`
goes into `main` with `Closes #3447`; each slice is a sub-PR from
`feat/technical-structure-section--<slice>` into the feature branch with `Part of #3447`.

## Slices

| id | slice | territory | blocked by | wave | tier |
| --- | --- | --- | --- | --- | --- |
| s1 | A new page holds a Structure section first in each service's technical block, with the look of a sketch | `kit/lib/before-after/skeleton` `kit/templates/before-after/` `kit/bin/before-after` | — | 1 | build |
| s2 | The grader refuses a filled Structure section with no unit, and a unit marked outside one | `kit/lib/before-after/grade` | — | 1 | build |
| s3 | The do-work skill reads the Technical tab for its service and records each departure from it | `kit/plugin/skills/do-work/` `kit/porting/plugin--do-work.md` `kit/test/structure-do-work.test.ts` | — | 1 | build |
| s4 | The tech-review skill names the Structure section among what it reads and may rewrite | `kit/plugin/skills/tech-review/` `kit/test/tech-review-skill.test.ts` | — | 1 | light |
| s5 | The brainstorm skill says how the section is written, and recommends a tech review past four units | `kit/plugin/skills/brainstorm/` `kit/porting/plugin--brainstorm.md` `kit/test/before-after-skills.test.ts` `kit/test/brainstorm-tech-approval.test.ts` `kit/test/structure-brainstorm.test.ts` `docs/guide/design.md` | s1 | 2 | build |
| s6 | The mega-brainstorm skill counts units per repository and writes one hand-off line per repository past four | `kit/plugin/skills/mega-brainstorm/` `kit/porting/plugin--mega-brainstorm.md` `kit/test/structure-mega-brainstorm.test.ts` | s5 | 3 | light |

**Shared ground:** none. Each slice owns its skill's folder and a test file of its own:
`kit/test/before-after-skills.test.ts` reads several skills, and only s5 changes what it holds (the
count of technical sections); s3 and s6 put their assertions in new files so that no two slices
edit one test. `kit/dist/` is generated: no slice lists it, and the wave rebuilds it once after
merging. A slice whose skill grows past its context ceiling raises it in the ceilings file, as
`/omni:do-work` step 5 allows.

## Per slice: done when

### s1

- `omni before-after new` writes, in each service's block of the Technical tab, the sections
  `structure`, `db`, `api` and `behaviour`, in that order, each in state `gap` with a `<!-- FILL -->`
  (AC-1), proven by a vitest test titled `AC-1: …`.
- The template styles a sketch: its heading with the unit's name and a badge (`new`, `changed`,
  `removed`), and its code block with the `add`, `del` and `ctx` lines the page already draws.
- The template and skeleton tests pass, and the command's test on a fixture repository finds the
  section in the file it writes.

### s2

- A page of version 3 whose `structure` section is filled and holds one `data-unit` passes (AC-2).
- A filled `structure` section with no `data-unit` is refused, naming the file, the service and the
  missing `data-unit` (AC-3).
- A `data-unit` outside a `structure` section is refused, naming the file and the unit (AC-4).
- A page of version 3 whose services hold only `db`, `api` and `behaviour` passes as before (AC-5).
- Each is a vitest test titled `AC-<n>: …`; a `structure` section in state `na` or `gap` is never
  refused for holding no unit.

### s3

- Step 1 of the skill names, among what a slice reads, the Technical tab of the PRD's page: Flow,
  Deploy order and the whole block of the slice's service (Structure, Database, API / schema,
  Behaviour and its contract blocks), taken with `omni dossier get <id> before-after` for a product
  PRD, and says what the tab shows for its territory is what the slice starts from.
- The skill says each departure from the tab records one medium outbox item naming the section, what
  the page shows, what was built and why, and lists what counts: for Structure, a collaborator added
  or left out, a step moved into or out of the transaction, the order of load, decide and write
  changed; for Database, a table or column not shown, not built, or built with another type or
  nullability; for API / schema, an element not listed or built with another signature; for
  Behaviour, a changed result the section does not name. A name that differs, or a private helper,
  records none.
- It says a section `na` or `gap`, a page of an older shape, or no page, records nothing.
- A vitest test titled `AC-9: …` holds those three, and the porting note says what was added.

### s4 (light: wording only)

- The skill names the Structure section of the Technical tab among what the review reads first and
  may change, and says its `### Tech review` record names the unit whose sketch changed.
- A vitest test titled `AC-10: …` holds it.

### s5

- Step 5 of the skill describes the Structure section: the unit that orchestrates under the
  repository's own word, one sketch per unit marked `data-unit`, the badges `new`, `changed` and
  `removed`, a changed unit's body read from the code with its lines marked, the classes table
  `class · change · role · what it does`, and the line
  `Sketch: each slice settles its exact names.` (AC-6).
- It says a service with no such layer is `na`, and that `<service>: no technical change` takes the
  four sections `na` (AC-6).
- It says the count is per repository, distinct `data-unit` names, `removed` left out; that past
  four, a PRD approved on the server gets the Tech Approval question as recommended with the count,
  and a PRD approved by pull request gets the hand-off line naming `/omni:tech-review`; that under
  `OMNI_UNATTENDED` nothing is asked and the line is still printed (AC-7).
- `docs/guide/design.md` lists Structure with the Technical tab's sections.
- Vitest tests titled `AC-6: …` and `AC-7: …` hold them; the existing skill tests pass; the porting
  note says what was added.

### s6 (light: wording only)

- The skill says the count of units is taken per repository, on that repository's blocks of the
  page, and that the hand-off gains, before **What is next?**, one line per repository past four:
  `<repository>: <k> <units> change. A tech review is worth it: /omni:tech-review <id>` (AC-8).
- A vitest test titled `AC-8: …` holds it, and the porting note says what was added.

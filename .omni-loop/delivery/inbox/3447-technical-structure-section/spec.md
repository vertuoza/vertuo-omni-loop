---
prd: 3447
title: The Technical tab shows the structure of each use case
blocked-by: none
spec: file
phase0: server
---

## Problem

A PRD's before/after page tells a technical reviewer what changes at the edges of a service: its
tables (**Database**), its contract (**API / schema**) and what its readers and writers now return
(**Behaviour**). It says nothing of the inside: which classes the change creates or touches, and what
the code that answers a request will do, step by step. In a layered back-end that is where a design
is right or wrong: the one class that orchestrates (a use case, in many code bases) loads, decides,
writes and returns, and reading its main method tells what will be built. Today a reviewer learns
that shape only from the pull requests, once the code is written and a change of shape costs a
rework.

The slice that builds the change does not see the Technical tab at all: `/omni:do-work` reads the
plan, the spec and, for a screen, the Pixel perfect tab. The tables drawn under Database, the
elements listed under API / schema and the flow between services are on the page only, so whatever a
reviewer agreed on that tab is never handed to the agent that writes the code.

## Solution

### The Structure section

Each service's block of the Technical tab gains a section, **Structure** (`data-section="structure"`),
first in the block, before Database. `omni before-after new` writes it with the other three, as a
`<!-- FILL -->` in state `gap`. It takes the three states every section takes.

It is about the **units that orchestrate**: the classes or functions that receive one request and
carry it out by calling the others. The kit names no layer of its own; the skill tells the agent to
use the word the repository's own pages use for it (its context files, its architecture form, its
conventions pages), a use case in one repository, a handler or a command in another. A service with
no such layer (a static front-end, a stylesheet package) is `na`, `N/A — <why>`.

A filled section holds, in this order:

1. **One sketch per unit the design creates, changes or removes,** each in an element marked
   `data-unit="<name>"`, `<name>` being the unit's class or function name, under a heading that gives
   the name and a badge: `new`, `changed` or `removed`.
   - **new:** its main method whole, in the service's own language: the signature, then one line per
     step (a load, a check, a decision, a write, the return), each naming the collaborator it calls.
     No private helper, no import, no docblock.
   - **changed:** its main method as the code holds it today, read from the file, with each line the
     design adds marked `add`, each line it removes marked `del` and the untouched ones `ctx`, as the
     Database section's code blocks mark theirs; an untouched run of more than five lines is the one
     line `…`.
   - **removed:** the heading and one line saying what replaces it, with no body.
2. **The classes table,** `class · change · role · what it does`, one row per class the design
   creates, changes or removes in that service, the units first. `change` is `created`, `changed` or
   `removed`. `role` is the repository's own word for what the class is (a loader, a policy, a
   repository), and `—` when the repository has no such word.
3. **The sketch line,** always, as the section's last line:
   `Sketch: each slice settles its exact names.`

A step that runs inside a transaction is drawn inside it in the sketch, since what is in and what is
out of the transaction is part of the shape.

The line `<service>: no technical change` now needs the four sections `na`: `structure`, `db`, `api`
and `behaviour`.

### What the grader holds

`omni check inbox` holds two things more on a page of version 3: a `structure` section in state
`filled` holds at least one `data-unit`, and a `data-unit` sits only inside a `structure` section. A
page of version 3 written before this PRD has no `structure` section: it is graded as it is today
and never refused for lacking one. No new version of the page.

### More than four units in one repository

A reviewer can read four sketches in a hand-off; past that, the shape deserves a person who knows
the code. The count is per repository: the distinct `data-unit` names in the blocks of one
repository, `removed` ones left out. In a brainstorm of one repository, that is the whole page; in a
mega-brainstorm, each repository's blocks.

- **`/omni:brainstorm`, phase 0 on the server** (where the Tech Approval question exists): past four,
  the question reads *"Request a Tech Approval? Recommended: <k> <units> change in this repository."*
  It is still one yes-or-no question, and a no changes nothing.
- **`/omni:brainstorm`, phase 0 by pull request,** and **`/omni:mega-brainstorm`** (which ask no Tech
  Approval): the hand-off gains one line before **What is next?**, per repository past four:
  `<repository>: <k> <units> change. A tech review is worth it: /omni:tech-review <id>`.
- Under `OMNI_UNATTENDED` nothing is asked; the hand-off line is still printed.

Four or fewer changes nothing anywhere. `<units>` is the repository's own word, in the plural.

### The slice reads the Technical tab

A technical section nobody building reads is a section for nothing. `/omni:do-work` step 1 reads one
thing more: the PRD's before/after page, its **Technical tab**: Flow and Deploy order, then the
whole block of the slice's service (in a plan of several repositories, of its repository):
Structure, Database, API / schema and Behaviour, and its contract blocks. For a product PRD it takes
the page with `omni dossier get <id> before-after`, as `/omni:tech-review` does. What the tab shows
for the slice's territory is what the slice starts from: the tables and columns, the elements of the
contract, the results that change, and the sketches of its units.

A slice may still build something else: the page is written before the code. When what it builds
**departs from the Technical tab**, it records one outbox item of level medium per departure, naming
the section, what the page shows and what was built, and why. A departure is:

- **Structure:** a collaborator added or left out, a step moved into or out of the transaction, or
  the order of load, decide and write changed. A name that differs is not one, and neither is a
  private helper.
- **Database:** a table or a column created, altered or dropped that the section does not show, or
  one it shows that is not built, or built with another type or nullability.
- **API / schema:** an element added, changed, deprecated or removed that the table does not list,
  or one it lists built with another signature.
- **Behaviour:** a reader or a writer whose result changes and that the section does not name.

A section in state `na` or `gap` for the slice's service, a page of an older shape, or a PRD with no
page is read for what it holds and records nothing: the slice is built as today.

### The tech review rewrites it

`/omni:tech-review` already reads and rewrites the Technical tab. Its skill names the Structure
section among what it reads first and may change, and its record under `### Tech review` says which
unit's sketch changed.

### The page's own screen

The before/after page is a screen of this repository's library (`before-after-page`, a draft). Its
Technical tab gains the section, drawn in this PRD's page, and the draft is brought up to it.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuo-omni-loop | kit library | `structure` (a `data-section` value), heading `Structure` | `TECHNICAL_SECTIONS` ← `kit/lib/before-after/skeleton.ts:23` |
| vertuo-omni-loop | kit skill | `data-unit="<name>"` (a mark on the page) | no written convention: follows `data-contract="<kind>"` in `kit/plugin/skills/brainstorm/SKILL.md:614` |
| vertuo-omni-loop | kit skill | the badges `new`, `changed`, `removed`; the marks `add`, `del`, `ctx` | no written convention: follows the Database section's code blocks in `kit/plugin/skills/brainstorm/SKILL.md:447` |

## Decisions

- **A section, not a tab.** The reader of Structure is the reader of Database and API: one tab, one
  scroll per service.
- **The kit names no layer.** "Use case" is one repository's word. The skill asks for the unit that
  orchestrates, under the repository's own word, so the section serves a back-end in any language
  and stays `na` where there is no such layer.
- **A sketch, not a contract.** The page is written before the plan and before any code. A slice
  starts from the sketch and records a departure of shape; nothing refuses a build that departs.
- **Main method only.** One method per unit keeps a sketch readable in a minute. What a collaborator
  does inside is its row of the classes table.
- **The count is per repository** (the person's answer, 2026-12-01), not per page: four use cases in
  each of three repositories is three small reviews, not one large one.
- **Past four, a suggestion** (the person's answer, 2026-12-01). In a mega-brainstorm it is a line of
  the hand-off, not a Tech Approval request: opening Tech Approval to product PRDs is a PRD of its
  own.
- **The slice reads the whole Technical tab and records a departure** (the person's answers,
  2026-12-01: first the Structure section, then widened to the tab, "a technical part nobody reads
  makes no sense"), so that what a reviewer agreed on reaches the agent that builds it.
- **A departure is recorded for each of the four sections,** not for Structure alone: a column or a
  field built otherwise than the approved page is a decision an agent took alone, as a changed shape
  is. Taken without asking, as the most reversible reading of the widening: an item is a line to
  adopt, and the lists above keep a renamed class from raising one.
- **No cap on the number of sketches.** The page's size limit (`limits.beforeAfterMaxBytes`) is the
  bound, and the suggestion past four is the answer to a long section.
- **No new page version.** The grader names no section today, so a fourth one breaks no page already
  written; only the two `data-unit` rules are new, and they hold on a page that has the section.
- **The agent counts the marks.** No new command prints the count: the marks make it a count of
  attributes, and the grader keeps them where they belong.
- **The voice's objection** (design round): the back-end developer said a sketch written before the
  code is fluff, and that the page would lie once the code differs (`persona:B-E DEv`). Settled
  `accepted`: a changed unit's "today" is read from the code, the slice now reads the sketch and
  records where it departs, and the section says in its last line that it is a sketch.

## User stories

- As a technical reviewer, I read the main method of each use case a PRD creates or changes before
  any code exists, so I can refuse a wrong shape while it costs one edit.
- As a technical reviewer, I see which classes a change creates, changes or removes in my service,
  and what each is for.
- As the person who runs a brainstorm, I am told when one repository carries more than four use
  cases, and given the line that starts a tech review.
- As an agent building a slice, I start from what a person read on the Technical tab (the tables,
  the contract, the sketches), and I say where I left it.
- As the reader of a PRD's outbox, I see each place the built code departs from the Technical tab I
  approved, with the reason.

## Scope

In:

- `kit/lib/before-after/skeleton.ts`: the fourth section, first in the block.
- `kit/lib/before-after/grade.ts`: the two `data-unit` rules.
- `kit/templates/before-after/page.html`: the look of a sketch (its heading, its badge, its code
  block) and of the classes table, from the rules the page already has.
- The skills `brainstorm` (step 5, step 8's question, step 10's hand-off), `mega-brainstorm` (its
  page step and its hand-off), `do-work` (step 1 and the outbox item) and `tech-review`, with their
  notes under `kit/porting/`.
- `docs/guide/design.md`, where the guide lists the Technical tab's sections.
- The library screen `before-after-page` and its mockup, as a draft.
- `kit/dist/`, rebuilt.

Out:

- A Tech Approval request for a product PRD.
- A check that compares the built code with the page: the slice says where it departs, nothing
  measures it.
- A sketch of anything but the units that orchestrate (a loader's or a repository's body).
- Rewriting pages already written: a PRD in the inbox or shipped keeps its page.

## Test seams

- **The skeleton** (`kit/lib/before-after/skeleton.test.ts`): pure, text in and text out. The
  section is there, first, in state `gap`, once per service.
- **The grader** (`kit/lib/before-after/grade.test.ts`): pure. A page with the four sections filled
  passes; a filled `structure` with no `data-unit` is refused by name; a `data-unit` outside a
  `structure` section is refused; a page of version 3 with three sections per service passes as
  before.
- **The command** (`omni before-after new` through `main()` on a fixture repository): the file it
  writes holds the section.
- **The skills:** the tests under `kit/test/` that read a skill's text hold the rules a reader must
  find there: the section and its three parts, the count per repository and its two outcomes, what
  `do-work` reads of the Technical tab and when it records an item, what `tech-review` may change.
- **The bundle:** `kit/test/dist.test.ts` fails on a stale `kit/dist/`.

No test starts a browser or calls GitHub.

## Risks

- **What merging publishes:** the release workflow cuts a kit version after the merge, and every
  repository that updates its kit gets the new skeleton and skills. A page written before the update
  is untouched. Rolled back by reverting the feature PR: the next kit version writes three sections
  again, and a page that holds a Structure section still passes the older grader, which names no
  section.
- **A sketch read as a promise.** A reviewer may take the sketch for the code. The section's last
  line says what it is, and each departure reaches the outbox.
- **A wrong "today".** A changed unit's current body is read from the code by the agent; a careless
  read shows a diff that never existed. The skill says to read the file, and the tech review reads
  it again.
- **A longer page.** Several sketches per service add to the page; the size limit refuses a page
  past it, as today.
- **More outbox items.** A slice that departs often adds medium items to adopt. They are the record
  this PRD wants, and the lists of what counts keep a renamed class or column alias out of them.
- **A longer read per slice.** Each slice reads one tab of the page more; its service's block is the
  part that matters, and the page's size limit bounds it.
- **The locked laws it touches:** N-PRODUCT-15: an agent that merged into the main branch would
  ship unreviewed work to every user. Changing it needs @pierrederval or @dervalp to approve the
  pull request on GitHub. This PRD edits the `do-work` skill it governs and leaves the rule as it is.
- **The Legal entries:** none touched.
- **The business laws it touches:**
  - BL-APPROVALS-1: an approval covers exactly the files the approver read, and a later change to one voids it. Kept: a sketch rewritten by a tech review is a new version of the page, pushed as today, so an approval given before it reads drifted.
  - BL-ASK-1: an answer a person gave is never changed or reworded afterwards. Kept: a departure is a new outbox item beside the page; nobody's answer is rewritten.
  - BL-GATE-1: a check that ends without deciding says "not judged". Kept: the two grader rules refuse or pass, and a page with no Structure section is passed on what it holds, as today.

## Acceptance criteria

### AC-1 · test

```gherkin
Scenario: A new page holds a Structure section first in each service's technical block
  Given a PRD folder with no before/after page
  When omni before-after new is run for the services kit and app
  Then each service's block of the Technical tab holds the sections structure, db, api and behaviour, in that order
  And every one of them is in state gap with a FILL mark
```

### AC-2 · test

```gherkin
Scenario: A page whose four technical sections are filled passes the grader
  Given a page of version 3 whose structure section is filled and holds one data-unit
  When omni check inbox grades it
  Then it reports no violation for that page
```

### AC-3 · test

```gherkin
Scenario: A filled Structure section with no unit is refused
  Given a page of version 3 whose structure section is filled and holds no data-unit
  When omni check inbox grades it
  Then it refuses the page, naming the file, the service and the missing data-unit
```

### AC-4 · test

```gherkin
Scenario: A unit marked outside a Structure section is refused
  Given a page of version 3 with a data-unit inside its api section
  When omni check inbox grades it
  Then it refuses the page, naming the file and the unit
```

### AC-5 · test

```gherkin
Scenario: A page written before this PRD still passes
  Given a page of version 3 whose services hold only db, api and behaviour
  When omni check inbox grades it
  Then it reports no violation for the missing structure section
```

### AC-6 · test

```gherkin
Scenario: The brainstorm skill says how the section is written
  Given the brainstorm skill's text
  When a reader looks for the Structure section in step 5
  Then it finds the sketch per unit with its data-unit mark, the three badges, the classes table and the sketch line
  And it finds that no technical change now takes the four sections
```

### AC-7 · test

```gherkin
Scenario: The brainstorm skill recommends a Tech Approval past four units
  Given the brainstorm skill's text
  When a reader looks for what happens with more than four units in the repository
  Then it finds the recommended Tech Approval question for a PRD approved on the server
  And it finds the hand-off line naming /omni:tech-review for a PRD approved by pull request
```

### AC-8 · test

```gherkin
Scenario: The mega-brainstorm skill counts per repository
  Given the mega-brainstorm skill's text
  When a reader looks for the count of units
  Then it finds that the count is taken per repository
  And it finds the hand-off line written once per repository past four
```

### AC-9 · test

```gherkin
Scenario: The do-work skill reads the Technical tab and records a departure
  Given the do-work skill's text
  When a reader looks at what a slice reads before it builds
  Then it finds the Technical tab of the PRD's page: Flow, Deploy order and the whole block of the slice's service
  And it finds the medium outbox item a departure records, with what counts as one for Structure, Database, API / schema and Behaviour
  And it finds that a changed name records none
```

### AC-10 · test

```gherkin
Scenario: The tech-review skill may rewrite a sketch
  Given the tech-review skill's text
  When a reader looks at what the review reads and may change
  Then it finds the Structure section of the Technical tab
```

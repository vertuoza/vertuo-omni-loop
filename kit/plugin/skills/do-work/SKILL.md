---
name: do-work
description: Build ONE slice of a PRD to standard — grounded in the repository's own context, test-first through red-green-refactor, inside the slice's territory only, every decision taken without asking recorded as an outbox item — then ship it as a sub-PR. The job every /omni:wave subagent does; a person may also run it on one slice. Under --target, a product PRD (<key>-<n>) takes its plan through omni dossier get and its items go to the server. Triggers on "do the slice", "build s3", "/omni:do-work".
---

<!-- Ported from nimbus-brain@c4a210122:.claude/skills/nimbus-do-work/SKILL.md — changes in kit/porting/plugin--do-work.md -->

# Do work: one slice, to standard

`omni` below is `node .omni-loop/bin/omni.mjs`. Never import the kit, and never name a path, label,
branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing.

**Flow points.** A repository may hook the loop at named points (the `flow` of its config). At each
point this skill names, run `node .omni-loop/bin/omni.mjs flow show <point> --prd <n> --slice <id>`
and follow what it prints: every `before` hook, then the kit's step (or, when it prints
`kitStep: replaced`, the `replace` hook in its place), then every `after` hook. A hook is Markdown
to follow; an input it leaves as `{name}` is filled from this step. Following a hook ends on its
verdict line (`omni-hook <point>: pass`, or `omni-hook <point>: fail <why>`): write what it produced,
that line last, to a scratch file and run
`node .omni-loop/bin/omni.mjs flow verdict <point> --from <file>`. `ok` carries on; `not ok` stops the
point as a failing kit step would, and so does `flow show` exiting 1 (a hook file missing). A
`replace` swaps the act, never the guard: signing, labels, link lines, the base check, the territory
check, the preflight and `omni plan check` run whatever a hook says. With no `flow`, `flow show`
prints `hooks none` and `kitStep: run`: the step runs as written.

## Inputs

| input | example | notes |
|---|---|---|
| PRD | `7` | the PRD number |
| slice | `s5` | a row of the PRD's plan |
| feature branch | shaped like `branches.feature` | the branch the slice is cut from and its sub-PR targets |
| `--in-wave` | — | set by `/omni:wave` only. Changes three things, below: the claimed slice branch is checked out rather than cut, medium items are not adopted, and the skill stops once the sub-PR is open and returns the wave's result shape |
| `--inline` | — | set by `/omni:wave` only, when the board says `inline` (`wave.inlineBelow`): the plan is small enough for the feature PR to be the record of every slice. The slice is built on the feature branch itself, with no claim, no slice branch and no sub-PR: see **Under `--inline`**. `/omni:ultra-wave` sets it too, with `--target <name>`, for a target the board names under `inlineRepos`: see **Under `--inline --target`** |
| tier | `Tier: light · claude haiku · low` | set by `/omni:wave` in the prompt: the tier the slice's agent was started on, and its model. Absent, the slice runs on the terminal's model: see **The tier** |
| `--target <name>` | `backend-php` | set by `/omni:ultra-wave` and `/omni:ultra-yolo-fix`, in a plan repository, or for a product PRD (`mobile-12`) in any kitted checkout of its product: the slice lands in that target repository, not in this checkout. Changes where it is built, where its items go, which setup and preflight run and what the result carries: see **Under `--target <name>`** |

Given only a PRD, this is not your job: follow `/omni:yolo` (or `/omni:wave`) instead.

## Step 0

Run `node .omni-loop/bin/omni.mjs config`. If it fails, stop and say so in one line: the Omni Loop
kit is not installed in this repository. Keep the JSON; later steps read `repo.remote`,
`branches.*`, `paths.*`, `commands.*`, `acceptance.*` and `laws.source` from it.

Then read the design flag: `node .omni-loop/bin/omni.mjs config design.enabled`. Keep what it
prints. Anything but `true` (or a failure) means design craft is off here: step 4's design review
does not run, and the sub-PR has no **Design review** section. Nothing else in this skill changes.

Then, before any other step, print the briefing: `node .omni-loop/bin/omni.mjs session start`. Its
rules bind every step below. Each `omni kb show <form>` prints one form of the repository's
playbook, section by section: a section the repository left blank prints the kit default, and a
`[hole]` is a question for a person, never a reason to stop. A form adds to the steps below; it
never overrides this skill's rules.

## 1. Read before you build

1. `node .omni-loop/bin/omni.mjs prd <n>` — where the PRD lives: its plan, its spec, its outbox dir.
2. The slice's row in the plan: its **territory** (the only paths you may create or change, plus
   outbox item and account files, and the ceilings file `budgets.context.file` names, for a budget
   raise, step 5), what blocks it, its wave. Read the plan's "done when" for it.
3. The spec, in full.
4. Every file in `paths.context`, the glossary at `paths.glossary` when set, `node .omni-loop/bin/omni.mjs kb glossary`
   (the product's glossary, read where the slice's words come from: where a term is in both, the page
   wins; offline or product-less it prints its copy or one line, and you carry on with what you have),
   `node .omni-loop/bin/omni.mjs kb legal` when the slice touches personal data, keys, logs or licences,
   and — when `laws.source` is `knowledge` — only the knowledge this slice touches, never the whole folder at
   `paths.knowledge`:

   ```bash
   node .omni-loop/bin/omni.mjs kb laws --slice <n> <id>
   ```

   It prints two groups. **Applies here**: each law (one plain line, with who must approve a change
   to it), rule or invariant whose `Governs:` line matches the slice's territory, or whose domain or
   layers are a territory file's, and each decision record tagged with that domain or layer, every
   line ending with why (`governs`, `domain <d>`, `layer <l>`). **Global**: what nothing narrows,
   the product's Legal entries included. Its last line counts the locked laws of other areas it
   leaves out. A repository that maps no `layers` and no flow area to a `knowledge` folder narrows
   nothing: every locked law prints. `node .omni-loop/bin/omni.mjs knowledge <id>` prints one of
   them in full when its line is not enough. Under any `laws.source` the same command also prints
   the product's **business laws** of the slice's domains (`BL-<CODE>-<n>`, each with its Why) and
   the `product/` ones under **Global**: read them, and build to them. They are never `isLaw`, and
   a slice never edits one: a business law changes only through `/omni:knowledge-add amend <id>`,
   which a CODEOWNER approves. A proposed entry
   (one carrying a `Proposed:` line; `omni knowledge <id>` prints who proposed it and when) is read
   like any other: it describes the product. It is not a law until a person confirms it, so it
   never stops a slice (see **Exactly two ways a slice ends early**). When the slice changes a
   locked law (its text, or the test that proves it), say so in the sub-PR's **Decisions** line,
   in one plain sentence (what breaks, and who gets hurt): the feature PR stays red until one of the people the law line names
   approves it on GitHub, and no outbox item clears that.
5. `omni kb show architecture`, `omni kb show conventions` and `omni kb show setup`: where code
   may go and what may depend on what; naming, formatting and the shape of a commit; how to
   install and run the repository. They bind this slice as if written here.
6. **The design memory,** only when step 0 read the design flag as `true` and the slice builds or
   changes a screen (the plan marks it `ui: yes`, or its territory holds screens). Read
   `omni kb show design`, its `language` laws included: they bind the screens as the rest of the
   form does. Before the form's `system` prose, run `node .omni-loop/bin/omni.mjs design components`
   when the repository has a design manifest (one line per part, with its import), and
   `node .omni-loop/bin/omni.mjs design component <name>` for each part the slice uses (its variants,
   do and don't, one example): they replace that prose for the parts. When it prints that the
   repository has no design manifest, read the `system` section as before. Then run `node .omni-loop/bin/omni.mjs design screens` and read each library screen
   the slice builds or touches (its `implements` meets the territory, or the spec names it or one
   of its routes): its file, in the folder `node .omni-loop/bin/omni.mjs config design.screens`
   prints, and its mockup. Read its `reads` too, when it has one: the code behind the screen
   (engines, data, rules) it only depends on, read for context. A change there is no change to the
   screen and never trips its lock. A lock trips only when the slice's diff changes that screen's
   own `implements`: a page lists the files of a shared screen it shows (`kind: shared`, an app
   shell, notifications) in its `reads`, so a change to the shared screen alone never holds the
   page, and a change to the page never holds the shared screen. A locked screen is built as
   written: its **Regions**, **States**, **Words** and **Refusals** and its mockup are that screen's
   spec, and it is never redesigned. A draft is a starting point. A change the spec asks of a
   locked screen or law is step 3's **A change to a locked screen or law**.
7. **The slice's rules.** Before writing any code, read the first bullet under the slice's `### <id>`
   in the plan's `## Per slice: done when`. A plan made with sub-sessions puts there the ADRs and
   laws the slice must keep, as one line:
   `- rules: ADR-0012 tenant data in its schema · BR-GANTT-3 default color names`. Read each one whole
   (`node .omni-loop/bin/omni.mjs knowledge <id>`, or `kb get <id>` for one this repository does not
   hold): they bind the slice as if written here, and the sub-PR says how each was kept
   (**Rules kept**). `rules: none in this repository` names nothing to keep. No rules line (a plan
   made without sub-sessions): this step adds nothing, and the skill reads and writes as it did.
8. **The Technical tab.** The PRD's before/after page (`omni prd` lists it): its Technical tab, Flow
   and Deploy order, then the whole block of the slice's service (of its repository, in a plan of
   several): Structure, Database, API / schema, Behaviour and its contract blocks. For a product PRD
   take the page with `node .omni-loop/bin/omni.mjs dossier get <id> before-after`. What the tab shows
   for the slice's territory (tables and columns, contract elements, results that change, the
   sketches of its units) is what the slice starts from. A section `na` or `gap`, a page of an older
   shape, or no page is read for what it holds.

The slice branch is `branches.slice` filled with the feature branch's topic and the slice id.
Never work on the default branch or on the feature branch (under `--inline`, whose whole point it
is, the feature branch is where the slice is built).

- **Under `--inline`:** there is no claim and no slice branch. `git fetch <repo.remote>`, then
  `git switch --detach <repo.remote>/<feature branch>` (detached, because git refuses a branch
  another worktree holds), and build there.
- **Under `--in-wave`:** `/omni:wave` has already claimed the slice. Do not cut a fresh branch:
  fetch and check out the existing `<repo.remote>/<slice branch>`, which holds the claim commit.
  When the prompt says the branch is reused (a stale claim taken over), it holds an earlier agent's
  commits: re-verify them, as **A reused branch** says, before step 2.
- **Running alone:** claim first: follow `/omni:pr`'s **Claim** mode in full (it cuts the slice
  branch from the feature branch, makes the claim commit, pushes, opens the draft and posts the
  claimed status) before you build anything.

**Point `do-work.start`.** On the slice branch, before anything is built, run
`node .omni-loop/bin/omni.mjs flow show do-work.start --prd <n> --slice <id>` and follow it (**Flow
points**); its kit step is empty: only its hooks run.

**Heartbeat.** Under `--inline` there is no claim to keep warm: commit as you go, and push once, at
step 5. Otherwise a claim reads as stale when its branch has no commit beyond the claim and the claim
is older than `limits.claimStaleMinutes`; a stale claim can be taken by a second wave. While
building, commit and push work in progress at least every half of
`node .omni-loop/bin/omni.mjs config limits.claimStaleMinutes` minutes.

## 2. Build

- **Test-first:** read `omni kb show testing` first (the commands, where tests live, which level
  to choose, what a test must never do). Then name the testable "done" condition, write the
  failing test, watch it fail (red), make it pass (green), then refactor with the tests green.
  Characterization tests first before a risky refactor.
- **Point `do-work.test`:** every time you run the slice's tests (red, green, after a refactor),
  run `node .omni-loop/bin/omni.mjs flow show do-work.test --prd <n> --slice <id>` and follow it
  (**Flow points**). The kit's step is the test command the testing form names; a `replace` hook
  runs the tests its own way and ends on the verdict line, and `flow verdict` reads red or green
  from it. The preflight of step 5 is a guard, not this step: it runs whatever the hook says.
- **A criterion's test is titled `AC-<n>: …`** (PRD 2898). When the slice proves an acceptance
  criterion of kind `test` (the spec's `### AC-<n> · test`), its test's own title starts with
  `AC-<n>:`, the criterion's number, then what it proves: `it('AC-2: refuses a second save', …)`.
  The acceptance report reads only that start: `… (AC-2)`, or the number in a `describe`, proves
  nothing, and the feature PR's acceptance check counts the criterion unproven.
- **Keep the slice's rules.** Each rule step 1 read from the slice's rules line is kept as the code
  is written, not checked afterwards: where a test can prove it, write that test (its title says
  which rule it keeps), and note for the others the one line that says how. A rule the slice cannot
  keep is no quiet departure: see **Rules kept**.
- **Tracer bullets, not layer piles.** Prove the smallest vertical path, then widen.
- **Territory only.** A change outside the row's territory is a decision (below), not a fix you
  just make.
- **Generated files: rebuild to test, never commit.** A file the repository builds rather than
  writes is a `generated` entry of its config (`node .omni-loop/bin/omni.mjs config generated`: its
  `path`, the sources it is built `from`, its `build`). When a test needs one fresh, run its `build`
  from the repository root: that is not a change outside the territory, and no decision. Never stage
  or commit a path under a generated entry's `path`, in a work-in-progress commit or any other: the
  wave rebuilds it once after merging (step 5, item 1, drops what you rebuilt).
- **Follow local patterns;** let abstractions earn their keep. Narrow, behavioural seams; small
  ports over broad clients; one responsibility per module.
- **Reviewable commits:** one coherent change each, no unrelated formatting, each ending with the
  co-author trailer your agent adds, if it adds one (in Claude: the `Co-Authored-By` line its
  session gives), then the `omni sign trailer` line (**Signing**). Write the message to a scratch
  file and commit with `git -C <your worktree> commit -F <file>`, never a heredoc in `$( … )`: an
  agent isolated in a worktree may refuse a git command it cannot prove stays inside it.

## 3. Record the decision, keep building

When the PRD, the spec, the context files and the knowledge the slice read do not settle something:

0. **Search the product's knowledge first.** Before deciding anything the spec does not settle, search
   the product's knowledge (`search_knowledge` from the `omni-knowledge` server when the session has
   it, else `node .omni-loop/bin/omni.mjs kb search <query>`), read each entry it relies on whole
   (`get_knowledge`, else `node .omni-loop/bin/omni.mjs kb get <id>`), and cite the ids in the outbox
   item that records the decision. A one-line failure from either is carried on past, named in the
   item's `gaps`.
   **Ask nothing twice.** Then run `node .omni-loop/bin/omni.mjs item asked --prd <n> --slice <id>`
   (`<key>-<n>` for a product PRD): it lists every question this slice already raised, open or
   settled, with the answer a settled one got. When one of them asks the same thing, in whatever
   words, raise no new item: an open one is still waiting, so build as it says meanwhile; a settled
   one is answered, so build what its answer says. An answer this slice cannot build alone (drop the
   slice, change the plan) stops the slice: return `stopped`, the item's id and its answer in
   `summary`, and raise nothing.
1. **Take the most reversible option** — the one a different answer undoes for the price of a
   constant, not a migration — and carry on.
2. **Record it** with `omni item new`. Write the JSON to a scratch file (never in the repository):

   ```bash
   node .omni-loop/bin/omni.mjs item new --prd <n> --slice <id> --file <file> --json            # --in-wave, --inline
   node .omni-loop/bin/omni.mjs item new --prd <n> --slice <id> --file <file> --json --adopt    # alone
   ```

   Fields: `slug`, `wave`, `bearsOn` (a law id, a proposed entry's id, `ADR-nnnn`, or omit),
   `questionPlain`,
   `decisionPlain`, `introFun`, `punchlineFun`, `decide`, `meanwhile`, `cost`, `gaps`, `options`
   (two to four; A is what you built), and the flags `hardToRevert`, `breaksNamedLaw`,
   `needsHumanAction` (then `personSteps` instead of `options`), `principlesConflict`. The two
   plain-words fields are for a business person: one or two sentences, no path, no code, no id.
   `introFun` and `punchlineFun` are two lines for fun, written for every item you raise: the intro
   opens the question in the pull request's outbox comment, the punchline follows it. Each is one
   sentence (two short ones at most), at most 120 characters, in plain words by the same rules;
   about the question or its situation, never about a person or a team, and never mocking whoever
   answers. The kit refuses one without the other. **Never invent a rationale:** a gap you could
   not close goes in `gaps`, marked `(author)`.
   The kit picks the rank and the id; you never do. `--adopt` only acts on a medium item: it goes
   straight to the ledger. Under `--in-wave` or `--inline`, never pass it — `/omni:wave` adopts
   after the wave, so the slices do not race on the ledger.

   **Ask Jev about `hardToRevert`.** Once you have set `hardToRevert` yourself, and before you run
   `omni item new`, write the decision's state to a second scratch file (never in the repository):
   `{ "decision": <decisionPlain>, "options": [<each option, as "A. …">], "slice": "<slice id>: <its
   title>", "paths": [<the paths this slice touches>] }`. Then run:

   ```bash
   node .omni-loop/bin/omni.mjs decide outbox-risk --state-file <state file> --old <true|false> --ref "PRD <n> <slice>"
   ```

   It always exits 0. When it prints `unset`, keep your own `hardToRevert` and change nothing: the
   step is as it was. When it prints `<answer> <confidence>` (`true 0.82`), the workspace has put
   this decision On and Jev's answer counts, even against yours: set `hardToRevert` to its answer,
   and end `decide` with the line `Decided by: Jev (hardToRevert <confidence>) · agent said <yours>`.
   Jev answers `hardToRevert` only: `needsHumanAction`, `breaksNamedLaw`, `principlesConflict` and
   `bearsOn` stay yours, and the kit still picks the rank, its law floor included.
3. **Read the JSON on stdout.** Parse it: `{ outcome, rank, id, file, adopted, reason }`.
   - `outcome: "record"`, exit `0`: carry on. `adopted: true` means it went straight to the
     ledger; otherwise commit `file`.
   - `outcome: "stop"`, exit `1`: the **stop** outcome (a law it can name would break, or two
     principles pull the decision apart) — `file` names what was written, `reason` says which.
   - `outcome: "blocked"`, exit `1`: the **blocked** outcome (a human action it cannot perform) —
     `file` names what was written, `reason` says what a person must do.
   - `outcome: null`, `adopted: false`, exit `1`, after `--adopt`: the ledger refused the
     adoption (`reason` says why) — rerun without `--adopt` so the item stays an open file, name
     the refusal in your risks, and carry on.
   - Exit `2`: nothing was written or adopted, for one of two reasons. Stdout tells them apart.
     - **The JSON was refused:** not valid JSON, or a field missing, unknown or breaking its rule
       (an intro or a punchline too long or not in plain words, or one without the other). One
       line on stderr says which, naming the field, and stdout stays empty, even with `--json`:
       fix it and rerun.
     - **The rendered item was refused** by the same check `omni check outbox` runs on every open
       item (a below-floor rank, a malformed options section, a code name loose in a plain-words
       field…). With `--json`, stdout carries `outcome: null`, and `reason` names every failure:
       reword and rerun.
4. Commit the item file (or the ledger change) on the slice branch.

**A departure from the Technical tab.** The page is written before the code, so a slice may build
otherwise. Record one medium outbox item per departure, naming the section, what the page shows, what
was built and why. A departure is, for **Structure:** a collaborator added or left out, a step moved
into or out of the transaction, the order of load, decide and write changed; for **Database:** a table
or column not shown, not built, or built with another type or nullability; for **API / schema:** an
element not listed, or built with another signature; for **Behaviour:** a changed result the section
does not name. A name that differs, or a private helper, records none. A section `na` or `gap`, a page
of an older shape, or no page, records nothing: the slice is built as before.

**A change to a locked screen or law.** A screen of the library someone locked, and a law of the
design form's `language` section with a lock line, are that person's decisions. Never edit a
locked screen's body or a locked law, and never lock anything: only a person locks, through
`/omni:pixel-perfect lock`. When the spec, or the slice's own work, changes a locked screen (the
built screen departs from its mockup or its file on purpose) or builds against a locked law:

1. Build what the spec asks, inside the territory, and leave the locked file as it is.
2. Record it as above, with `hardToRevert: true` by rule, not judgement: skip the Jev step for it,
   since this item is high whatever anyone says. `questionPlain` names the screen (or the law), the
   change and who locked it (its `locked-by` and `locked-on`, or the law's lock line), so the gate
   holds until that person answers. Its options are A, the change as built, and B, the screen as
   locked, with the change undone. `decide` carries the amendment line the owner would add
   (`> Amended <date> · @<login> · "<their words>": <what changed>` for a screen,
   `#### Amended <date> · @<login> · "<their words>"` for a law), with their words left for them:
   no agent writes an amendment line, which needs its owner's words.
3. Carry on. It is no stop: the slice ends as it would have.

A change to a locked screen or law is never a stop either, and it is the one design finding that
is high: every other one is recorded at the rank it gets.

**Exactly two ways a slice ends early.**

| the slice meets | it does |
|---|---|
| the **stop** outcome — a law it can name would break, or two principles pull the decision apart | stops that slice, commits any item written, pushes, and reports the law or principles. Its siblings finish |
| the **blocked** outcome — a human action it cannot perform (a secret, a grant, a console step) | commits the human-action item, pushes, opens the sub-PR through `/omni:pr`, returns `blocked` |

Anything else is not a stop. "This might break something" is a risk: record it with
`hardToRevert` and carry on. Contradicting an ADR is proposing to supersede it: record it with
`bearsOn` set to the ADR, and carry on. Going against a **proposed** knowledge entry is never a stop
either: it is no law yet, so record it with `bearsOn` set to its id, leave `breaksNamedLaw` false,
and carry on. A design review finding is never a stop either (step 4): what the review leaves is
recorded and the slice carries on, a change to a locked screen or law included (its high item,
above).

## 4. Account for the ground you touched

**Point `do-work.review`.** This step is the kit's review of the slice: run
`node .omni-loop/bin/omni.mjs flow show do-work.review --prd <n> --slice <id>` and follow it
(**Flow points**) around what follows. A `fail` from a hook is fixed on the slice branch, then the
point runs again.

**Design review.** Only when step 0 read the design flag as `true`; off, skip to the coverage below.
It starts on its own: no one asks for it. First, the PRD's before/after page (`omni prd` lists it;
its Pixel perfect tab, or, on a page of the older two-tab shape, its Pixel perfect section):
when it says `Pixel perfect: no screen changes`, the PRD changes no screen, and the slice runs no
pixel-perfect work (no review, no mockup, no word pass): the section is the one line
`— Design review: no screen changes (Pixel perfect: no screen changes)`, and the step goes on to the
coverage below. Otherwise run
`node .omni-loop/bin/omni.mjs design touched <repo.remote>/<feature branch>`; it always exits 0.

| the slice | it does |
|---|---|
| marked `ui: yes` in the plan's done-when, or the check prints `ui: yes` | follows the review below |
| the check prints `ui: unknown` (`design.paths` is empty, or the base cannot be read) | judges from the diff whether a screen changed: yes, it follows the review; no, it skips it. Either way the section's first line says that it judged, and from what |
| the check prints `ui: no`, and the plan does not mark it | skips the review; the section is the one line `— Design review: no screen changed (ui: no)` |

The review is `/omni:pixel-perfect review`: follow that skill's step 0, then its
`reference/review.md`, as written there, never restated here. Give it the PRD and the slice id,
the slice's territory (every fix stays inside it), the base `<repo.remote>/<feature branch>`, and,
as its reference picture, the "after" screen of the PRD's before/after page (`omni prd` lists it
among the files; no page, and the step says so): on a page of the three-tab shape, the screen's
reference in the Pixel perfect tab (`2.C`, after), drawn whole at its declared width. Its fixes are this slice's code: commit them as
reviewable commits (step 2) and run the tests again at **Point `do-work.test`** before going on.

The review reads the same check's `screens:` line (the library screens the diff touches, their
status and routes): it screenshots those routes and compares a locked screen with its mockup.

**It never fails the slice, the wave or the gate.** No finding turns a check red, holds the
preflight or leaves the sub-PR draft, and a finding is never the **stop** or the **blocked**
outcome. What it did not fix (a finding left after the confirming look, a fix that would leave the
territory) becomes an outbox item through step 3, one per finding or one per screen, naming the
screen, what was found, the fix it would make and why it was left; its `gaps` carry the small ones.
When the app cannot run or be seen here, the review says so and nothing is reported as seen. A
change the review finds to a locked screen, or a fix it would make that changes one, is the high
item of step 3's **A change to a locked screen or law**, never a lock and never an edit of the
locked file. A fault the review lists under `Seen, not touched` (a part the diff did not change)
is not this slice's: it is never fixed here and never an outbox item of this slice, and it stays in
the **Design review** section, suggested as a bug of its own.

Keep its report for the sub-PR: a **Design review** section, one ✓, ✗ or — line per step, in the
shape `reference/review.md` shows, then what was fixed, one line each. The screenshots stay in a
scratch folder outside the repository, never in the territory or a commit: attach them to the
sub-PR when the session can, otherwise the screenshot line names each screen and width it saw.
Under `--target <name>` the review does not run (no target app runs here, **Under `--target
<name>`**): the section is the one line `— Design review: not run on a target slice`.

After the last code commit, grade your own diff:

```bash
node .omni-loop/bin/omni.mjs check coverage --base <repo.remote>/<feature branch> --prd <n>
```

It names every risky change (stored shape, law proof, law text, a deleted test, a shared contract,
the briefing (`briefing-text`): its form, its `points-to` file or a file a `See:` line names) that
no account covers. A law change and `briefing-text` are a person's to answer: only an item ranked
high or human-action accounts for one, never a `spec` line or a medium item. Write
`<outbox dir>/accounts/<slice>.md` (the outbox dir is the one `omni prd` printed) naming each one,
commit it, and rerun until it is quiet:

```markdown
---
prd: <n>
slice: <slice>
graded: <YYYY-MM-DD>
---

## Risky changes

- `<path>`
  <rule>
  item <item id>        ← or: spec <where the spec asks for it>
```

Exactly two account forms: `item <id>` or `spec <where>`. A path firing two rules is two entries.
Nothing risky, no file. **This run never stops you:** a change you cannot honestly account for is
left unaccounted and named in your risks — never invent an account to quiet the guard.

## 5. Ship

Read `omni kb show verification`, `omni kb show pull-requests` and
`omni kb show definition-of-done` first: what must be green before a push, what a pull request
carries here, and what done means. What they ask of a push or a hand-off is part of this step.

1. **Preflight:** first rebuild what the slice made stale. Run
   `node .omni-loop/bin/omni.mjs generated <repo.remote>/<feature branch>...HEAD`: one line per
   generated entry, `<path>: stale|fresh — <build>`, or `no generated files`. Run the build of every
   `stale` line from the repository root, so the preflight sees fresh outputs. Then run
   `commands.preflightFull`, or `commands.preflight` when it is null. Fix until green. Neither set:
   say so, and name it in the hand-off. Once it is green, drop the rebuilt outputs before anything
   is committed or pushed: for each `stale` line, `git checkout HEAD -- <path>`, then
   `git clean -fdq -- <path>`. The slice commits and pushes no generated file: the sub-PR carries
   sources only. Run the preflight and every check below in the foreground, never in the
   background, and never end a turn waiting on a background command or its notification: on a
   runner (`OMNI_UNATTENDED` set) the session ends with its turn, and what still runs in the
   background stops with it (bug 3288). A command the shell moves to the background past its time
   limit is waited on in this turn, by reading its output until it says it ended.
2. **Checks:** every command in `commands.checks`, then
   `node .omni-loop/bin/omni.mjs check all`. Fix until green.

   **A red budget.** While `budgets.context.enabled` is on, `check all` runs `check context`: red
   when something every agent session reads grew past its ceiling, or a ceiling went up with no
   person's yes. Run
   `node .omni-loop/bin/omni.mjs check context --base <repo.remote>/<feature branch> --prd <n>` to
   see what this slice grew, target by target. A target this slice did not grow (red already on the
   feature branch) is not this slice's: name it in your risks. For each target it grew:
   - **Trim first,** inside the territory: shorten what the slice added back under the ceiling
     without losing a rule (move detail into a linked file that is not measured, cut what is said
     twice), commit, run the checks again.
   - **Only when it cannot be trimmed without dropping a rule,** raise the ceiling in the ceilings
     file `budgets.context.file` names, to the measured size rounded up to the next KiB, and record
     it through step 3 with `hardToRevert: true` by rule (skip the Jev step: the item is high
     whatever anyone says), its `decide` carrying the exact line
     ``Budget raise: `<target>` to <bytes> bytes`` (the target as the check names it, the new
     ceiling in bytes), which the check matches. Commit the ceiling and the item together. The check
     stays red until a person answers the item: that red is the gate doing its job, not a failure to
     fix, and the slice ends as it would have, the item in its result.

   Never force the check green another way: never move a rule out of the agents' reach to shrink a
   target, never raise a ceiling without the item, never settle the item.
3. **Acceptance,** only when `acceptance.enabled`: a pending scenario file for this slice (its name
   ends in `acceptance.pendingSuffix`, under `acceptance.dir`) now has its steps, so `git mv` it to
   drop the suffix. Then run `acceptance.run` **twice**; a scenario that passes once has not been
   shown to pass.
4. **Push** the slice branch to `repo.remote`.
5. **Point `do-work.ready`:** run
   `node .omni-loop/bin/omni.mjs flow show do-work.ready --prd <n> --slice <id>` and follow it
   (**Flow points**) around item 6, the kit's step. A `not ok` leaves the sub-PR draft: name the
   hook and its reason in the hand-off, as a red preflight would be.
6. **Hand off to `/omni:pr`** for the sub-PR into the feature branch: it turns the claim into the
   sub-PR (title; a body that carries the `Tier:` line (**The tier**) under its summary, step 4's
   **Design review** section when the design flag is on, the **Rules kept** section (**Rules kept**)
   when the slice has a rules line, and ends with the `omni sign footer` line; the co-author trailer and the
   `omni sign trailer` line on every commit), keeps its status comment, marks it ready once the
   preflight is green, and runs its lifecycle. A sub-PR has no CI: its lifecycle
   ends at a green preflight and no conflict with the feature branch. Never merge it, never touch
   another branch.

Every hand-off line, green or stuck, names the checks that ran and the ones that did not.

## The tier

The plan advises a tier per slice (its `tier` column; `omni board <n> --json` gives each slice its
`tier`, `null` when none), and `/omni:wave` starts the slice's agent on the model and effort that
tier maps to. You do not choose or change your model: you report what you were started on, so a
later PRD can tell whether the cheaper tiers hold up.

- **Given by the wave.** The prompt carries one `Tier:` line: keep it as given.
- **No line:** you run on the terminal's model. The line is
  `Tier: <the board's tier> · inherited (inline)` run alone or under `--inline`, and
  `· inherited (not passed)` when a skill started you without one.
- **The line's shape:** `Tier: <tier> · <agent> <model> · <effort>` (the effort part only when
  set), or `Tier: <tier> · inherited (<why>)`, `<tier>` being `—` when the plan advises none.

It goes in the sub-PR's body, under its summary, and in the result as `tier`:
`{ "tier": "build", "agent": "claude", "model": "sonnet", "effort": "medium" }` (no `effort` key when
none is set), or `{ "tier": "build", "inherited": "<why>" }` (`"tier": null` when none is advised).

## Rules kept

The slice's rules line (step 1) is answered in the sub-PR's body, in a **Rules kept** section below
the **Design review** one: one line per rule the line names, in its order, saying how it was kept.

```markdown
**Rules kept**

- `<id>` <its words>: kept by the test `<its title>`
- `<id>` <its words>: <one line saying how>
- `<id>` <its words>: not kept, item `<item id>`
```

A test's title is the line to prefer; one plain sentence serves where no test can prove the rule
(a rule about wording, or a path the slice never touched). `rules: none in this repository` makes
the section the one line `— Rules kept: none in this repository`. With no rules line, the sub-PR
has no **Rules kept** section.

**A rule the slice cannot keep** is recorded through step 3 before the sub-PR opens,
with `bearsOn` set to its id and `hardToRevert: true` by rule (skip the Jev step: the item is high
whatever anyone says). Its `questionPlain` names the rule and what the slice does instead, its options are A, as
built, and B, the slice reworked to keep the rule. Its line in the section reads `not kept`, with
the item's id. A locked law the slice would break is still the **stop** outcome of step 3
(`breaksNamedLaw`), not this item: the slice stops there and the section is not written. Never
drop a rule from the section to make it read as kept.

## Under `--in-wave`

Stop once the sub-PR is open and the preflight is green (or has stayed red through
`limits.attempts` tries), and return exactly:

```json
{ "slice": "s5", "status": "done | red | stopped | blocked", "branch": "…", "prUrl": "…",
  "preflight": "green | red | none", "summary": "…", "risks": ["…"],
  "items": [{ "id": "…", "rank": "…", "file": "…" }],
  "tier": { "tier": "build", "agent": "claude", "model": "sonnet", "effort": "medium" } }
```

`tier` is **The tier**'s, whatever the status.

`red` means the preflight or checks never went green: the sub-PR is left draft and `summary` names
what fails. `stopped` carries the law or principles it would break; `blocked` carries the
human-action item.
`/omni:wave` merges sub-PRs; a subagent never merges its own.

## A reused branch

`/omni:wave` took over a stale claim whose plan row and territory still match (`omni claim check`
printed `reuse`), so the branch holds commits by an agent that is gone. Nothing is built on them
before they are re-verified, in this order, once the point `do-work.start` has run:

1. **Merge the feature branch in:** `git fetch <repo.remote>`, then
   `git merge <repo.remote>/<feature branch>`. Resolve conflicts inside the territory and commit.
2. **Run the preflight,** as step 5 item 1 runs it: the stale generated files rebuilt first and
   dropped after, then `commands.preflightFull` (or `commands.preflight`).
3. **Review the branch's diff** (`git diff <repo.remote>/<feature branch>...HEAD`) against the
   slice's done-when in the plan: each change serves it, inside the territory, test-first, and
   nothing is left half-done (a skipped test, a test with no assertion, a stub, a TODO).

Each finding (a red preflight, a conflict, a review finding) is fixed on the slice branch within
`limits.attempts` tries, or recorded as an outbox item through step 3, naming what was found and why
it was left. Commit and push the fixes. Only then go on to step 2 for what the slice still needs. The
sub-PR's body says the branch was reused and re-verified, one line per fix.

## Under `--inline`

`/omni:wave` sets it when the board's `inline` is `true` (`wave.inlineBelow`): the plan has so few
slices that its feature PR is the record of every one. The skill runs as written, with these
differences.

- **No claim, no slice branch, no sub-PR.** Step 1 builds on a detached head of
  `<repo.remote>/<feature branch>`; `/omni:pr`'s Claim mode never runs; step 5's item 6 and the point
  `do-work.ready` do not run, since there is no sub-PR to open or mark ready.
- **Push once, at step 5**, with `git push <repo.remote> HEAD:<feature branch>`, so that
  `<repo.remote>/<feature branch>` stays the slice's base through steps 4 and 5: the design check, the
  coverage grade and the generated-files check all read it so. A push the remote refuses as not a
  fast-forward: `git fetch <repo.remote>`, `git merge <repo.remote>/<feature branch>`, run the
  preflight again and push again; it counts as one attempt of `limits.attempts`.
- **The built mark.** Once the preflight and the checks are green, and before that push, make the
  slice's last commit, an empty one (`git commit --allow-empty`) when nothing is left to commit,
  titled `chore(delivery): slice <id> of PRD <n> built`. Its message ends with the trailer block:
  the line `Omni-Slice: <id>` first, then the co-author trailer your agent adds, if it adds one
  (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer` prints
  as the message's last line, with no blank line between them. That line is how `omni board` reads
  the slice as built, so it is on this commit alone, never on a work-in-progress commit.
- **A slice that does not end `done`** (`red`, `stopped`, `blocked`) makes no built mark and pushes
  nothing to the feature branch, which stays as green as the last slice left it. Everything it did
  goes to the slice branch (`branches.slice` filled with the topic and the slice id) with a plain
  `git push <repo.remote> HEAD:<slice branch>`, and no pull request is opened. `summary` says where
  the work is, and an item it wrote is on that branch.
- **The result** is `--in-wave`'s, with `branch` the feature branch and `prUrl` `null` when `done`,
  and `branch` the slice branch and `prUrl` `null` otherwise.

## Under `--inline --target <name>`

`/omni:ultra-wave` sets both when the board's `inlineRepos` names the target (`wave.inlineBelow`
counted per target): the target holds so few slices that its feature PR is the record of each.
**Under `--inline`** applies, in the target's clone and on the target's feature branch, with these
differences.

- **The mark goes to the pull request too.** A plan repository reads a target through its pull
  requests, never its commits, so the commit trailer `Omni-Slice: <id>` is not enough: this skill
  never edits the feature PR itself, and a `done` result is what makes `/omni:ultra-wave`
  add the same `Omni-Slice: <id>` line to the target's feature PR body.
- **The items stay in `<out>`,** the scratch folder, as under `--target`: `/omni:ultra-wave` relays
  them once the slice is built.
- **No plan row to tick:** the target holds no plan. The setup and the preflight that run are the
  target's own, as under `--target`.

## Under `--target <name>`

In a plan repository (its config has a `plan` section), a slice whose plan row names another
repository is built there. `<name>` is that row's `repo`: the part after the `/` of a
`plan.targets` entry's `repo`, whose whole `owner/name` is `<slug>` below. Everything above holds,
with these differences.

- **Where it is built.** The target's full clone is `<worktrees>/targets/<name>@<prd>` of the plan
  repository (`<worktrees>` is `omni config worktrees`), made by `/omni:ultra-yolo`; its remote is
  the one `git -C <clone> remote` prints. Build in a worktree of that clone, one per slice, beside
  it at `<worktrees>/targets/<name>@<prd>--<slice>`:
  `git -C <clone> fetch <clone remote>`, then
  `git -C <clone> worktree add -B <slice branch> <worktrees>/targets/<name>@<prd>--<slice> <clone remote>/<slice branch>`.
  The slice branch and the feature branch are the plan repository's `branches.slice` and
  `branches.feature`, filled with the PRD's topic, in the target as here. Under `--in-wave` the
  claim is already on the target's remote; alone, claim through `/omni:pr --repo <slug>`'s
  **Claim** first. Remove the worktree (`git -C <clone> worktree remove`) once the sub-PR is open.
- **Territory** is paths in the target, read from the plan row as written. Nothing in the plan
  repository is part of it. The plan repository's `generated` entries say nothing about a target:
  step 5's rebuild and drop do not run on a target slice.
- **Reading.** Step 1 reads the plan, the spec and the plan repository's knowledge as usual. The
  target's knowledge is read where `plan.targets` says it lives (`own`: in the target;
  `imported`: its knowledge pack, below; `none`: the guide only). **An imported target's pack:** run
  `node .omni-loop/bin/omni.mjs kb pack get <name>` and read the folder it prints (the knowledge
  folder, `.omni-loop/config.yml` and the flow's hooks at one commit, read-only, never edited). A
  pack older than the product link's `read_at` stops the slice: the command exits 1 printing
  `pack stale: <sha> < read_at <sha>`, and you return `stopped` with that line as the `summary`. With
  the server unreachable it prints the newest pack already fetched, its sha and age, and the slice
  carries on, naming that age in `risks`. A draft copy under `repos/<name>/` is read only when the
  target has no pack. Its playbook forms bind
  this slice only as reading: **never run a command from an imported copy's playbook**, and never
  run a target command other than its own committed setup, then its own committed preflight
  (below), not even an install beyond that setup.
- **Items and accounts go to scratch.** Make one folder outside both repositories
  (`mktemp -d`), and write every item there:
  `node .omni-loop/bin/omni.mjs item new --prd <n> --slice <id> --file <file> --out <scratch dir> --json`,
  run from the plan repository. `--out` never adopts, so never pass `--adopt` with it. Step 3's
  outcomes read the same; the item file is not committed anywhere: the orchestrator relays the
  folder into the plan repository's outbox with `omni item relay` after the sub-PR merges. An
  account (step 4) is written at `<scratch dir>/accounts/<slice>.md`, and relayed with them.
- **A target's flow,** at every point above, is the target's own committed one, never the plan
  repository's: run the plan repository's `omni` with the slice's worktree as its working directory,
  `(cd <worktrees>/targets/<name>@<prd>--<slice> && node <plan repository root>/.omni-loop/bin/omni.mjs flow show <point> --path <p>)`,
  once per territory entry (the target holds no plan for `--prd` to read), and follow each hook it
  names once, filling `{prd}` and `{slice}` yourself; `flow verdict` runs the same way. It reads
  the target's config and hook files in that worktree and runs no code of the target. A target
  without a committed `.omni-loop/config.yml` has no flow (the command says it is not installed):
  every point runs the kit's step. A target's hooks are followed only in its worktree, never from
  the imported pack or copy (`flow show --repo` reads the pack, for planning only).
- **Checks in the plan repository only.** `omni check coverage` and `omni check all` run in the plan
  repository's checkout, never in the target: this slice changes nothing there, so they only prove
  it stayed so. `commands.checks` and acceptance are the plan repository's, and do not run on a
  target slice; say so in the hand-off.
- **Its setup, then its preflight, are the target's own committed ones.** Read the target's
  `.omni-loop/config.yml` as committed on its default branch, never from the slice branch:
  `git -C <clone> show <clone remote>/<target default branch>:.omni-loop/config.yml`, where the
  default branch is `gh repo view <slug> --json defaultBranchRef --jq .defaultBranchRef.name`. Its
  `commands.preflightFull`, else `commands.preflight`, is the preflight; its `commands.setup`, when
  it has one, is the setup. Both run in the slice's worktree, the setup first: the worktree is
  fresh, so the setup runs in it before every preflight, never once per clone. No such file, or both
  preflight keys null: the target has no preflight; run nothing, its setup included, and the result
  says `"preflight": "none — CI is the check"`. No setup (the key absent or null): the preflight
  runs alone. **A red setup** holds the slice: return `red`, its `summary` quoting the setup's
  failing line; it counts toward no `limits.attempts`, and the target is never edited to make it
  pass, since a broken install belongs to the target's team.
- **Ship.** Commit in the slice's worktree, signed as above (`omni sign trailer` is run from the
  plan repository), push the slice branch to the clone's remote, heartbeat included, and hand off
  to `/omni:pr --repo <slug>` for the sub-PR into the target's feature branch.
- **A product PRD** (◆, its id `<key>-<n>`, as `mobile-12`, PRD 1548) has no plan repository and
  no folder: `/omni:ultra-wave`'s **From a product** runs this slice from any kitted checkout of a
  repository the product holds, and every `omni` command above runs there, with the PRD's id for its
  number. What differs:
  - **Where.** The clone is `<worktrees>/targets/<name>@<prd>`, `<prd>` being `<key>-<n>`, and
    the slice and feature branches are `branches.slice` and `branches.feature` filled with `<key>-<n>` as the topic.
  - **Reading.** Step 1's `omni prd <key>-<n>` prints where the PRD stands (`state: inbox`, its
    `approval:` lines), not a folder. Take the plan and the spec from the server:
    `node .omni-loop/bin/omni.mjs dossier get <key>-<n> plan` and `… spec`, each writing a scratch
    file and printing its path, then `sha256 <hash>`; read the slice's row from that plan. A
    `state:` other than `inbox` (`drifted`, `unreachable`) builds nothing: return `stopped`, its
    line in `summary`. `held · server unreachable · held, not failed` from `dossier get` does the
    same.
  - **Items** go to the scratch folder as above, then to the server when relayed:
    `node .omni-loop/bin/omni.mjs item new --prd <key>-<n> --slice <id> --file <file> --out <scratch dir> --json`.
    The kit checks each one as `omni check outbox` would, and refuses one exactly as above. An
    account is written as above, but the Omni page keeps none yet: the relay leaves it in the
    scratch folder, so name every risky change it covers in `risks` too.
  - **No checks in a plan repository.** `omni check coverage --prd` and `omni check all` read a
    repository's PRD only: neither runs on a product PRD's slice, and the hand-off says so.
- **The result** of `--in-wave` gains `repo` (`<name>`) and `out` (the scratch folder); each item's
  `file` is its path in that folder:

  ```json
  { "slice": "s5", "repo": "…", "status": "done | red | stopped | blocked", "branch": "…",
    "prUrl": "…", "preflight": "green | red | none — CI is the check", "summary": "…",
    "risks": ["…"], "out": "…", "items": [{ "id": "…", "rank": "…", "file": "…" }],
    "tier": { "tier": "build", "inherited": "not passed" } }
  ```

# `kit/plugin/skills/brainstorm/SKILL.md` (`/omni:brainstorm`)

Source: `.claude/skills/nimbus-brainstorming/SKILL.md` @ `nimbus-brain@c4a210122`. Its step 1
("invoke `superpowers:brainstorming` and follow it to the letter") is replaced by that skill's steps
written in (spec §2: no `superpowers:` dependency), taken from `superpowers` 6.4.1
`skills/brainstorming/SKILL.md`. Its executable policy, `phase-0-policy.mjs`, was ported earlier as
`kit/lib/policy/phase-0.mjs` (see `policy--phase-0.md`) and is reached through `omni phase0`.

## Read from config instead of hard-coded

| upstream | here |
|---|---|
| no Step 0 | `omni config`, stop in one line when it fails (spec §2.1 rule 1) |
| `docs/inbox/<prd>-<topic>.md` (the spec) | `spec.md` in the PRD's folder `<nnnn>-<topic>`, in the `inbox` folder under `paths.delivery` |
| `docs/public/inbox/<topic>.html`, `BEFORE_AFTER_MAX_BYTES` (512,000) | `before-after.html` in the same folder; `limits.beforeAfterMaxBytes` |
| `docs/superpowers/plans/<date>-<topic>.md` | `plan.md` in the same folder, written by `/omni:plan` |
| `apps/e2e/features/<area>/<behaviour>.pending.feature` | a file under `acceptance.dir` ending in `acceptance.pendingSuffix`, only when `acceptance.enabled` |
| `docs/glossary.md`, `docs/agents/bdd-acceptance.md` | `paths.glossary` when set, and `paths.context` |
| `feat/<topic>` (`fix/<topic>`), `docs/phase-0-<topic>` | `branches.feature`, `branches.phase0` |
| `.claude/worktrees/<topic>`, `…-phase-0` | `worktrees` |
| `origin`, `main` | `repo.remote`, `repo.defaultBranch` |
| `--label prd` ("create it if missing") | `labels.prd`, under `/omni:pr`'s **Labels** rules (spec §2.1 rule 5) |
| `--label pr:phase-0` ("create it if missing"), `Refs #<prd>` | `labels.phase0` under **Labels**, `prLinks.phase0` |
| `pnpm check:inbox` | `omni check inbox` |
| `pnpm check:phase-0 <prd>` (`scripts/check-phase-0.mjs`) | `omni phase0 <n>`, run after the phase-0 commit (it grades `<base>...HEAD`) |
| `nimbus-plan`, `nimbus-pull-request` | `/omni:plan`, `/omni:pr` |
| `/nimbus-deliver #<n>` or `/nimbus-yolo #<n>` | `/omni:yolo <n>` only |

## Dropped

- **`/nimbus-deliver` as a hand-off:** out of scope (spec §4); the last line is `/omni:yolo <n>`.
- **The `plan:` front-matter field** and upstream's step 6.1 (fill `plan:` and commit): the kit's
  inbox guard refuses a `plan` field by name; the plan is always the sibling `plan.md`.
- **The `## Delivery` spec section:** the plan beside the spec and the Handoff carry it; PRD 7's own
  spec has none.
- **`pnpm check:feature-glossary`:** the kit has no such guard. "Every noun and verb exists in
  `paths.glossary`" stays as prose.
- **`scripts/acceptance-scope.mjs`, issue #217, PRD #985, the VitePress `/docs` route, the worked
  example `inbox-and-planner.html`:** upstream history and repository literals. The claude.ai
  artifact warning keeps its reason without the PRD number.
- **superpowers' Visual Companion:** it runs a script shipped inside the superpowers plugin, which
  this plugin does not carry. The before/after page is the visual output here.
- **superpowers' "write the design doc to `docs/superpowers/specs/…`" and "invoke writing-plans":**
  the spec is the PRD's `spec.md` and the plan step is `/omni:plan`.
- **superpowers' bounded path "implement, no plan document":** a brainstorm here writes no code; a
  bounded idea still becomes a (short) PRD, as upstream's Scaling already had it.
- **superpowers' checklist-as-tasks and the process-flow graph:** the numbered steps are the flow.

## Changed

- **Order:** upstream cut the branch and committed the page and scenarios first, then created the
  issue, then wrote the spec. The page now lives inside a folder named after the PRD number, so the
  issue comes first (step 2), then the branch, then every file.
- **The before/after page is always written** (item s11-01). Upstream wrote none for a change with
  nothing to show; `omni phase0` requires one, so that case writes a short today-beside-after page.
  Scaling's "bounded skips the page" goes with it.
- **`/omni:plan` reuses the feature worktree** (item s11-02): its step 2 would otherwise try to add
  a second worktree on a branch this skill already checked out.
- **The phase-0 PR follows `/omni:pr`'s lifecycle** (item s11-03), as `/omni:pr` already states,
  instead of upstream's "open it (not draft) and stop". A person still merges it.
- **Phase-0 files are taken from `<remote>/<feature branch>`,** not the local branch name: this
  skill's feature branch is checked out in another worktree.
- **The phase-0 check runs after the commit,** because `omni phase0` grades the committed range.
- **The pointer issue body:** paths inside the PRD folder, a `Scenarios:` line only when
  `acceptance.enabled`, and no `#` before the PRD number in commands.
- **`areas`** (new in the kit's inbox format) is described as optional, only when a knowledge
  folder exists.
- **Guardrails section added:** nothing built before approval, one idea one PRD, and spec §2.1
  rule 5 in one line.
- **Step 0's stop line** says "not installed" (PRD 45, and PRD 68 for the config error): `/omni:invade`
  (PRD 45's form-filling skill, renamed by PRD 68) now names filling the forms, and a failing
  `omni config` means `omni init` has not run.
- **The playbook forms** (PRD 45, the spec's wiring table), each read through `omni kb show`:
  step 0 prints the `briefing` before any other step (acceptance criterion 9), and says how to read
  a form: a blank section is the kit default, a `[hole]` never stops the skill (decision 7), and a
  form adds to its steps without overriding its rules (item s6-02). The spec step (4) reads
  `testing` for **Test seams** and **Acceptance criteria**, and `releasing` for **Risks**: what a
  merge would publish, and how that is rolled back. Upstream's `docs/agents/bdd-acceptance.md`
  stays dropped; `decisions` and `glossary`, which the before/after page lists beside brainstorm,
  are not wired: the spec's table does not name them, and `paths.glossary` is still read.
- **The hand-off ends with a plain "What is next?"** (PRD 292): after its report, step 10 shows the
  PRD's folder as a tree, where the PRD is on the loop's six stages (idea, PRD, inbox, outbox,
  shipped, retro; "you are here" under PRD, the phase-0 merge under inbox), then **What is next?**
  in three steps (review the phase-0 PR, with the dossier link only when one was printed; merge it;
  `/clear` or a new terminal, then run), and `/omni:yolo <n>` stays alone on the last line. Step 2's
  Handoff reads ``Next command: `/omni:yolo <n>`, once the phase-0 PR is merged``. A block in
  `kit/test/plugin.test.mjs` asserts both on the live skill.

## Written in from superpowers brainstorming

- Establish shared understanding: discover intent, write back your understanding, carry it into
  the design.
- The three paths (spike, bounded, architectural), announced before the first question; heavier in
  doubt; the one-way ratchet; decompose an idea holding several subsystems.
- One question per message, multiple choice when possible; two or three approaches, recommended
  first; the design in sections, approval after each; design for isolation; YAGNI.
- The hard gate: a reply approves only the stage it was shown.
- Spec self-review (placeholders, consistency, scope, ambiguity) and the user review of the
  written spec before planning, for the architectural path.

## PRD #99, slice s2 — the skill signs the loop's work

Not a re-port: upstream's skill signs nothing. A kit-local change to the prose, which the bundle
does not carry. PRD #99 makes OmniMan (the `signature` config section, slice s1) a co-author of every
commit the loop makes and the signer of every pull request and issue it opens.

- **Signing,** a paragraph under the `omni` line: every commit the skill makes ends with the
  session's co-author trailer, then the line `omni sign trailer` prints, as the message's last line
  with no blank line between them, so both stay in the trailer block. Every pull request or issue it
  opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
  the session's own attribution lines, and a body it rewrites keeps that line. Comments are never
  signed. A command that prints nothing (`signature: null`) means signing is off: the skill adds
  nothing and runs unchanged. No skill spells the signer's name or address.
- **The PRD issue:** its pointer body ends with the footer line (step 2), which the body's
  template now shows.
- **The commits:** `docs(prd): <topic>` (step 7) and `docs(phase-0): <topic>` (step 9) carry the
  trailer line.
- **The phase-0 PR:** its body ends with the footer line, after Reviewer focus (step 9).
- **The phase-0 check** now also refuses a commit without the trailer (slice s1, see
  `policy--phase-0.md`), so step 9 says why the phase-0 commit is signed, and its `not ok` names
  the unsigned commit beside a missing file and a source file that slipped in.

### Tests

`kit/test/plugin.test.mjs` gained one rule, run on the live skills and on fixtures built to break
it: a SKILL.md that asks for the co-author trailer names `omni sign trailer`, and one that opens a
pull request or an issue (`gh pr create`, `gh issue create`, or "open(s) the/a … PR, pull request
or issue" in prose), or rewrites its body (`gh pr edit … --body-file`), names `omni sign footer`.
A skill that only comments is held to nothing. The existing rule that every `omni` command a
SKILL.md names exists now covers `sign`.

### Gate (this update)

`pnpm vitest run kit/test/plugin.test.mjs kit/test/no-literals.test.mjs` and `pnpm test`, green.

## PRD #216, slice s5 — the brainstorm follows the dossier skills

Not a re-port: upstream's skill keeps its artifacts in the repository only. A kit-local change to
the prose, which the bundle does not carry. PRD #216 keeps every PRD's spec, plan and before/after
page on the Omni page as a **dossier**, every version of each, through `omni dossier` (slice s1),
which two small skills wrap: `/omni:dossier-open` (`omni dossier open`) and `/omni:dossier-push`
(`omni dossier push`). Each reports every exit code as the command prints it, and neither stops the
skill that runs it.

- **Step 0** follows `/omni:dossier-open` with one line of the idea, after the briefing and before
  the first question: a draft dossier, linked to the Claude session, whose link it prints as
  "follow along at …". Whatever it prints, the brainstorm carries on to step 1.
- **Step 1's spike** notes that its dossier stays a draft, which the person who opened it may delete
  on the Omni page: a spike still ends with no issue, no folder, no plan and no PR.
- **Step 7** follows `/omni:dossier-push <n>` from the feature worktree, after its push: the draft
  becomes PRD n's dossier, and the spec and the before/after page go up as its first versions.
- **Step 8** says that `/omni:plan` sends `plan.md` through `/omni:dossier-push` itself, between its
  push and the draft feature PR (see `plugin--plan.md`); the brainstorm adds no push of its own.
- **Step 9** follows `/omni:dossier-push <n>` from the phase-0 worktree, after the phase-0 push: a
  file that changed becomes a new version, an unchanged one adds nothing. Item 4 ("push, then open
  it") is split in two, so the push and the dossier come before the phase-0 PR opens
  (item 5), and the PR's own lifecycle does not hold the dossier back.
- **Unchanged:** step 5's rule that the before/after page is never a claude.ai artifact. The dossier
  shows that same file, sandboxed, to the workspace; the file in the repository stays the one a
  person reviews in the phase-0 PR.

### Tests

`kit/test/plugin.test.mjs` gained a block on the live skills: each dossier skill parses, names only
`omni dossier` (the one verb it wraps), and has a row for exits `0`, `1` and `2`; the brainstorm names
`/omni:dossier-open` in step 0 after `kb show briefing`, and `/omni:dossier-push` in step 7 after
`git push -u` and in step 9 after the phase-0 push. The existing rules (every `omni` command a
SKILL.md names exists, signing) cover the two new skills, which make no commit and open nothing.

### Gate (this update)

`pnpm vitest run kit/test/plugin.test.mjs kit/test/no-literals.test.mjs kit/test/no-game-words.test.mjs`
and `pnpm test`, green.

## PRD #1299, slice s7 — a PRD born on the server

- **Step 0** gains **Where its phase 0 is approved**: the repository's phase-0 flag, kept on the
  Omni page (`GET /api/repositories/phase0`), is read once. `server` makes the PRD ◆ (born on the
  server); `pr` makes it ◇ and the brainstorm runs as it always has. A flag that cannot be read
  (no `omni` command reads it in this kit yet, no Omni page, no sign-in, no answer, a refusal) is
  `pr`, said in one line. Until the kit has such a command, every brainstorm is ◇ (outbox item
  `s7-01-brainstorm-cannot-read-the-flag`).
- **Step 2:** a ◆ PRD's issue says `/omni:yolo <n>` waits for its approval on its page, not for a
  phase-0 merge. The template's own line is unchanged.
- **Step 4** writes `phase0: server` in a ◆ spec's front matter, the one value `omni check inbox`
  accepts; a ◇ spec leaves it out.
- **Step 7:** for a ◆ PRD, `omni prd` reads `birthplace: server` and a `state:` other than `inbox`
  before the approval, which is expected; the first dossier push is what records the dossier's
  birthplace on the server.
- **Step 8:** `/omni:plan` plans a ◆ PRD while it waits for approval.
- **Step 9:** a ◆ PRD opens no phase-0 PR and runs no `omni phase0`; its page is where it is
  reviewed and approved.
- **Step 10:** a ◆ hand-off links the PRD's page, says "approve it there, then `/omni:yolo <n>`",
  and its **Where it is** block marks approval, not a merge, as the move into the inbox.
- **Rework** item 6 opens no PR for a ◆ PRD: its new versions drift the approval until a member
  approves again. **Guardrails:** never approve a ◆ PRD, never change a birthplace.

### Tests

No test changed: the existing rules on the skill (every `omni` command it names exists, signing,
the hand-off's blocks, step 2's issue template, the dossier pushes after `git push -u`) still hold.

### Gate (this update)

`pnpm vitest run kit/test/` and `pnpm test`, green but `kit/test/dist.test.ts`, which reads only the
kit's sources and none of the skills.

## PRD #1322, slice s8 — the approval handshake

- **Intro** and **Step 10:** a ◆ PRD's hand-off names `omni wait approval <n>` beside the page link:
  `/omni:yolo <n>` runs it, asks the product's approvers by phone and email, and starts wave 1 the
  moment one approves. The Next command line says so in place of "once it is approved on its PRD
  page", and the **What is next?** block no longer tells the person to wait before running it.

### Gate (this update)

`pnpm vitest run kit/test/` and `pnpm test`, green.

## PRD #1369, slice s5 — the before/after reads the design form

- **Step 0** reads the design flag once, `omni config design.enabled`, after the birthplace and
  before `--concept`, so **Rework** sees it too. Anything but `true`: nothing below changes.
- **Step 5:** with the flag on, a change with a screen draws its "after" from the product's tokens
  and components as `omni kb show design` names them in its `system` section; what its
  `deliberate` section says the product does on purpose holds over any rule of craft, and a
  `[hole]` is filled from what the "today" screen already uses, never invented, and said under the
  mockup. The form, its slots and the craft floor are `/omni:pixel-perfect`'s and the form's own:
  the skill points at them and restates none.

### Tests

`kit/test/plugin.test.ts`: step 0 reads the flag before step 5, and step 5 reads
`omni kb show design` and builds the "after" from the form's tokens and components.

### Gate (this update)

`pnpm vitest run kit/test/` and `pnpm test`, green.

## PRD #1407, slice s7 — the before/after feeds the design memory

- **Step 0:** the design flag read once also turns the design memory on or off. Off, nothing below
  runs: no library read, no mark, no word pass, no draft screen.
- **Step 5:** with the flag on, the form's `language` laws are read with the rest of it, and
  `omni design screens` lists the library: a locked screen is drawn as written, and a change the
  design makes to it is named in the spec's **Decisions** with who locked it, for the slice that
  builds it to raise as the high item (`/omni:do-work`'s **A change to a locked screen or law**).
  Every screen of the page carries `data-screen` and its primary action `data-primary`, and
  `omni design words` runs over the page before anyone sees it; a finding is fixed in the "after",
  never silenced, and one on "today" is said under it. Each screen the "after" draws is written to
  the library as `status: draft`, with its mockup and a **Source** line naming the PRD; a draft
  already there is brought up to it, and a locked one is never edited. With `--concept`, the drafts
  `/omni:think-big` wrote are the starting point. No skill but `/omni:pixel-perfect lock` locks.
- **Step 7** runs `omni check design` before the commit, and the drafts go in the same commit as
  the folder; **step 9** carries them into the phase-0 PR, documents under the knowledge folder.
  **Rework** writes them the same way.

### Tests

`kit/test/plugin.test.ts`: the flag, the library read, the marks, the word pass before the page is
shown, the draft screens with their mockup and source, and the guardrail that nothing is locked.
`kit/test/brainstorm-concept.test.ts`: step 5's `--concept` paragraph starts from think-big's
drafts.

### Gate (this update)

`pnpm vitest run kit/test/` and `pnpm test`, green.

## PRD #1550, slice s4 — marked screens and the two lists

- **Step 5's marks:** the page's own explanation (its title, the PRD line, the captions) sits
  outside every marked screen, since the word pass now reads only marked screens and skips a page
  with none.
- **Step 5's draft screens** gain `reads`, and the rule that splits the two lists: a file whose
  change can change what a person sees on this screen goes in `implements`; a file the screen only
  depends on goes in `reads`. Never a whole folder in `implements`.

### Tests

`kit/test/design-skills.test.ts`.

## PRD #1584, slice s3 — two parts, and shared screens

- **Step 5**, with the design flag on, writes the before/after in two parts: **Functional** (what
  the change does, today beside after), then **Pixel perfect** (the marked screens and a
  `screens:` line naming the library screens), or the one line `Pixel perfect: no screen changes`
  for a PRD that changes no screen. Design off, the page is written as before.
- **Step 5's draft screens** carry `kind`, and the rule that splits the two lists is stated in its
  four lines; shared structure is drafted once, as a `kind: shared` screen.

### Tests

`kit/test/design-skills.test.ts`.

## PRD 1990, slice s7 — the sync status at step 0

Step 0 gains one sentence after the briefing: a sync status other than 🟢 in the output's `sync`
block is said to the person in one line, with its fix, and the run carries on. The sentence names
no new `omni` command or guard, so `kit/test/skill-steps.snapshot.json` is unchanged. The same
sentence is in `/omni:yolo`'s step 0, `/omni:mega-brainstorm`'s step 3 and `/omni:ultra-yolo`'s step 3.

## PRD 2049, slice s2 — the conventions at step 1 and the spec's `## Conventions`

Step 1 gains a paragraph before the shared understanding: `omni conventions` prints the index of the
files where the repository writes its conventions, and the pages the design bears on are read before
the design is shown. Step 4's spec gains a `## Conventions` section after `## Solution`: a table
`| repo | layer | name | source |` with a source per name, `no written convention: follows <file>`,
`No name chosen.`, and a question to the person when two conventions coexist. The new command is one
verb, so `kit/test/skill-steps.snapshot.json` gains `conventions` for this skill; no step is lost.
The rules are read by `kit/test/conventions-skills.test.ts`.

## Standalone — the contract blocks at step 5

Step 5's kinds gain **The contract blocks**: where the repository asks every slice to declare its
contract, the Functional part carries one block per kind the spec commits the repository to, today
beside after, headed `Contract: <kind> — <repository>` and marked `data-contract="<kind>"`, beside the
screens and never below them. The kinds come from the spec (**Solution** in one repository, the
`Contract:` line of each `## Repositories` paragraph in a plan repository), since the plan is written
after the page; `/omni:plan` step 4 adds a block the plan declares and the page lacks, or stops with
`needs clarification`, and `omni plan check` refuses a declared kind with no block, naming the slice
and the kind (`kit/lib/inbox/plan-grade.ts`). The bullet names `omni plan check`, which the skill
already named, so `kit/test/skill-steps.snapshot.json` is unchanged.

## Standalone — the phase-0 PR body opens with the PRD's page

Step 9's body opens with the PRD's page, the link `omni dossier link <n>` prints when it prints one
(exit 0), on a line of its own before `prLinks.phase0`; any other answer leaves the line out, as step
10's hand-off already does for its bracketed line. `/omni:mega-brainstorm` step 9 and `/omni:pr`'s
body shapes say the same, and a body rewrite keeps the line. The kit builds no phase-0 body and
`omni phase0` reads none, so no kit code changes; `kit/test/plugin.test.ts` pins the order. The step
names `omni dossier link`, which the skill already named, so the snapshot is unchanged.

## PRD 2251, slice s4 — the runner line in What is next?

Not a re-port. Step 10 gains, above the command in each of its two **What is next?** blocks, the line
"To build it on a runner instead: `/omni:yolo-runner <n>`."; the command stays the last line,
`/omni:yolo <n>`. Tested in `kit/test/plugin.test.ts`, `/omni:yolo-runner and the hand-offs that name it`.

## PRD 2299, slice s3 — the product's glossary and legal entries

Not a re-port: kit-local prose. The words of step 4 and step 6 (**Words first**) read `omni kb
glossary`, the page winning over `paths.glossary` on a shared term. **Risks** names each Legal entry
the design touches, from `omni kb legal`, as it names locked laws. Tested in
`kit/test/plugin.test.ts`, "the skills read the product knowledge (PRD 2299)".

## PRD 2608, slice s6 — the Tech Approval question

Not a re-port: kit-local prose. Step 8 gains **The Tech Approval question**, asked last, after the plan
is pushed, only under `phase 0: server`; step 10's ◆ hand-off names who the PRD waits on and
`/omni:tech-review <n>` when it was requested. The proof and e2e questions stay in step 1. Tested in
`kit/test/brainstorm-tech-approval.test.ts`.

## PRD 2850, slice s4 — three tabs, whole numbered screens, the first look

Not a re-port: kit-local prose. Step 5 writes the page of version 3, which `omni before-after new`
now writes (slice s1) and `omni check inbox` grades by nine rules (slice s2):

- **Three tabs** in place of two: Functional, Technical, Pixel perfect. The Pixel perfect section is
  one for the page, in its own tab, never one per service; "Functional & design" is now "Functional".
- **Whole screens** at the width each declares, inside the shared screens the library lists, from the
  library mockup; the agent writes only the marked screens, each with its markup in a `<template>`
  child, since the template builds the frames, captions, scaling, index and count. The screens' one
  stylesheet is written once; fonts sit in the page's own `<style>`.
- **The marks and the references:** `data-ref`, `data-when` and `data-viewport` beside `data-screen`
  and `data-primary`; a reference is fixed once written and never renumbered, a new state takes the
  next free letter. The word pass reads the words inside a screen's template (slice s3).
- **The first look** (new, after the grader and before the commit): with a tool that publishes a page
  privately to its person (in Claude: the Artifact tool), attended, and a graded page, one page and
  one link, **Iterate** or **Carry on**, the read-back, the grader run again on the export, the link
  stored nowhere. Otherwise the step is skipped in silence.
- **"Never publish it as a claude.ai artifact"** becomes "never publish it as the copy others
  read": the earlier note ("Unchanged: step 5's rule that the page is never a claude.ai artifact",
  PRD #216 above) no longer holds.
- **Rework** keeps a version 2 page, or one with no meta, in its shape unless the person asks for the
  new one, and shows the page first either way.

### Tests

`kit/test/before-after-skills.test.ts`, `kit/test/design-skills.test.ts`; the skill stays neutral to
the agent (`kit/test/agent-neutral.test.ts`, unchanged).

### Acceptance criteria as scenarios (PRD 2898)

Step 4's **Acceptance criteria as scenarios** bullet has the spec's criteria written as
`### AC-<n> · <kind>` scenarios, the kind from `acceptance.kind`; `omni check inbox` grades them
(`kit/lib/inbox/check-inbox.ts`, through `kit/lib/ready/criteria.ts`). Guard:
`kit/test/brainstorm-acceptance-format.test.ts`.

## PRD 3447, slice s5 — the Structure section and the count past four

- **Step 5** gains the **Structure** section, first in each service's technical block: the unit that
  orchestrates under the repository's own word, one sketch per unit marked `data-unit` with the
  badges `new`, `changed`, `removed` (a changed unit read from the code, lines marked `add`, `del`,
  `ctx`), the classes table `class · change · role · what it does`, and the line
  `Sketch: each slice settles its exact names.` A service with no such layer is `na`;
  `<service>: no technical change` now takes the four sections `na`.
- **The count** is per repository (distinct `data-unit` names, `removed` left out). Past four, step 8's
  Tech Approval question is recommended with the count (server), and step 10's hand-off gains one
  `/omni:tech-review` line per repository (pull request, product PRD, or `OMNI_UNATTENDED`).
- Guard: `kit/test/structure-brainstorm.test.ts`; `kit/test/before-after-skills.test.ts` unchanged.

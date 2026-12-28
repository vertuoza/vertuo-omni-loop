# `kit/plugin/skills/bug-fix/SKILL.md` (`/omni:bug-fix`)

Source: `.claude/skills/nimbus-fix-bug/SKILL.md` @ `nimbus-brain@47a1a194a` (its last change on
origin/main when PRD 556 was built). Shaped like `/omni:visual-fix` (PRD 541): frontmatter,
**Signing**, the input table, Step 0, the boundary and its stop, numbered steps, the hand-off and
**Never**. The flow, the boundary, the five stop rules, the triage comment, the record and the PR's
Bug section are PRD 556's spec, carried whole.

## Read from config instead of hard-coded

| upstream | here |
|---|---|
| no Step 0 (`gh auth status` only) | `omni config`, stop in one line when it fails; `omni kb show briefing`, `bug-fixing`, `testing` |
| `origin`, `main` | `repo.remote`, `repo.defaultBranch` |
| `fix/<n>-<slug>`, `.claude/worktrees/fix-<n>` | `branches.fix` with `{topic}` = `<n>-<slug>`, under `worktrees` |
| `gh label create risk:<level> … --force`, `regression` | `labels.riskCritical`, `labels.riskHigh`, `labels.riskMedium`, `labels.riskLow`, `labels.regression`, created by `omni init`, and by the skill only under `/omni:pr`'s **Labels** rules (`labels.autoCreate`) |
| an issue labelled `bug` | `labels.bug`; the skill opens the issue itself from a description |
| `<!-- nimbus-fix-bug:triage -->` | `<!-- omni-bug:triage -->` |
| `docs/glossary.md` | `paths.glossary`, else `paths.knowledge` and `paths.context` |
| `apps/e2e/features/<domain>/<behaviour>.feature`, the bddgen/Playwright run, `E2E_*` variables | an acceptance scenario under `acceptance.dir`, run by `acceptance.run`, when `acceptance.enabled`; otherwise a test at the level `omni kb show testing` picks |
| `pnpm mutation:changed` | `commands.mutation`, `Mutation: not set here` when null |
| `pnpm quality:preflight` | `commands.preflight` |
| three attempts | `limits.attempts` |
| `nimbus-do-work`, `nimbus-pull-request` | the steps themselves, and `/omni:pr` |

## Dropped

- **The surfaces:** the browser harness, the API acceptance worlds, QA and the preview, the
  acceptance gate's comment (red on QA, green on the preview), the advisor rule, handles and
  locators, the feature-glossary, feature-tags and test-handles guards, the Gherkin shape and its
  tags. The kit knows no harness; `acceptance.*` is the only one it names.
- **Stop rule 4, "green on QA in the gate":** there is no gate here. Upstream's rules 3 and 4
  collapse into rule 3 (the reproduction passes before the fix).
- **ADR 0062, ADR 0063, `docs/agents/*` pages, the model tiers and "pair with":** upstream history
  and upstream pages; the playbook forms take their place.

## Changed

- **The input** takes a description as well as an issue: from a description the skill opens its
  own `Bug: <line>` issue, signed. An issue URL must name `repo.slug`.
- **Stop rule 4 is the boundary** (a product decision not settled, `risk.storedShape` or
  `risk.sharedContract`, a new screen, route or API), with the `/omni:brainstorm` line, as
  `/omni:visual-fix`'s stop.
- **Stop rule 5** leaves the PR draft labelled `labels.needsFix`, and comments on the issue.
- **Red that cannot run here** first runs the repository's documented one-file command (a missing
  browser installed through its own Playwright), then says `Red not proven here — <why>; CI is the
  proof`, the why naming the harness that is missing, and carries on (#3402).
- **The record,** `<paths.delivery>/bugs/<nnnn>-<slug>/bug.md`, and its proof, `omni bug <n>`, are
  new; the Bug section gains a **Record:** line.
- **The triage comment** gains a `Kind:` line, and names `Reproduction:` instead of `Scenario:`.

## Added

- **The proof** (PRD 1972): step 7 and step 8 keep the reproduction's output in `red.txt` and
  `green.txt` (a component bug also films its story to `before.webm` and `after.webm`), and step 12
  runs `omni bug film` then `omni proof push --kind bug` before the PR, whose body gains `## Proof`
  right after **What was wrong**. A GIF not made opens the PR as a draft with
  `GIF not produced - <reason>`. Its tests are `kit/test/bug-fix-proof.test.ts`.
- **The proof, guarded** (PRD 2100): step 12 writes the PR's body to a file and runs
  `omni bug <n> --body-file <file>` until `ok` before `/omni:pr` opens the PR with that same file; a
  pinned omni that prints `unknown flag --body-file` gets `omni bug <n>` without it. Clips that fail
  (`ffmpeg not found` included) fall back to the text GIF of `red.txt` and `green.txt`, with
  `Storybook not filmed - <reason>`, so the reason table has no `ffmpeg not found` row; a component
  bug's `## Proof` gains the `Clips: [before](<link>) · [after](<link>)` line, the links being what
  `omni proof push --kind bug` prints after the GIF's.
- **Stop rule 3 names the fix** (PRD 2100): when the reproduction passes before any fix, step 7 finds
  the merged pull request that fixed the bug and the issue comment says `Fixed by #<n>` (or
  `Fixed by <PR URL>`) only for a candidate proven red at its merge's first parent and green at its
  merge, `Maybe: #<n>` lines otherwise, and the skill never closes the issue. `/omni:mega-bug-fix`
  writes the same comment in the plan repository.

- **The external reference** (PRD 2648): when `pr.ref` is set, the triage comment gains
  `- **Ref:** <ref | none | unreadable (gh)>` from `omni ref <n> --title … --json`; step 7 opens the
  draft with `--issue <n>` so `/omni:pr`'s `pr.open` titles it. Its test is `kit/test/bug-fix-ref.test.ts`.
- **Signing**, as every kit skill: the issue and the PR end with `omni sign footer`, every commit
  with `omni sign trailer`.
- The hand-off: "Review the PR and merge it if it is right." **A person merges.**
- **The fix's page** (PRD 627): after the push, the skill follows `/omni:dossier-push <n> --kind bug`
  and the hand-off prints the page's link beside the PR.
- **`briefing-text`** (PRD 1793): **A change to a law**'s rule table gains the row for a change to
  the briefing's files, raised as a change to a rule is; its test is
  `kit/test/briefing-text-skills.test.ts`.
- **The smoke level** (PRD 2275): a passing reproduction has a third reading, this level cannot see
  it, and step 7 moves up to `setup` then `commands.smoke`; stop rule 7 stops with no runnable smoke
  (rule 6 is PRD 2255's `--answers` stop); stops 3, 4 and 7 keep the reproduction on a pushed branch; a `critical` stop opens its comment with
  `> [!CAUTION]`; step 9's guard is the smoke run by CI; the record's **Reproduction** names its
  **Level**. Its tests are `kit/test/bug-fix-smoke.test.ts`.
- **The triage at once, and production read against releases** (PRD 2275): step 3 posts the triage
  with **Reproduction** and **Branch** `pending`, steps 5 and 7 edit those lines in place by the
  marker, a `Production:` line gives the deployed version and the first occurrence in UTC matched
  against releases and deployments, and a release range is regression evidence.
- **The product's glossary for the reproduction's words** (PRD 2299, slice s3): step 6 reads
  `omni kb glossary` for the nouns and verbs; the page wins over `paths.glossary` on a shared term.
  Tested in `kit/test/plugin.test.ts`, "the skills read the product knowledge (PRD 2299)".
- **Level C is not skipped** (after PRD 2578): step 7 never commits the fix before the draft pull
  request exists on the reproduction alone, and step 8 opens on that gate; step 12's level C is
  reached whenever `red.txt` and `green.txt` exist, whatever the kind of bug, its `Proved on` wording
  (`reproduction test only`) never being its reason. `omni bug <n>` refuses a `GIF not produced`
  line whose B reason is not a line `omni bug ci` prints, or whose C reason is not `red not proven
  here`, an old pinned omni, or the line `omni bug film` or `omni proof push` exits 1 with
  (`kit/lib/bug/proof-body.ts`). Its tests are `kit/lib/bug/proof-body.test.ts` and
  `kit/test/bug-fix-proof.test.ts`.
- **`--base <branch>`** (PRD 2980, slice s3): the fix branch is cut from the given branch and the PR
  targets it (`<base>`, **The base**), in place of `repo.defaultBranch`; with no `--base`, nothing
  changes. `/omni:repair` uses it to fix into a mission's branch. Its test is
  `kit/test/repair-skill.test.ts`.
- **The preflight on the reproduction** (#3449): step 7 runs the formatter and `commands.preflight` on
  the reproduction before its commit and the draft, and again after any amend of that commit; a
  preflight failure that is not about the reproduction's files never blocks it, and the PR's
  **Verified** section says which command ran and why. Every preflight run writes its whole output once
  to `preflight-<k>.txt` in the run folder, read there, and runs again only after a change. Its tests
  are `kit/test/bug-fix-proof.test.ts`.
- **The proof in the status comment** (#3519): step 7 opens the draft with `labels.inProgress` and the
  status comment (`- proof: pending`) from the moment it is opened, and step 12 rewrites the status
  comment's `- proof:` line after each level of the ladder, so a body rewrite never erases why a level
  failed. Its tests are `kit/test/bug-fix-proof.test.ts`.
- **A hook this machine cannot run** (#3523): stop rule 8. A git hook that refuses a commit or a push
  because the machine cannot run its check (a tool missing or at another version, a registry that
  refuses it) stops the fix. The skill never passes the hook's escape hatch on its own. On a runner it
  asks the person on the job (`Check on the runner`: `Push without this check` or `Runner fixed, run
  the check`, with no `Design it first`) and ends `Outcome: need-human`, or `Outcome: blocked` when no
  one was asked. The `--answers` job goes on from the step that stopped, on what the remote holds, and
  passes the escape hatch only once, on that answer, saying so in the PR body. Its tests are
  `kit/test/bug-fix-hook-cannot-run.test.ts` and `kit/test/bug-fix-outcome-lines.test.ts`.
- **Missing steps are asked, not read as fixed** (#3558): a reproduction that passes with no merged pull
  request proven to have fixed the bug, and without the exact steps that show it (where, what triggers
  it, in what browser or data, or at a level that lacks what they need), asks for the steps on the issue
  (`<!-- omni-bug:steps -->`) and, on a runner, through `omni runner ask` with its own `Steps` question;
  it ends on `Outcome: need-human`, never `already-fixed`. A resume goes on from step 7 with the steps
  and never asks twice. Its test is `kit/test/bug-fix-missing-steps.test.ts`.
- **Red on the user's path, callers traced, an open fix first** (a read of ten pull requests the skill
  wrote): step 3 compares a cause the issue offers as a guess with its own diagnosis (**Handed cause**)
  and, before the branch and again before the fix is pushed, looks for an open pull request already on
  the defect (**Open fixes**, stop rule 9, `Outcome: blocked`). Step 7's reproduction calls code already
  on `<base>` that the user's request runs, never code the fix adds, in a commit of test files only; a
  setup error or a missing symbol is no red (**On the user's path**; mends count at stop rule 5, and no
  test reaching the path with no `commands.smoke` is stop rule 7). When red was not proven here, no fix is
  written before CI's red is read, in a terminal too (**A red only CI sees**). Step 8 searches the other
  callers and writers of what it changes and calls what it adds (**Who else reads and writes it**). The
  body gains **Handed cause**, **Path**, **Callers and writers** and **Open pull requests** lines. Its
  tests are `kit/test/bug-fix-users-path.test.ts` and `kit/test/bug-fix-outcome-lines.test.ts`.
- **One proof, never two**: at level A the proof is the repository's own. Step 12 films no GIF there
  and pushes none; `## Proof` carries an `Evidence` line (the hook's `evidence:` line, or the
  repository's evidence in the pull request) beside `Proved on` and `Preview`, and step 12.5 keeps
  every `<!-- <name>:start -->` block a hook added when it rewrites the body. `omni bug` passes a level
  A body with no image and refuses a GIF beside an `Evidence` line (`kit/lib/bug/proof-body.ts`).
  Levels B and C keep the GIF, alone. Its tests are `kit/lib/bug/proof-body.test.ts` and
  `kit/test/bug-fix-proof.test.ts`.
- **The open-fix comment has one form**: stop rule 9's comment starts with `<!-- omni-bug:open-fix -->`
  and names the pull request by its full link, and its `Blocked:` line names it too. An app that waits
  on that pull request reads them; written freely, the comment was missed and the fix read as failed.
  Its test is `kit/test/bug-fix-users-path.test.ts`.
- **The search for an open fix is one command** (bug #3627: a runner skipped step 3's three `gh pr list`
  commands, made the branch and opened a second draft on a defect an open pull request already fixed):
  **Open fixes** runs `omni bug open-fixes <n> <suspect file>... [--keys <KEY>,...]` before the branch,
  and step 12 runs it again on the files the fix changed before the push. It is the read and the rule
  `omni bug <n>` grades the **Open pull requests** line by (`openFixHits` in `kit/lib/bug/open-fixes.ts`):
  `none` exits 0, each hit is a `#<m> — <title> — <why>` line and exits 1, a read gh could not make is
  `not judged: <why>`, exit 1, never `none`. Step 5 cuts no branch before it. Its tests are
  `kit/bin/bug-open-fixes.test.ts`, `kit/lib/bug/open-fixes.test.ts` and
  `kit/test/bug-fix-users-path.test.ts`.
- **A park keeps a proof** (bug #3635: a runner job parked `wait green` before level C though it held
  `red.txt` and `green.txt`, and its continuation, a new job, ended `blocked`, so the pull request stayed
  a draft with no proof): **Park `green`** proves at level C first (**Level C before a park**: film, push,
  the body's level C proof with one `CI (level B)` line, `C: reached` in the status comment), the pull
  request a draft and nothing pushed to the branch. After `wait green` the continuation upgrades to B's
  GIF or keeps that proof with B's reason in the status comment (**Keep or upgrade, never degrade**), and
  a continuation without the files runs the reproduction at the reproduction commit and at the head
  before it concludes `red not proven here` (**The files again**). Its test is
  `kit/test/bug-fix-parks.test.ts`.

---
name: pr
description: Opens, updates, watches and finishes a pull request of the Omni Loop — a feature PR into the default branch, a sub-PR into a feature branch, or a standalone PR. Use when a PR is opened or its body changes, when CI is running, red or conflicting, or when someone asks whether an agent is still on a PR.
---

<!-- Ported from nimbus-brain@c4a210122:.claude/skills/nimbus-pull-request/SKILL.md — adaptations in kit/porting/plugin--pr.md -->

# Pull request

A pull request is not done when it is opened. It is done when it is green and mergeable, or when a
comment says exactly what is stuck. This skill owns the whole life of a PR: its kind, its body, its
labels, and the loop that watches it.

## Step 0

Run `node .omni-loop/bin/omni.mjs config`. If it fails, say so in one line and stop. Every value
below is read with `node .omni-loop/bin/omni.mjs config <key>`; never write a label, branch, check
name or command from memory. `<remote>` below is `repo.remote`.

Then, before any other step, print the briefing: `node .omni-loop/bin/omni.mjs session start`. Its
rules bind every step below. Each `omni kb show <form>` prints one form of the repository's
playbook, section by section: a section the repository left blank prints the kit default, and a
`[hole]` is a question for a person, never a reason to stop. A form adds to the steps below; it
never overrides this skill's rules.

There are two modes. **Claim** opens a slice's draft sub-PR before the slice is built, then stops.
`/omni:do-work` (run alone) and `/omni:wave` ask for it. **Lifecycle** is the default: it opens or
picks up a PR and watches it until it is done or stuck.

**Under `OMNI_GITHUB_APP`.** While `OMNI_GITHUB_APP` is set (a runner job that runs as an API key's own
GitHub App, PRD 2433), everything this skill writes on GitHub is that app's, and no person is named in
it: request no reviewer on any pull request, even one the `pull-requests` form names; add no assignee to
a pull request or an issue; and mention no `@login` in anything written on GitHub (a body, a comment, a
commit message). Where a step below writes `@<login>` (the `Law-Change-Approved-By` line), write the login
with no `@`. A `CODEOWNERS` file still makes GitHub request its owners: that is the repository's own rule,
outside the job. With `OMNI_GITHUB_APP` unset, nothing here applies.

## Three kinds

| Kind | Base | Label | Link line | Graded by |
|---|---|---|---|---|
| **Feature PR**: the one PR a PRD sends to the default branch, or one **landing PR** of a PRD of several landings | `repo.defaultBranch`; for landing n > 1, landing n-1's branch while that landing is open; for a **stacked** feature PR, the branch it is stacked on while that branch's PR is open | `labels.feature` | `prLinks.feature` | CI, once it leaves draft |
| **Sub-PR**: one slice, on `branches.slice` | the feature branch (`branches.feature`), or its landing's branch | `labels.sub` | `prLinks.sub` | the preflight (below) |
| **Standalone PR**: a fix or anything with no PRD | `repo.defaultBranch` | none | `Closes #<issue>` when there is one | CI |

A PRD whose plan has more than one landing has one branch and one feature-kind PR per landing,
stacked: `node .omni-loop/bin/omni.mjs plan landings <prd> --json` gives each landing's `branch`,
`base`, `titleSuffix` and `mergeAfterLine`. Wherever this skill says "the feature branch" for such a
PRD, it means the slice's landing's branch, and "the feature PR" means that landing's PR.

**A mission's feature PR** (`--base <branch>`, PRD 2896, from `/omni:yolo` for a mission above
`with-you`): its base is the mission's branch (`branches.mission`), cut from the default branch. It is
never stacked: nothing is waited on, no PR heads its base to retarget it, and `BEHIND` is left alone.
Its base stands in for the default branch as for a stacked one, a conflict merging `<remote>/<branch>`.
A person or the App merges it, never this skill: a merge whose `baseRefName` is the mission's branch is
refused like one into the default branch. Without `--base`, the table's base, as before.

**A stacked feature PR** is a feature PR (or landing 1) whose base is not `repo.defaultBranch`:
the PRD was cut from another open PR's branch, and its PR targets that branch until that PR merges.

- **Find it by its head**, whatever its base: `gh pr list --head <feature branch> --state open
  --json number,isDraft,labels,baseRefName`, never with `--base <repo.defaultBranch>`. Its
  `baseRefName` is **its base**.
- **The base PR** is the PR whose head is its base:
  `gh pr list --head <base> --state all --json number,state --limit 1`. Once it is `MERGED`, the
  feature PR is retargeted, `gh pr edit <n> --base <repo.defaultBranch>` (GitHub may have done it
  already), and is an ordinary feature PR from then on.
- **Its base stands in for the default branch** wherever this skill meets one for a feature PR: a
  conflict is resolved by merging `<remote>/<base>`, the diff is read against it, and `BEHIND` is
  left alone as it is for the default branch. Before merging the base in, check
  `git merge-base --is-ancestor <remote>/<base> HEAD`; when the branch already holds the base's
  head there is nothing to meet, and when the base was rewritten (`git cherry HEAD <remote>/<base>`
  prints a `-` line: a commit of the new base the branch already holds under another id) never
  merge it: take the **Stuck**
  path, naming `<feature branch> is not on <base>'s head: rebase it onto <remote>/<base>` as what a
  person should do.
- **It is never marked ready while the base PR is open**, or while no PR heads its base:
  `/omni:yolo` checks that before its `gh pr ready`, as **Merging and ready** says.

In a link line, `{prd}` is the PRD's issue number. Every PR an agent owns also carries
`labels.inProgress` until the agent stops. A phase-0 PR is opened by `/omni:brainstorm`; it follows
this lifecycle with `labels.phase0` and `prLinks.phase0`.

**Flow points.** A repository may hook the loop at named points (the `flow` of its config). This
skill has two: `pr.open` (**Opening: point `pr.open`**), and `merge-after.served`, a provider
repository's probe, followed before a pull request is marked ready (**Held by a provider**). At
`pr.open`, run
`node .omni-loop/bin/omni.mjs flow show pr.open` and follow what it prints: every `before` hook,
then the kit's step (or, when it prints `kitStep: replaced`, the `replace` hook in its place), then
every `after` hook. A hook is Markdown to follow; an input it leaves as `{name}` is filled from this
step. Following a hook ends on its verdict line (`omni-hook pr.open: pass`, or
`omni-hook pr.open: fail <why>`): write what it produced, that line last, to a scratch file and run
`node .omni-loop/bin/omni.mjs flow verdict pr.open --from <file>`. `ok` carries on; `not ok` stops
the point as a failing kit step would, and so does `flow show` exiting 1 (a hook file missing). A
`replace` swaps the act, never the guard: signing, labels, link lines, the base check (never a merge
into the default branch), the territory check and `omni plan check` run whatever a hook says. With
no `flow`, `flow show` prints `hooks none` and `kitStep: run`: the step runs as written.

**The preflight** is `commands.preflightFull`, or `commands.preflight` when that is null. If both are
null, say so in the body's **Verified** line and in the status comment.

## Signing

The loop signs its own work with two lines the CLI prints, so no skill spells a name or an address.

- **Every commit** this skill makes (the claim, a fix, a resolved conflict) ends with the co-author
  trailer your agent adds, if it adds one (in Claude: the `Co-Authored-By` line its session gives),
  then the line `omni sign trailer` prints as the message's last line, with no blank line between
  them.
- **Every pull request** this skill opens, of any kind, ends its body with the line
  `omni sign footer` prints, as a paragraph of its own just above your session's own attribution
  lines (last, when the session adds none). A body rewritten later keeps that line.
- **A comment is never signed:** not the status comment, not the stuck comment.

A command that prints nothing means signing is off in this repository: add nothing.

## Labels

Before adding a label, check it exists: `gh label list --search "<name>" --json name`.

- `labels.autoCreate` is `true`: create a missing label with `gh label create "<name>" --description "<what it marks>"`.
- `labels.autoCreate` is `false`: never create one. Open the PR without it, and report
  "create label `<name>`" as a human step in the status comment and in your reply.

Never add `labels.outboxGo`; it is a person's override.

## `--repo <slug>`

Set by `/omni:ultra-yolo`, `/omni:ultra-wave`, `/omni:ultra-yolo-fix`, `/omni:do-work --target` and
`/omni:mega-bug-fix`,
from a plan repository: the pull request lives in the target repository `<slug>` (`owner/name`, a
`plan.targets` entry), not in this checkout. Every step above and below holds, with these
differences.

- **Every `gh` call takes `--repo <slug>`:** the claim's `gh pr create`, `gh label list` and
  `gh pr edit` for labels, the status comment, and every call of the lifecycle (`gh pr view`,
  `gh pr checks`, `gh pr ready`, `gh pr merge`, `gh run view`, `gh run rerun`). In the status
  comment's recipe, `REPO` is `<slug>`, and `gh pr comment` takes `--repo "$REPO"` too.
- **Git runs in the target's clone** (`<worktrees>/targets/<name>@<prd>`, the PRD's own, or the
  slice's worktree beside it), and `<remote>` is the remote `git -C <clone> remote` prints, not `repo.remote`. The
  default branch is the target's, from
  `gh repo view <slug> --json defaultBranchRef --jq .defaultBranchRef.name`, never
  `repo.defaultBranch`: a merge checks `baseRefName` against it.
- **The outbox check defers to the plan PR.** A target feature PR's `ci.outboxContext` check, posted
  by the omni-loop GitHub App in the target, reads its `Part of <plan slug>#<n>` line and passes,
  linking the plan PR that grades the PRD: it never grades the PRD in the target, and it does not
  follow the plan PR's check. The gate that counts is the plan PR's. A red `gate` or `ci/outbox`
  from a workflow the target wrote itself is not the kit's: name it as a human step, never fix it.
- **Branches, labels and link lines are the plan repository's** config, filled as usual. A link
  line's `#<n>` points at the plan repository's PRD, so it is written in full:
  `<repo.slug of the plan repository>#<n>`.
- **A label is never created there**, whatever `labels.autoCreate` says: a label missing in
  `<slug>` is left off, and "create label `<name>` in `<slug>`" is a human step, as **Labels** says.
- **The preflight is the target's own committed one**, as `/omni:do-work`'s
  **Under `--target <name>`** reads it; a target without one has none, and the **Verified** line
  says `none — CI is the check`.
- **Claim in the clone:** step 1 runs `git -C <clone> fetch <remote>` and
  `git -C <clone> switch -c <slice branch> <remote>/<feature branch>`; after the push, run
  `git -C <clone> switch --detach` so the slice's own worktree can check the branch out.
- **Never mark a target feature PR ready**, and never merge one: `/omni:ultra-yolo` marks it ready,
  a person merges it.
- **`pr.open` is the target's**, never the plan repository's: its flow (`pr.openWith` included) is
  the target's committed config, read in the clone by the plan repository's `omni`,
  `(cd <clone> && node <plan repository root>/.omni-loop/bin/omni.mjs flow show pr.open)`, with
  `flow verdict` run the same way. A target without a committed `.omni-loop/config.yml` has no flow:
  the kit's step runs. Its hooks, the skill `pr.openWith` names included, live in the target and are
  followed only in its worktree (the clone), never from the imported copy, as **Opening: point
  `pr.open`** says.
- **The external reference is the target's format** (#2658): the issue is the plan repository's
  (the PRD's, or the one `--issue <n>` names), and the title and the link follow the
  target's `pr.ref`. Run omni ref with `--repo <slug>`, from the plan repository
  (`node .omni-loop/bin/omni.mjs ref <issue> --title "<title>" --repo <slug>`): it reads the marker on the plan repository's issue and formats with the
  `pr.ref` the target commits on its default branch. A target that commits no config, or whose
  `pr.ref` is null, keeps the title as it is, with no link.

## Merging and ready

- **Never merge a PR whose base is `repo.defaultBranch`.** A feature PR or standalone PR is merged by
  a person. **Never merge a landing PR either**, whatever its base: landing n's base is landing
  n-1's branch, not the default branch, and a person still merges it, in order. **Nor a stacked
  feature PR**: its base is another PR's branch, and a person merges it once that PR has merged and
  it is retargeted. Whatever a PR's kind, a merge whose `baseRefName` is `repo.defaultBranch` is
  refused.
- **Never mark a feature PR ready.** `/omni:yolo` does that, after `omni ship` has run on the feature
  branch, and, for a stacked feature PR, only once the PR of its base has merged. This skill leaves a
  feature PR in draft, however green it is.
- **Ready after a push waits for the push's run.** A repository's workflow may cancel a run when a
  newer one of the same branch starts, and a draft's run may run nothing: a `gh pr ready` seconds
  after a push can then end with the ready run cancelled and the PR green with no check run at all
  (issue 1167). So, whoever marks a feature or standalone PR ready after pushing to it: first wait,
  up to two minutes, until `gh run list --commit <pushed sha> --json databaseId,event,status` lists
  a run (none by then: the push starts none, carry on); then `gh pr ready`; then, once its checks
  finish, read the head commit's runs again. When the `ready_for_review` run is `cancelled` and no
  later run of that commit ran its jobs, `gh run rerun <its id>` and watch again. A check that only
  skipped or was cancelled is never green.
- `/omni:pr` owns `gh pr ready` for a sub-PR, and runs it only once the preflight is green.
- **Held by a provider** (PRD 2746). A pull request whose body carries a `Merge after
  <owner/repo>#<n>` line is never marked ready before that provider is merged and served. Every
  skill runs `node .omni-loop/bin/omni.mjs hold <owner/repo>#<n> --json` before `gh pr ready` on such
  a pull request (`<owner/repo>#<n>` being the pull request to mark ready), and reads its verdict:
  - `clear`: mark it ready.
  - `probe`: the provider's repository says what served means, at its point `merge-after.served`.
    Run `node .omni-loop/bin/omni.mjs flow show merge-after.served` for the point's inputs and its
    verdict line, then follow each hook of each `probe` row, in order, from its `text` (`{provider}`,
    `{pr}`, `{merge-sha}` and `{consumer}` already filled in), as any hook (**Flow points**). Write
    its output, the verdict line last, to a scratch file and run
    `node .omni-loop/bin/omni.mjs flow verdict merge-after.served --from <file>`: `ok` passes that
    hook; `wait merge-after.served <why>` and `not ok merge-after.served <why>` do not. Mark it ready
    only when every row is `clear` or every hook of it passes.
  - `held`, `not judged`, or a probe's `wait`: it **stays a draft**, never marked ready, and spends no
    attempt. The status comment carries the line
    `waiting for <owner/repo>#<n> to be served: <why>`, `<why>` being what `omni hold` printed for
    that row (or the probe's verdict), rewritten each time the hold is read again. It states a fact,
    never a decision: merging stays the person's.
  - `fail` (a provider closed without merging) or a probe's `not ok`: it stays a draft with the same
    line, and the skill raises **one high outbox item naming both pull requests**: the consumer cannot
    be served as planned, a person's decision. In a PRD's run, through
    `node .omni-loop/bin/omni.mjs item new --prd <n> --slice <the consumer's slice> --file <file> --json`,
    `hardToRevert: true` by rule (no Jev step); in a bug fix's run, by hand in the fix's folder, as
    `/omni:bug-fix` writes its items, `rank: high`. A later read that finds it raised raises none again.

  A pull request already ready is never moved back to draft by the hold. The hold has no override an
  agent sets: only a person marks a held pull request ready.
- A **sub-PR** is merged into its feature branch by the orchestrator (`/omni:wave`), one at a time:
  check `baseRefName` is not the default branch and `headRefName` is a slice branch (`branches.slice`),
  never a landing's, then its review threads (`/omni:wave` step 4, item 5: a thread left asked holds
  it), then `node .omni-loop/bin/omni.mjs flow check merge --pr <n>` (the repository's
  merge gate, `/omni:wave` step 4) and, on its `ok`, the merge command it prints, never one written
  by hand. On `not ok` the sub-PR stays open with the reasons it names. A subagent never merges its
  own sub-PR.

## The body

If `.github/PULL_REQUEST_TEMPLATE.md` exists, a feature or standalone PR fills it with concrete
evidence, below the lines this skill adds. Otherwise use the shapes below as the whole body. Titles
are Conventional Commits for all three kinds. Every body, template or not, ends with the
`omni sign footer` line (**Signing**).

**Sent from the Omni app.** Before opening a pull request, run
`node .omni-loop/bin/omni.mjs runner sender`. A job a runner runs prints one line
(`Sent from the Omni app by @<login> on runner <name>`): every pull request this skill opens then
carries it, as a paragraph of its own just above the `omni sign footer` line, and a body rewritten
later keeps it. It prints nothing: add nothing.

**Feature PR**, top of the body:

```markdown
<prLinks.feature, filled>

## Slices

- [x] #<sub-PR> <slice title>
- [x] <slice title> — built inline, <short sha>   <!-- a plan built inline (`wave.inlineBelow`) has no sub-PR -->
- [ ] <slice title> — not started

## Acceptance            <!-- only when acceptance.enabled is true -->

- [x] <scenario title> — `<file under acceptance.dir>`
```

**Pixel perfect,** only when `design.enabled` is `true` (`omni config design.enabled`): right after
the link line, one line telling a reviewer where to look closely:

```markdown
**Pixel perfect:** <the screens to look at closely, or `none`>
```

The screens are the ones the `screens:` line of the PRD's before/after names, in its Pixel perfect
tab (`quote-list · app-shell`), or, on a page of the older two-tab shape, in its Pixel perfect
section: the line is found the same way in both. A before/after that says
`Pixel perfect: no screen changes`, or has no such tab or section, gives `none`. Design off: no such line.

Tick a slice when its sub-PR merges; tick a scenario when it passes. Without a template, follow the
top with **Summary**, **Verified** (real commands and their result, or why a check was not run),
**Risk and rollback** (what to revert), and **Reviewer focus** (the riskiest decisions, not a repeat
of the summary), then the `omni sign footer` line.

**Landing PR** of a PRD of more than one landing: the feature PR's top, with its landing's
`mergeAfterLine` as a paragraph right after the link line (none for landing 1), the **Slices** of
that landing only, and then the overview of every landing:

```markdown
## Landings

- Landing 1/3 expand — #<pr> — merged — merge when: —
- Landing 2/3 code — #<pr> — draft — merge when: landing 1 is deployed (this PR)
- Landing 3/3 contract — #<pr> — draft — merge when: landing 2 is deployed
```

Its title is the PRD's title followed by the landing's `titleSuffix`, ` (n/N)`.

**Sub-PR**, short, because the feature PR carries the review:

```markdown
<prLinks.sub, filled> · slice <id> of <n> · into `<feature branch>`

<What this slice makes true, in one or two sentences.>

**Verified:** `<the preflight>`: <green, and any step skipped with its reason>
**Decisions:** <the outbox items this slice raised, or "none">

<the line `omni sign footer` prints>
```

**Standalone PR**: the template, or Summary / Verified / Risk and rollback / Reviewer focus, then
`Closes #<issue>` when there is one, then the `omni sign footer` line.

**Phase-0 PR** (opened by `/omni:brainstorm` step 9, which says what each section holds): the PRD's
page first, on a line of its own, as `node .omni-loop/bin/omni.mjs dossier link <n>` printed it when
it printed one, then `prLinks.phase0` filled, the brainstorm's sections, and the `omni sign footer`
line. A body rewritten later keeps the page line as it is; a body that has none gets it when the
command prints one on that rewrite, and never a placeholder when it does not.

**The law record,** on a feature, landing or standalone PR that changes a locked law. Such a PR's
`ci.outboxContext` check stays red until a CODEOWNER of the law's files approves it on GitHub; once
they have, its summary reads `Locked laws changed (<ids>): approved by their CODEOWNERS, @<login>, …`.
Read it on the head commit:

```bash
gh api repos/<owner>/<repo>/commits/<head sha>/check-runs --jq '.check_runs[] | select(.name == "<ci.outboxContext>") | .output.summary'
```

For each login that line names, add one line to the body, in one paragraph of its own just above
the `omni sign footer` line, so the merge commit keeps who approved:

```markdown
Law-Change-Approved-By: @<login>
```

The record is history, not what clears the gate: only the approving review does. Write a login only
from that summary line, never from a review you guessed at or a name someone typed, and keep the
paragraph current on every body rewrite (a new push that dismisses an approval drops its line until
the check names it again). No such line in the summary: no record. Beside the record, the
**Risk and rollback** section says in one plain sentence what breaks, and who gets hurt, if the law
is broken.

## Opening: point `pr.open`

Every PR this skill opens is opened at point `pr.open` (**Flow points**): run
`node .omni-loop/bin/omni.mjs flow show pr.open` (for a sub-PR's claim, with `--prd <n> --slice <id>`)
and follow every `before` hook, then the kit's step, `gh pr create`, or the `replace` hook in its
place, then every `after` hook. Its inputs are the PR's `base`, `head`, `title`, `body` and `draft`.

A `replace` hook opens a **feature**-kind PR (a landing PR included) and a **standalone** PR: any PR
whose base is the default branch or a landing branch. A **sub-PR never is**: the claim keeps
`gh pr create` and the sub-PR body whatever the `replace` says, and follows only the `before` and
`after` hooks. `pr.openWith` reads as the `replace` of `pr.open`, marked `alias claude` by
`flow show`: a Claude-only alias naming a skill. With no `replace`, nothing below applies.

**The external reference.** For a feature, landing or standalone PR that has an issue (`--issue` for
a bug fix or a visual update, the PRD's issue for a feature or landing PR; for a PR opened in another
repository, the plan repository's issue), run
`node .omni-loop/bin/omni.mjs ref <issue> --title "<title>"` once, with the title you would
open it with, adding `--repo <slug>` under **`--repo <slug>`**. It prints `title:` and `link:` lines: the title formatted by `pr.ref`, and the link
(`none` when there is none). With `pr.ref` null it prints the title unchanged and no link. A sub-PR's
claim never runs `omni ref`: a sub-PR's title is never formatted. `omni ref` exiting 1 (an issue it
cannot read) opens the PR with its title unchanged: say so in one line, and carry on.

- **With no `replace`:** the printed title is the one passed to `gh pr create`, and a `link:` that is
  not `none` is one of Omni's lines at the top of the body, right after the link line.
- **With a `replace`:** after the hook printed the PR's URL (step 2), run `omni ref` on the
  title the skill gave it, and when the printed title differs from the PR's, set it with
  `gh pr edit <n> --title "<printed title>"`; a `link:` that is not `none` joins Omni's lines when
  step 3 completes the body. The skill's title is formatted, never replaced.

1. Push the head branch first, as always. Then follow the `replace` hook, from the checkout the PR's
   head lives in, handing it the inputs above and nothing else. For the `pr.openWith` alias, run the
   skill it names with these arguments and nothing else:
   - `--base <branch>`: the PR's base.
   - `--draft`, always: a PR this skill opens is a draft.
   - `--non-interactive`: the skill asks nothing; it never waits on an answer.
   - `--prd <owner/repo>#<n>`: the PRD, in full form (`repo.slug` of the repository the PRD lives
     in, which in target mode is the plan repository's).
   - `--landing <n>/<N>`: only for a PRD of more than one landing.
   - `--issue #<n>`: only when this repository has an issue the PR closes or answers.
2. A `replace` hook prints the pull request's URL as its last line before its verdict line; the
   alias's skill prints it as its **last line**, its verdict being `pass` once it has. Read the
   number from it, then run `flow verdict pr.open` on the output. When there is no pull request
   URL, or the verdict is `not ok`, stop: say which hook printed no pull request URL, or why it
   failed, and open nothing yourself, with `gh` or otherwise.
3. Complete the body: read it with `gh pr view <n> --json body --jq .body`, then write it back with
   `gh pr edit <n> --body-file <file>`, **Omni's lines above the skill's**: the link line, the
   external reference's link line when `omni ref` printed one, the merge-after line for a landing PR, the **Slices** checklist, the `## Landings` overview when there
   is one, and the **Acceptance** checklist when `acceptance.enabled` is true; then everything the
   skill wrote, unchanged; then the `omni sign footer` line, last. A later rewrite of the body
   keeps the skill's part as it is.
4. The title is the skill's, formatted by `omni ref` when it ran. The labels, the status comment and the lifecycle below are this
   skill's, as for any PR.

## The status comment

Anyone asking "is an agent still on this?" reads `labels.inProgress` and this comment. There is one
per PR, found by its marker and rewritten in place on every pass of the loop. **Never** use
`gh pr comment --edit-last`: it rewrites whichever comment was last, not this one.

Run each command plainly and read what it prints: an agent isolated in a worktree is refused a
`gh` or `git` inside `$(…)`, a pipe or an `if` (bug 2189). `<prefix>` is what
`node .omni-loop/bin/omni.mjs config markers.prefix` prints, `<slug>` what
`node .omni-loop/bin/omni.mjs config repo.slug` prints (`{owner}/{repo}` when it prints null), and
the marker `<MARK>` is `<!-- <prefix>-status -->`. Write the body below to a file outside the
repository, its first line `<MARK>`, then find the comment:

```bash
gh api repos/<slug>/issues/<n>/comments --paginate --jq '.[] | select(.body | contains("<MARK>")) | .id'
gh api -X PATCH repos/<slug>/issues/comments/<id> -F body=@<file>   # it printed an id: the first
gh pr comment <n> --body-file <file>                                 # it printed nothing
```

```markdown
<MARK>
**Agent status** · updated <YYYY-MM-DD HH:MM UTC>

- state: <claimed | implementing | waiting for CI (run <id>) | fixing <check> | merging slices | done | stuck>
- attempt: <k> / <limits.attempts>
- slices: <merged> / <total> merged            <!-- feature PR only -->
- human steps: <missing labels, or "none">
- mission branch: <branch>                     <!-- a mission's feature PR only: the base it targets -->
- proof: <A: <reached | reason>; B: …; C: …>   <!-- a bug fix's PR only -->
- job: <id> · runner <name>                    <!-- a runner job's session only -->
- Parts: <agent> (<model>) until <time> · <agent> (<model>), <why>   <!-- a job that turned over only -->
```

The `mission branch:` line (PRD 2896) is written when the PR was opened with `--base <branch>` for a
mission above `with-you`: it names that base, the branch the App squash-merges the PR into, and every
rewrite keeps it. A PR without `--base` has no such line.

The `proof:` line (#3519) is written by `/omni:bug-fix` only, for the pull request of a bug fix: it
holds the outcome of each level of the proof ladder, reached or its reason, and `pending` before the
fix is pushed. The status comment survives a rewrite of the body, which drops the body's `## Proof`
lines, so every rewrite keeps it as it is. A PR that is not a bug fix has no such line.

The `job:` line names the runner job that holds the claim, so the runner releases a dead job's
claims. Every rewrite writes it from the session's own `OMNI_JOB` (`OMNI_RUNNER` for the name), and
drops it when `OMNI_JOB` is not set.

The `Parts:` line lists the parts of a job that turned over to another account or agent, one
`<agent> (<model>)` per part, joined by ` · `: the runner writes them in one line through the job's
environment (`OMNI_RUNNER_PARTS`), and the line is written from that variable on every rewrite. It
is dropped when `OMNI_RUNNER_PARTS` is not set, which is every job that never turned over and every
session outside a runner.

This skill does not decide whether a claim is stale. The board does: `/omni:wave` reads the slice's
`claimed-stale` state from `omni board <prd>`. Whoever picks up a stale PR takes it over and says so
in this comment.

## Claim

Claim mode takes one slice of a PRD, given its plan id and title. It does not loop.

1. Cut the slice branch (`branches.slice`, with `{topic}` and `{slice}` filled) from the feature
   branch (`branches.feature`): `git fetch <remote>`, then
   `git switch -c <slice branch> <remote>/<feature branch>`.
2. Make one empty claim commit, `git commit --allow-empty -m "chore(<slice>): claim"`, its message
   ending with the co-author trailer your agent adds, if it adds one (in Claude: the
   `Co-Authored-By` line its session gives), then the `omni sign trailer` line (**Signing**). Then
   run `git push -u <remote> <slice branch>`.
3. Open the draft sub-PR at point `pr.open` (its `before` and `after` hooks; never a `replace`):
   `gh pr create --draft --base <feature branch> --head <slice branch>
   --title "<slice>: <title>" --body-file <file>`. Its body starts with `prLinks.sub` filled (the
   sub-PR shape above) and ends with the `omni sign footer` line.
   Its labels are `labels.sub` and `labels.inProgress`, subject to **Labels**.
   **The body file is this claim's own** (bug 3541): `<file>` is the path `mktemp` prints, outside
   the repository, never a fixed name such as `/tmp/s1.md`. Jobs on one machine share the temp
   folder, and two PRDs both have a slice `s1`: a fixed name reads the body another job just wrote.
   Write the file in the same command as the `gh pr create` that reads it, and on a retry (a hook
   refused the claim commit, the create failed) write it again, never reusing a file an earlier
   command wrote. Once the sub-PR `<n>` opens, read its body back with
   `gh pr view <n> --json body --jq .body`: it must start with `prLinks.sub` filled for its own PRD.
   When it does not, write the right body to a new `mktemp` file and put it on with
   `gh pr edit <n> --body-file <file>` before anything else.
4. Post the status comment with state `claimed`. When `OMNI_JOB` is set (a runner job's session), it
   carries the line `- job: <id> · runner <name>`, the values of `OMNI_JOB` and `OMNI_RUNNER`; a
   claim made outside a runner has no job line. Stop.

## The lifecycle

Before opening or picking up a PR, read what this repository asks of one:
`node .omni-loop/bin/omni.mjs kb show verification` (what must be green before a push),
`node .omni-loop/bin/omni.mjs kb show pull-requests` (its title, body, labels and reviewers) and
`node .omni-loop/bin/omni.mjs kb show definition-of-done` (when it is done). They add to the
preflight, **Labels** and **The body** above.

**A sub-PR leaves here first.** No CI runs on a sub-PR, so it never enters the check loop, and "no
checks reported" tells you nothing about it. Go to **A sub-PR's lifecycle**.

For a feature or standalone PR, open it as a draft (at point `pr.open`, through its `replace` hook
when it has one, as **Opening: point `pr.open`** says) with its kind label and `labels.inProgress` (both
subject to **Labels**), and post the status comment. Read `node .omni-loop/bin/omni.mjs kb show ci`
once: which checks exist and which gate a merge, the known reds, and when a re-run is allowed. Then
loop until it stops:

```bash
gh pr view <n> --json isDraft,mergeable,mergeStateStatus,baseRefName
```

**Which checks count.** If `ci.branchProtection` is `true`: `gh pr checks <n> --required`. Otherwise
read `gh pr checks <n> --json name,state,bucket` and take the checks named `ci.aggregateCheck` and
`ci.outboxContext`; when `ci.aggregateCheck` is null, every reported check except `ci.outboxContext`
stands in for it. The `ci.outboxContext` check is posted by the **omni-loop** GitHub App, never by a
workflow; when the app is not installed, that check is simply absent.

| What you see | What you do |
|---|---|
| `mergeable: CONFLICTING` | `git fetch <remote>`, then `git merge <remote>/<base>`, resolve, run the preflight, push. Not an attempt. |
| `mergeable: UNKNOWN` | GitHub is still computing. Look again in a minute. |
| `mergeStateStatus: BEHIND` only | Leave it. A person decides when a PR into the default branch, or a stacked feature PR into its base, is updated. |
| checks pending | Watch in the background (below), then loop. |
| a counted check red, other than `ci.outboxContext` | Fix it (below). |
| only `ci.outboxContext` red | Not a failure to fix: run `node .omni-loop/bin/omni.mjs status <prd>`. Red only for items a person must answer is the gate doing its job; say so in the status comment and stop. Anything else, fix it through the outbox, never by adding `labels.outboxGo`. |
| every counted check green and `mergeable: MERGEABLE` | Done. A standalone PR gets `gh pr ready <n>` if it is still a draft, once **Held by a provider** lets it (`omni hold` before `gh pr ready`; held, it stays a draft with its waiting line). A feature PR stays in draft (see **Merging and ready**). `gh pr edit <n> --remove-label "<labels.inProgress>"`, final status comment. Stop. |

**Watch in the background.** A foreground command is killed after at most 10 minutes. Run the watch
in the background and act when it ends (in Claude: Bash with `run_in_background: true`):

```bash
gh pr checks <n> --watch --fail-fast --interval 60     # add --required when ci.branchProtection is true
```

A conflicting PR runs no checks at all: the watch exits at once with "no checks reported". Read
`mergeable` then; an empty check list is a conflict, never "CI is down".

**On red**, triage then fix:

1. Read the failing job: `gh run view <run-id> --log-failed`.
2. Decide whether the branch caused it: does the failure point at a file the branch changed
   (`git merge-base <remote>/<base> HEAD` prints `<sha>`, then `git diff --name-only <sha>..HEAD`)?
   A failure matching a known
   red in the `ci` form, where the branch changes nothing that red names, is not the branch's.
3. Re-run only when the `ci` form's **When to re-run** allows it: one
   `gh run rerun <run-id> --failed` per PR at most, counted as an attempt.
4. Otherwise fix the cause, run the preflight, push, bump the attempt in the status comment, and loop.

**Stuck after `limits.attempts` failed attempts:** `gh pr ready <n> --undo` (a standalone PR that is no longer a draft),
`gh pr edit <n> --add-label "<labels.needsFix>" --remove-label "<labels.inProgress>"` (subject to
**Labels**), set the status comment's state to `stuck`, and post a new comment:

```markdown
## Stuck after <limits.attempts> attempts

**Red check:** <check name> — <one-line failure>
**Tried:** 1. … 2. … 3. …
**I believe:** <what is wrong, one paragraph>
**A person should look at:** <file or check>, because <reason>
```

### A sub-PR's lifecycle

No CI runs on a sub-PR, and its checks are never read. The preflight, run on this machine, grades it.

1. Run the preflight on the slice branch. If it is red, fix the cause, push, bump the attempt in the
   status comment, and run it again. After `limits.attempts` failures, take the **Stuck** path above,
   with the preflight step as the red check.
2. Check `gh pr view <n> --json mergeable`. When the PR conflicts with its feature branch, run
   `git fetch <remote>`, then `git merge <remote>/<feature branch>`, resolve the conflict, and go back
   to step 1.
3. Once the preflight is green and the PR does not conflict, run `gh pr ready <n>` (this skill owns
   that step for a sub-PR). Then remove `labels.inProgress` and write the final status comment. The
   orchestrator merges it, once it has judged the sub-PR's review threads, when a reviewer left
   any (`/omni:wave` step 4, item 5).

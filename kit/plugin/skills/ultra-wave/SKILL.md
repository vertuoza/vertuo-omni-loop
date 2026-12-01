---
name: ultra-wave
description: Build ONE wave of a multi-repository PRD from its plan repository — read the board across every repository, claim each takeable slice in its target (a draft sub-PR into that target's feature branch; a target the board names under `inlineRepos` is built on its feature branch itself, with no sub-PR), start one agent per slice, each in its own worktree, following /omni:do-work --in-wave --target, merge each sub-PR in its target after the territory check, relay each slice's items into the plan repository's outbox, adopt the wave's medium decisions there, check each touched target and tick the slices on both feature PRs. With a product PRD's id (<key>-<n>) it reads the approval first and claims nothing while it is drifted or the server is held, takes the plan through omni dossier get and relays every item to the PRD's outbox on the server, with no plan PR. With --only <owner/repo> --cap <k>, the line a sub-session of /omni:ultra-yolo's lead gets, it builds one repository's part of a wave inside that repository's checkout and writes a result file, relaying, adopting and ticking nothing. Followed by /omni:ultra-yolo for each wave; a person may run it on a PRD. Never merges into any default branch. Triggers on "run the next ultra wave", "build this wave across the repositories", "/omni:ultra-wave".
---

# Ultra-wave: one wave, across repositories

One wave of a PRD whose plan names a repository for every slice (see `/omni:ultra-yolo`). Each
slice is built in its own target, by its own agent, and ends in its own sub-PR into that
target's feature branch; its decisions come home to the plan repository's outbox.

It follows `/omni:wave` **step for step**, and never copies it: each step below either says "as
`/omni:wave` step N" and adds only what differs, or is new. Read `/omni:wave` alongside it; where
the two say the same thing, that skill's words are the rule.

`omni` below is `node .omni-loop/bin/omni.mjs`, always run in the plan repository. Never import the
kit, and never name a path, label, branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing.

**Code runs only from a target's own config,** as `/omni:ultra-yolo` says: in a target, beyond `git`
and `gh`, only its own committed setup, then its own committed preflight ever run, in the same
worktree, the setup first. A target without a preflight runs nothing, its setup included; one without
a setup runs its preflight alone. A red setup holds that slice, or that target's check, as stuck,
quoting its failing line: it counts toward no `limits.attempts`, and the target is never edited to
make it pass.

**A target's flow** is its own committed one, read in its clone, never the plan repository's and
never the imported copy (that copy is for planning only). Run the plan repository's `omni` with the
target's clone as its working directory, detached at the target's feature branch (`git -C <clone>
fetch <clone remote>`, then `git -C <clone> switch --detach <clone remote>/<feature branch>`):
`(cd <clone> && node <plan repository root>/.omni-loop/bin/omni.mjs flow …)`. It reads the target's
config and hook files there and runs no code of the target. A target without a committed
`.omni-loop/config.yml` has no flow (the command says it is not installed): the kit's defaults
apply. Its hooks are followed only in that target's worktree, as `/omni:wave`'s **Flow points**
says.

## Input

A PRD number, in a plan repository, whose targets `/omni:ultra-yolo` step 2 has cloned, with a
feature branch and a draft target feature PR each. Re-running picks up where the last run stopped.

With `--base-of <owner/repo>=<branch>,…`, passed on by `/omni:ultra-yolo` (its **Input**, PRD
omni-loop-21), each named target's feature branch was cut from that branch, a mission's, and its
target feature PR opens into it. Nothing else here changes: a sub-PR still goes into the target's
feature branch, and step 4's base check refuses one whose base is that branch, as it refuses the
default branch.

With `--only <owner/repo> --cap <k>`, sent by `/omni:ultra-yolo`'s lead to a sub-session (PRD
omni-loop-36), it builds one repository's part of one wave: see **One repository's part**. Without
`--only`, that section does not apply and every step runs as written.

## Step 0

As `/omni:wave` step 0, with these differences:

- Given a product PRD's id (`<key>-<n>`, as `mobile-12`), follow **From a product** below from
  here on, a plan section or not.
- The config must have a `plan` section, and `node .omni-loop/bin/omni.mjs prd <prd>` must print a
  `repos:` line; otherwise stop in one line, `PRD <prd> is an ordinary PRD: /omni:wave <prd>`.
- Find the plan PR (the plan repository's feature PR) as `/omni:wave` finds the feature PR. For each
  target, its clone is `<worktrees>/targets/<name>@<prd>` (the PRD's own, as `/omni:ultra-yolo`
  step 2 makes it; on a runner, `OMNI_JOB` set, `<worktrees>/targets/job-<id>/<name>`), its remote the one `git -C <clone> remote` prints, its default branch
  `gh repo view <slug> --json defaultBranchRef --jq .defaultBranchRef.name`, and its target feature
  PR `gh pr list --repo <slug> --head <feature branch> --state open --json number,body`. A target
  with no clone, no feature branch or no target PR is **held**: its slices are left out of the wave,
  naming `/omni:ultra-yolo <prd>` as what sets it up.
- **A plan of several landings.** The board JSON's `landings` holds one row per landing of each
  target's own chain, each with its `repo`, `branch`, `pr` and `current`. A slice's feature branch is
  the `branch` of the row of its `repo` whose `slices` hold it, and its target feature PR that row's
  PR; wherever this skill says "the target's feature branch", it means that branch.

## From a product (`<key>-<n>`)

A **product PRD** (◆, PRD 1548) has no plan repository: its plan is its dossier's latest version on
the Omni page, and its outbox is rows on the server (see `/omni:ultra-yolo`'s **From a product**).
This wave runs from any kitted checkout of a repository the product holds, commits nothing in that
checkout and opens no plan PR. Every step below runs as written, with these differences.

**Step 0.** Read the approval first, and claim nothing unless it is in force:

```bash
node .omni-loop/bin/omni.mjs prd <key>-<n>
```

`state: inbox` goes on. `state: drifted` **refuses** the wave: no slice is claimed, and the report
carries its `approval:` lines
(`≠ <file> · voided by <login>'s push … · ✗ refuse · approve again: <link>`).
`state: unreachable` **parks it on held**: nothing is claimed, the report says
`server unreachable · held, not failed`. `state: prd` (still waiting for approval) claims nothing
and names `/omni:ultra-yolo <key>-<n>`, which waits on it. The targets, their clones
(`<worktrees>/targets/<name>@<prd>`, `<prd>` being `<key>-<n>`), feature branches and target
feature PRs are the ones `/omni:ultra-yolo`'s **From a product** set up; there is no plan PR to
find.

**Step 1, the board,** is read from the plan, since `omni board` reads a repository's PRD only. Take
the plan with `node .omni-loop/bin/omni.mjs dossier get <key>-<n> plan` (it prints the scratch
path, then `sha256 <hash>`; `held · server unreachable · held, not failed` parks the wave as above),
then grade each row as `omni board` grades one, from its target's pull requests
(`gh pr list --repo <slug> --base <feature branch> --state all --json number,state,headRefName,isDraft,updatedAt,body`):
`dropped` when a merged sub-PR's body holds the line `Drops <slice> · <item>` naming it (a person's
answer dropped it, bug #3468: `/omni:ultra-yolo-fix`'s **From a product**), which is never claimed
or built again and counts as merged for the slices it blocks and for every "every slice merged",
`merged` when its slice branch's sub-PR merged into the target's feature branch, `claimed` while it
is open with a claim younger than `limits.claimStaleMinutes`, `claimed-stale` past it, `runnable`
when every slice it is blocked by is merged and it sits in the lowest wave still open, `blocked`
otherwise. A target that cannot be read holds its rows, as an `unreadable` one.

**Step 3, the prompt,** names the PRD by its id: `Build slice <id> of PRD <key>-<n>, …`. The
subagent's `/omni:do-work --in-wave --target <repo>` reads the plan and the spec through
`omni dossier get` (its **A product PRD**), and writes its items to its scratch folder.

**Step 4 item 6, the relay,** sends the items to the server, from this checkout, with no plan
feature branch and no worktree of one:

```bash
node .omni-loop/bin/omni.mjs item relay <out> --prd <key>-<n>
```

It prints `moved <file> → <key>-<n>/<item>` per item, each now a row of the PRD's outbox. An account
is refused (`refused <file> — PRD <key>-<n>'s outbox is on the Omni page, which keeps no account yet:
it stays here`): keep `<out>` and name it and each account in the report, never dropped. Any other
refusal is reworded and relayed again, as written. `held · server unreachable since <time> · held,
not failed` keeps `<out>` whole: the wave ends **held**, naming it, and a re-run relays it.

**Step 5, the check,** adopts each relayed medium item on the server, by its id, and commits
nothing:

```bash
node .omni-loop/bin/omni.mjs adopt <item> --prd <key>-<n>
```

The plan repository's check (item 2) does not run: no plan repository holds the PRD. Item 3 runs as
written, in each touched target. Item 4 ticks each merged slice in its target PR's **Slices**
checklist only, keeping the `Part of <key>-<n>` line first; never mark any feature PR ready. The
report (step 6) opens with `PRD <key>-<n>: <page link>`, the `page:` line `omni prd` printed.

## One repository's part (`--only <owner/repo> --cap <k>`)

A **sub-session** is a session of its own, not a sub-agent, that `/omni:ultra-yolo`'s lead opens in
one target's checkout when sub-sessions are on (its step 3). It builds that repository's slices of
one wave, starting its own slice agents, and hands the rest back to the lead: it relays nothing,
adopts nothing and ticks nothing. Every step runs as written, with these differences.

- **Where it runs.** Its working folder is inside `<owner/repo>`'s own checkout (the clone of its
  feature branch), never the plan repository nor a folder above several repositories, so the
  instructions it reads are that repository's own (its `AGENTS.md` or `CLAUDE.md`, its playbook, its
  flow) and no file of the plan repository or of another target. Check it first:
  `gh repo view --json nameWithOwner --jq .nameWithOwner`, run in the folder, must print
  `<owner/repo>`; otherwise stop in one line, `<owner/repo>: not built: <folder> is not inside
  <owner/repo>'s checkout`, and write no result (the lead counts it failed).
- **Its kit.** `omni` is `node "$OMNI_KIT"` when `OMNI_KIT` is set: the target's own installed kit,
  else the lead's by its absolute path, which reads nothing of the plan repository. Without it,
  `omni` is the checkout's own `node .omni-loop/bin/omni.mjs`. It runs in the checkout, never in the
  plan repository.
- **Its wave** is the one its first message names (`PRD <prd> · wave <w> · <owner/repo> · slices …
  · cap <k>`). On a runner the line is all it gets: its wave is then the lowest wave still open
  among `<owner/repo>`'s rows.
- **The plan and the spec** are never read from a plan repository's folder. A product PRD's come
  through `omni dossier get <key>-<n> plan` and `… spec`, as **From a product** reads them. A
  repository PRD's are read with `gh` from the plan PR's feature branch: the plan repository is the
  one the target feature PR's `Part of <plan slug>#<n>` line names
  (`gh pr list --repo <owner/repo> --head <feature branch> --state open --json body`), and its
  `plan.md` and `spec.md` are the PRD's, read with `gh api` at that branch.
- **Step 1, the board,** grades only the rows whose repository is `<owner/repo>` and whose wave is
  its wave, as **From a product**'s step 1 grades them, from the target's pull requests.
- **Step 3** starts at most `<k>` slice agents at once, the rest as those return: the lead split
  `limits.parallelSteps` across the wave's sub-sessions, and `<k>` is this one's share. The prompt is
  as written.
- **Step 4** runs items 1 to 5 as written: a sub-PR merges only into `<owner/repo>`'s feature branch,
  through the gate, never into its default branch or a `--base-of` branch. Item 6, the relay, does
  not run: each slice's `<out>` goes into the result file. **Inline targets** run as written, the
  relay left out the same way.
- **Step 5 does not run:** the lead adopts, checks each touched target and ticks both feature PRs
  once every sub-session of the wave has written its result.
- **Step 6, the result file,** written last, once every slice of the wave in `<owner/repo>` has
  ended. It is one JSON object, every such slice in it once:

  ```json
  { "prd": "<the PRD, a number or <key>-<n>>", "wave": 2, "repo": "<owner/repo>",
    "slices": [
      { "slice": "s3", "status": "merged", "reason": null, "out": "<its scratch folder>" },
      { "slice": "s4", "status": "open", "reason": "gate: <the first reason>", "out": "<…>" },
      { "slice": "s5", "status": "failed", "reason": "<why>", "out": null } ] }
  ```

  `merged` is merged into the feature branch (or built inline); `open` is a sub-PR left open, with
  the reason the "not merged" table gives; `failed` is a slice that ended `red`, `stopped` or
  `blocked`, or was never claimed, with why. `out` is the slice's scratch folder, `null` when it
  wrote none. The file is `<tmp>/omni-sub-sessions/<prd>/wave-<w>/<owner>__<name>/result.json`,
  `<tmp>` being what `node -p "require('node:os').tmpdir()"` prints, the folder the lead reads. Write
  it to a file beside it first, then move it in place, so the lead never reads half of it. A
  sub-session that ends without it has failed, and every slice it held counts as failed.

  **On a runner** (`OMNI_JOB` set), the lead runs on another machine, out of the file's reach. The
  reply then ends with the result as record lines, one per line, each exactly as this prints it:

  ```bash
  node -e 'const t=Buffer.from(JSON.stringify(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))),"utf8").toString("base64url");const p=t.match(/.{1,400}/g)??[];p.forEach((s,i)=>console.log("omni sub-session "+(i+1)+"/"+p.length+" "+s))' <result file>
  ```

  A runner job whose reply carries no record line ends with no result, and fails.

The report then follows step 6 for this repository alone. A person may type into the sub-session at any time: the lead then waits for its
result with no time limit, and merges and relays nothing for it until the file is written.

## 1. The board

As `/omni:wave` step 1. Every row of `node .omni-loop/bin/omni.mjs board <prd> --json` carries
`repo` (the short name) and `slug` (`owner/name`); the frontier is already computed across
repositories. An `unreadable` row (its repository could not be read) is held, as a `blocked` one,
and so is every slice of a held target. With landings, the frontier holds, in each target, the
slices of that target's **current** landing only (`current: true`): a target's landing 2 is never
claimed before that target's landing 1 slices are all merged, and one target never waits on
another's. A row whose `repo` is the plan repository's own is built as
`/omni:wave` builds it, with none of the differences below.

## 2. Claim every slice first

As `/omni:wave` step 2, in each slice's target: `runnable` follows `/omni:pr --repo <slug>`'s
**Claim** mode (the claim commit in the clone, the draft sub-PR into the target's feature branch,
the `claimed` status comment there); `claimed-stale` is taken over with `--repo <slug>` on every
`gh` call. Once every claim is made, run `git -C <clone> switch --detach` in each clone, and
`git switch --detach` in the plan repository.

## 3. Dispatch, one agent per slice, all at once

On a runner (`OMNI_JOB` set), start at most `limits.parallelSteps`
(`node .omni-loop/bin/omni.mjs config limits.parallelSteps`) slice agents at once, the rest as
those return. As `/omni:wave` step 3, with this prompt for a target's slice:

> Build slice `<id>` of PRD <prd>, on feature branch `<feature branch>` of `<slug>`: follow
> `/omni:do-work --in-wave --target <repo>`. Its slice branch is already claimed in that target.
> Do not spawn subagents. Return only do-work's result JSON: no diffs, no logs.

Each result also carries `repo` and `out`, the scratch folder holding its items and its account.
Keep both: step 4 relays them.

## 4. Merge, one at a time

As `/omni:wave` step 4, with `--repo <slug>` on every `gh` call and git in the target's clone:

1. **Base.** The base must be the target's feature branch. **Never merge a PR whose base is the
   target's default branch,** or the branch `--base-of` names for it.
2. **Territory.** `gh pr diff <n> --repo <slug> --name-only`, against the row's `territory`: paths
   in the target. A breach is reported and never fatal, as there.
3. **Mergeable.** A conflict is resolved in a detached worktree of the clone, as there; the
   preflight it runs is the target's own, after its own setup, or none.
4. **Ready** through `/omni:pr --repo <slug>`'s sub-PR lifecycle; that skill owns `gh pr ready`.
5. **Merge, through the gate,** as `/omni:wave` step 4 item 6, with the target's rules. In the
   target's clone (**A target's flow**):

   ```bash
   (cd <clone> && node <plan repository root>/.omni-loop/bin/omni.mjs flow check merge --pr <n> --repo <slug>)
   ```

   `ok`: the merge command is its second line, which already carries `--repo <slug>`. `not ok`: do
   not merge; the sub-PR is left open with each reason, and the wave carries on, as there. The
   target holds no plan, so the gate reads the slice's territory as unknown: a `report` line says
   so (item 2 has already graded it), and a target whose `rules.subPr` says `territory: block`
   refuses it, which leaves it open for a person. A target with no committed config has no flow:
   run the gate from the plan repository instead,
   `node .omni-loop/bin/omni.mjs flow check merge --pr <n> --repo <slug>`.
   Then **point `wave.merge`**, read the same way in the clone:
   `(cd <clone> && node <plan repository root>/.omni-loop/bin/omni.mjs flow show wave.merge --path <p>)`,
   once per territory entry, each hook followed once, and `flow verdict` run the same way. The
   kit's step is the command the gate printed, never one written from memory.
6. **Relay.** In one detached worktree of the plan feature branch, kept for the whole wave (step 5
   commits it), run from its root:

   ```bash
   node .omni-loop/bin/omni.mjs item relay <out> --prd <prd>
   ```

   It moves every valid item and account of that slice into the PRD's outbox. Exit `2` names each
   refused file and its reason, and leaves it in `<out>`: reword it in place to meet the reason and
   relay again, each rewording counting toward `limits.attempts`. Still refused: keep `<out>`, name
   it and the file in the report, and never drop the decision.

The "not merged" table and its status comments apply as written, with `--repo <slug>`. A slice not
merged relays nothing; its `<out>` stays, named in the report.

## Inline targets

The board's `inlineRepos` (`omni board <prd> --json`) names each target the wave builds **inline**:
`wave.inlineBelow` is set (above `0`), the target holds fewer slices than it (its current landing's,
for a target of several landings), and none of its slices has a sub-PR. Each target is counted
alone: five targets of one slice each are five inline targets, so the PRD opens five pull requests,
its target feature PRs, and no sub-PR; a target of two slices, with `inlineBelow` at `2`, keeps its
sub-PRs. `inlineRepos` empty (or `wave.inlineBelow` at its default `0`): this section does not
apply and every step runs as written.

A slice whose `repo` is in `inlineRepos` skips steps 2 and 4 (no claim, no slice branch, no sub-PR,
nothing to merge) and is built by `/omni:do-work --inline --target <repo>` on its target's feature
branch. Slices of different targets share no branch, so they run side by side as in step 3; slices
of one target share one and run one after the other, in board order. Its prompt:

> Build slice `<id>` of PRD <prd>, inline on feature branch `<feature branch>` of `<slug>`: follow
> `/omni:do-work --inline --target <repo>`. Do not spawn subagents. Return only do-work's result
> JSON: no diffs, no logs.

The result carries `repo` and `out` as in step 3, with `branch` the feature branch and `prUrl`
`null`. Then, per built (`done`) slice, in this order:

1. **Territory.** `git diff --name-only <the feature branch before the slice>..<remote>/<feature branch>`
   in the target's clone, against the row's `territory`, as step 4 item 2 reads it. A breach is
   reported and never fatal.
2. **The built mark.** The plan repository cannot read a target's commits, only its pull requests,
   so the target's **feature PR body** names each built slice on a line of its own,
   `Omni-Slice: <id>`, which the board reads (`inlineSlicesInTargets`). Add that line with
   `gh pr edit <n> --repo <slug> --body-file <file>`, keeping the body's `omni sign footer` line and
   its **Slices** checklist. The slice's commits carry the same trailer, as `/omni:do-work --inline`
   writes it.
3. **Relay.** As step 4 item 6, the slice's items from `<out>`.

A slice that does not end `done` is not built: its feature PR body gets no `Omni-Slice` line, the
board still holds it, and the report says why, as `/omni:wave`'s inline wave does. Step 5 runs as
written for each touched target, and its item 4 ticks an inline slice in its target PR's **Slices**
checklist (`<title> — built inline`, no sub-PR number) and in the plan PR's. The report's sub-PR
column reads `inline`, the outcome `built`.

## 5. Check the wave together

1. **Adopt, then commit once.** In the plan repository's worktree of step 4, as `/omni:wave` step 5
   item 1: for every relayed item of rank `medium`, `node .omni-loop/bin/omni.mjs adopt <file>`,
   the file being its new path in the outbox. Commit the relayed items, the accounts and the ledger
   together, once for the wave:
   `chore(delivery): wave <n> of PRD <prd> — relay <r> items, adopt <k> medium decisions`, with your
   session's co-author trailer, then the `omni sign trailer` line.
2. **The plan repository's check:** its preflight, every command in `commands.checks`, then
   `node .omni-loop/bin/omni.mjs check all`, as there. Push `HEAD:<feature branch>` and remove the
   worktree.
3. **Each touched target,** in a detached worktree of its clone at its feature branch: its own
   setup, when it has one, then its own preflight, when it has one. A red setup: the wave is stuck,
   naming the target and quoting the failing line, counting toward no attempt, the target never
   edited to make it pass. A red preflight: fix it there, inside the PRD's slices only, each fix
   counting toward `limits.attempts`, and push to the target's feature branch. Still red: the wave
   is stuck, naming the target and the step. No preflight: nothing runs, its setup included; say
   `none — CI is the check`.
4. **Both feature PRs.** Tick each merged slice in its target PR's **Slices** checklist
   (`#<sub-PR> <title>`, `gh pr edit <n> --repo <slug> --body-file <file>`), and in the plan PR's
   (`<slug>#<sub-PR> <title>`), each body keeping its `omni sign footer` line. Rewrite the plan PR's
   status comment as `/omni:wave` step 5 item 4 does. Never mark any feature PR ready.

   **The `Merge after` lines.** Keep each consumer target's PR body carrying one
   `Merge after <owner/repo>#<n>` line for each provider target the plan makes it wait for (a slice
   blocked by a slice of another target), `<owner/repo>` being the provider's `<slug>` and `<n>` its
   target feature PR, in the plan's order, as `/omni:mega-bug-fix` writes them. Add a missing one
   with `gh pr edit <n> --repo <slug> --body-file <file>`, keeping the body's `Part of` line, its
   **Slices** checklist and its `omni sign footer` line, and writing no line twice.

## 6. Report

As `/omni:wave` step 6: the PRD's page first (run `node .omni-loop/bin/omni.mjs dossier link <n>`;
exit `0` gives `PRD <n>: <link>`, anything else
`PRD <n>: no page yet, https://github.com/<owner>/<repo>/issues/<n>`), then its table with one more
column, `repo`, after `slice`, and the sub-PR written `<slug>#<n>`. Below it, as there, plus: the
items relayed and any left in a scratch folder, each touched target's check, and every held target
with its reason. This is what `/omni:ultra-yolo` reads.

## Guardrails

- Merge only into a target's feature branch, or its landing's branch (or, for the plan repository's
  own slices, its feature branch), never into any repository's default branch or a `--base-of`
  branch, and never a landing PR. Check the base before every merge.
- **Never add `labels.outboxGo`,** and **never create a label in a target**: a missing one is a human
  step.
- **Never run a command in a target other than its own committed setup, then its own committed
  preflight** (beyond `git` and `gh`, the plan repository's own `omni` reading its flow, and its own
  hooks, followed only in its worktree).
- Merge only with the command `omni flow check merge` prints, after its `ok`: never a merge command
  written by hand.
- Every item ends up in the plan repository's outbox; a refused one is named, never dropped.
- Subagents never merge; one slice per worktree, branch and sub-PR; claim before you dispatch.
- Inline only for a target `inlineRepos` names: never claim, open a sub-PR or build side by side on one
  branch then, and never inline a target that already has a sub-PR (the board leaves it out).
- Under `--only`, touch no repository but `<owner/repo>`, start no more than `<k>` slice agents at
  once, and relay, adopt and tick nothing: those are the lead's.

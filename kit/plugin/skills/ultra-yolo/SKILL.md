---
name: ultra-yolo
description: Build a multi-repository PRD from its plan repository with nothing asked along the way — plan it first when it has no plan yet, as /omni:mega-brainstorm plans one, graded by omni plan check, then record each target that moved since the plan was read, clone every target and open its draft target feature PR, run /omni:ultra-wave until every slice is merged into its target's feature branch or nothing more can move, finish each target to ready with green CI, then run one outbox gate in the plan repository. Green gate — omni ship, commit, push, and the plan PR is marked ready last. Red gate — the plan PR stays draft with the questions posted, then, with answers.enabled on, it offers to take the answers here and carry on into /omni:ultra-yolo-fix. With a product PRD's id (<key>-<n>) it runs instead from any kitted checkout of a repository the product holds — waits on its approval, takes the plan through omni dossier get, opens one Part of <key>-<n> target PR per target, relays every item to the server, parks on held, refuses on drifted, and marks the target PRs ready once omni status <key>-<n> is green, with no plan PR. With sub-sessions on (omni session flag, read once), it is the lead and builds each wave through one sub-session per repository, opened inside that repository's checkout, then relays, adopts and ticks; off, it runs as before. With --base-of <owner/repo>=<branch>,…, which a mission sends, each named target's feature PR opens into that branch instead of its default branch, and its finish and its gate read it there. Never merges into any repository's default branch. Triggers on "ultra-yolo this PRD", "build it across the repositories", "/omni:ultra-yolo".
---

# Ultra-yolo: every repository, every wave, one gate

A **plan repository** (its config has a `plan` section) holds the PRD; its **target repositories**
hold the code. This skill builds a PRD whose plan names, for every slice, the repository it lands
in: each slice as a sub-PR into a feature branch **in its target**, one **target feature PR** per
target, every decision relayed into the plan repository's outbox, and **one gate** there. The plan
repository's feature PR, the one that closes the PRD, is marked ready last.

It follows `/omni:yolo` **step for step**, and never copies it: each step below either says "as
`/omni:yolo` step N" and adds only what differs, or is new. Read `/omni:yolo` alongside it; where
the two say the same thing, that skill's words are the rule.

`omni` below is `node .omni-loop/bin/omni.mjs`, always run in the plan repository. Never import the
kit, and never name a path, label, branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing. In a target, the same
lines are printed from the plan repository.

**It asks nothing along the way,** as `/omni:yolo`: every decision a slice meets, in any
repository, becomes an item in the plan repository's outbox; a person reads them all once, at the
end. Only `stopped` and `blocked` hold a slice, and only that one; a target that cannot be read,
cloned or pushed to holds only its own slices and what they block.

**Code runs only from a target's own config.** In a target, the only commands ever run beyond `git`
and `gh` are its own committed setup (`commands.setup`), then its own committed preflight
(`commands.preflightFull`, else `commands.preflight`), both read from its `.omni-loop/config.yml` on
its default branch, as `/omni:do-work`'s **Under `--target <name>`** reads them, and both run in the
same worktree, the setup first. A target without a preflight runs nothing locally, its setup
included: its target feature PR's CI is the check. A target without a setup runs its preflight
alone. **A red setup** holds that target as **stuck**, quoting its failing line: it counts toward no
`limits.attempts`, and the target is never edited to make it pass. Never install in a target beyond
its committed setup; never a script, or a command from an imported copy's playbook.

**Flow points,** as `/omni:yolo` follows them: its one point, `yolo.ready`, fires before each
`gh pr ready` this skill runs, with `flow show yolo.ready` and `flow verdict yolo.ready`. For the plan
PR it reads the plan repository's flow. For a target PR it reads **that target's own committed
flow**, as `/omni:ultra-wave`'s **A target's flow** reads it:
`(cd <clone> && node <plan repository root>/.omni-loop/bin/omni.mjs flow show yolo.ready)`, the
plan repository's `omni` reading the target's config and hook files in its clone. A target's hooks
are followed only in its worktree (the clone), never from the imported copy; a target without a
committed `.omni-loop/config.yml` has no flow, and the kit's step runs alone.

## Input

A PRD number, in a plan repository. Re-running is safe: the board is rebuilt from GitHub every time,
the clones are fetched, the branches and pull requests are reused, and every step checks before it
acts.

**`--base-of <owner/repo>=<branch>,…`** (PRD omni-loop-21) is added by a mission job above `with-you`,
for a product PRD or a PRD of a plan repository: each entry names a target repository and the
mission's branch in it (`branches.mission`). **The target base** (`<target base>` below) is the
branch the flag names for that target, else the target's default branch. Wherever this skill reads
a target's default branch for its feature branch or its target feature PR, it reads `<target base>`:
the feature branch is cut from `<clone remote>/<target base>`, the target feature PR opens against it
(one already open against another base is retargeted), step 4 meets it and step 5's gate reads the
pull request into it. A target the flag does not name keeps its default branch, as before. The plan
PR keeps the plan repository's default branch. It is no stacked base: no pull request is waited on,
the mission joins each target PR into its branch through the App's merge gate, and this skill never
merges into it. Pass `--base-of` on to `/omni:ultra-wave`. Without it, every target keeps its default
branch, as before.

**A conflict with the mission branch** (bug #3427). Once another PRD joined the mission branch, the
App's merge may be refused for a target PR's conflicts with it. The mission then sends this same line
again, once per head of that branch: every slice is merged already, so the run reaches step 4, whose
item 1 merges `<clone remote>/<target base>` into the feature branch and resolves the conflict, then
its preflight, push and CI as written. A conflict it cannot resolve with confidence is **stuck**, as
item 1 says, and a person takes it. Every `omni` still runs from the checkout the run started in, and
the merge only in the target's own clone.

Its value is read before any branch, clone or pull request: one `<owner/repo>=<branch>` entry per
target, separated by commas. A value that names no repository, an entry not of that shape, a
repository that is no `owner/name`, a branch git refuses (`git check-ref-format --branch`) or a
repository named twice stops the run in one line, `--base-of <value>: <why>`, `<why>` naming the
entry. In step 2, an entry that names no target of the plan is said once,
`--base-of names <slug>, which is no target of PRD <n>: left out`, and the run carries on. A named
branch missing on the target's remote
(`git -C <clone> ls-remote --exit-code --heads <clone remote> <target base>` fails) holds that
target, `<slug>: base <target base> not found on <clone remote>`, its slices not claimed: a mission
branch is the mission's to cut, never this skill's.

## Step 0

1. Run `node .omni-loop/bin/omni.mjs config`. If it fails, say so in one line and stop. Keep the
   JSON, as `/omni:yolo` step 0 keeps it. `--base-of`, when given, is read first (**Input**).
   Given a product PRD's id (`<key>-<n>`, as `mobile-12`), follow **From a product** below from
   here on, a plan section or not. Otherwise it must have a
   `plan` section; otherwise stop in one line:
   `not a plan repository: /omni:yolo <n> builds a PRD of this repository`.
2. **An ordinary PRD stops here.** Run `node .omni-loop/bin/omni.mjs prd <n>`. When it prints no
   `repos:` line, stop with exactly one line, before any branch, clone or pull request:

   ```text
   PRD <n> is an ordinary PRD: /omni:yolo <n>
   ```

   Read the same way the `omni prd <n>` of step 1, which reads the plan on the feature branch.
   A PRD with no plan yet (its folder holds no `plan.md`, on the feature branch or, with none yet,
   on the default branch) has no `repos:` line either: it is not stopped here, but planned in step
   1, which runs this check again once the plan is written.
3. The briefing (`node .omni-loop/bin/omni.mjs session start`), then
   `node .omni-loop/bin/omni.mjs kb status` once, as `/omni:yolo` step 0 runs them. A sync status other than 🟢 in the output's `sync` block is said to the person in one line, with its fix, and the run carries on.
4. **Sub-sessions, read once** (PRD omni-loop-36). Run
   `node .omni-loop/bin/omni.mjs session flag` (for a product PRD,
   `node .omni-loop/bin/omni.mjs session flag --product <key>`), print its line as is, and keep what it
   said for the whole run, never reading it again. `sub-sessions: on (…)`: the run is the **lead**,
   and step 3 builds each wave through sub-sessions; run `node .omni-loop/bin/omni.mjs session opener`
   once and print its line (`opener: <t3|warp|tmux|headless|runner> (…)`), where every sub-session
   of the run opens. Anything else, `sub-sessions: off (…)` or `sub-sessions: off · <why>` (a page it
   could not read), and the run is as written, with no sub-session anywhere.

## From a product (`<key>-<n>`)

A **product PRD** (◆, PRD 1548) lives on its product on the Omni page, and in no repository: its id
is the product's key and a counter, `mobile-12`, its spec and plan are its dossier's versions, and
its outbox is rows on the server. This run starts from any checkout of a repository the product
holds that has the kit installed, a plan repository or not, and writes nothing in that checkout: no
PRD issue, no feature branch, no commit, no outbox file, no phase-0 PR and **no plan PR**. Its code
lands as one target feature PR per target, each saying `Part of <key>-<n>`; the one gate is
`omni status <key>-<n>`, read from the server, and the target feature PRs are marked ready last.
Every step below runs as written, with these differences.

**Step 0.** Remember the product the id names, then read where the PRD stands:

```bash
node .omni-loop/bin/omni.mjs product use <key>
node .omni-loop/bin/omni.mjs prd <key>-<n>
```

It always exits 0 on a PRD the page holds: gate on its `state:` line, which a product PRD's
`birthplace: server` and `approval:` lines follow. No `birthplace: server` line, or exit 1 (`no PRD
<key>-<n> on the Omni page`, no sign-in, dossiers off): stop on the line it printed.

| `state:` | what the run does |
|---|---|
| `inbox` | approved on its page, every pinned file as approved: go on |
| `prd` | **it waits on approval.** Print its `approval:` line once, then read `omni prd <key>-<n>` again once a minute (a background `sleep 60` between reads), up to 60 minutes or the `--timeout` the person gave. `inbox`: go on, without being typed again. Still `prd`: end held on `held: PRD <key>-<n> still waits for approval after <minutes> min: <page link>`, nothing built. Never approve it: an approver of the product does, on its page |
| `drifted` | **refuse:** stop on its `approval:` lines (`≠ <file> · voided by <login>'s push … · ✗ refuse · approve again: <link>`). No slice is claimed and nothing is built while the PRD is drifted |
| `unreachable` | **park on held:** stop on `server unreachable · held, not failed`. Nothing is built on a copy the run cannot verify; run this again once the server answers |
| `refused` | stop on its `approval:` line |

Read it again before every wave (step 3): a push that voided the approval between waves refuses the
next wave, and a server gone quiet parks it.

**Step 1, the plan,** is the dossier's, never a folder:

```bash
node .omni-loop/bin/omni.mjs dossier get <key>-<n> plan
```

It writes the latest plan to a scratch file outside every repository and prints its path, then
`sha256 <hash>`: read the plan from that path, and the spec the same way
(`omni dossier get <key>-<n> spec`). `held · server unreachable · held, not failed` parks the run as
`unreachable` does above. `none` (no plan on the page yet) stops the run in one line,
`PRD <key>-<n> has no plan on its page: /omni:mega-brainstorm --product <key> plans it`, since a
product PRD's plan is approved with it. `omni plan check`, `omni plan moved` and
`omni plan landings` read a repository's PRD only: none runs, the hand-off names each as not run,
and a plan of more than one landing (a `## Landings` table) is held in one line,
`PRD <key>-<n> has <k> landings: a product PRD lands in one feature PR per target`.
There is no plan PR to find, label or comment on.

**Step 2, the targets,** are the plan's `## Repositories` rows. Each one's `owner/name` is the one
`node .omni-loop/bin/omni.mjs targets --json` lists when the config has `plan.product`, otherwise the
one the spec's `## Repositories` names; a row with neither is **held**. Before any clone, read each
target's phase-0 flag:

```bash
node .omni-loop/bin/omni.mjs product phase0 <slug>…
```

A target that is not `phase0: server` is **held**, its line printed as is. Each clone is
`<worktrees>/targets/<name>@<prd>`, `<prd>` being `<key>-<n>`, under the `<worktrees>` of this
checkout, and every branch shape (`branches.feature`, `branches.slice`) is filled with the PRD's id,
`<key>-<n>`, as its topic.
Item 3's empty commit names `<key>-<n>` in place of `<plan slug>#<n>`, and item 4's body starts
with exactly one line,

```text
Part of <key>-<n> · <page link>
```

the page link being the `page:` line `omni prd <key>-<n>` printed: that line is what makes the
omni-loop App post `omni/approved` and the outbox check on the target PR, read from the product PRD
on the server. Open it as written:

```bash
gh pr create --repo <slug> --draft --base <target default branch> --head <feature branch> --body-file <file>
```

Under `--base-of`, a named target's opens with `--base <target base>` in place of
`--base <target default branch>` (**Input**), and step 2 item 4 retargets one already open.

**Step 3, the waves,** run `/omni:ultra-wave <key>-<n>` (its **From a product**), the approval read
again before each. A slice its board reads `dropped` (a person's answer dropped it, bug #3468) counts
as merged: it is never built again, and no wave waits on it. With sub-sessions on, each wave goes through step 3's **With sub-sessions on**,
its relay and adoption on the server as **From a product** relays and adopts.

**Step 4, finish each target,** runs items 1 to 4 as written, keeping the `Part of <key>-<n>` line
first. Item 5 waits for the gate: no target feature PR of a product PRD is marked ready before
step 5 reads it green.

**Step 5, one gate,** on the server:

```bash
node .omni-loop/bin/omni.mjs status <key>-<n>     # exit 0 green, 1 red or held
```

**Into a mission branch** (`--base-of`, bug #3363), the gate is read into it:
`node .omni-loop/bin/omni.mjs status <key>-<n> --into <target base>`. There a high item the
mission's fleet answered for that branch counts as answered (BR-PRODUCT-145); it stays open on the
page for a person, and the gate read with no `--into` still holds it.

No outbox comment is posted (`omni comment` is not run): the questions are answered on the
product's **Questions** tab, or here. There is no `omni ship`, no release note and no plan PR body.

- **Green, every target's CI green:** **The gate reads each target PR's base** first, as step 5
  says. Then mark each target feature PR ready, at point `yolo.ready` read in its clone, as step 4
  item 5 says: `gh pr ready <n> --repo <slug>`, in merge order. **This is the
  only place a product PRD's target feature PR is marked ready,** and nothing in any plan repository
  is opened, edited or marked ready.
- **Green, but a target's CI is not green:** every target PR stays draft; the run is **held** by
  that target.
- **Red** (`<k> open item(s)`): every target PR stays draft; the questions wait on
  `<product> › Questions`.
- **Held** (`held · server unreachable since <time> · held, not failed`): every target PR stays
  draft, and the run is parked on held, never failed.

**Answer here, when the gate ends red,** as written, with the server's verbs: the questions are
`node .omni-loop/bin/omni.mjs answers ask <key>-<n>`, and the picks are settled on the server with
`node .omni-loop/bin/omni.mjs answers post --prd <key>-<n> --answers <file>`, which prints one line
per question, `<k>: <item> settled as "agreed"` (or `"drifted"`). Then read the gate again: green
goes on as above. A drifted answer carries on into `/omni:ultra-yolo-fix <key>-<n>`'s **From a
product**, in this run.

**Step 6, the hand-off,** opens with `PRD <key>-<n>: <page link>` (`omni dossier link` reads a
repository's PRD only), then the report per target. Its green **What is next?** has no plan PR:

```markdown
**What is next?**

1. Merge the target pull requests, in this order, each once its CI is green:
   <slug>#<n> (https://github.com/<slug>/pull/<n>), then <slug>#<n> (…)
   → PRD <key>-<n> is shipped once the last one merged.

Merging them is yours. To keep every one green, conflict-free and its review comments handled,
start a fresh session (in Claude: `/clear`), or open a new terminal, then run:

/omni:mega-pr-care <key>-<n>
```

The red ending names `<product> › Questions` and its last line is `/omni:ultra-yolo-fix <key>-<n>`;
the held ending's is `/omni:ultra-yolo <key>-<n>`.

**Whether a blocker landed** (bug #3371). Each PRD `<key>-<m>` the spec's `blocked-by` names (or the
plan says it builds on) is checked against the base it builds on, in each target the plan names: fetch
`<target base>` first (`git fetch <remote> <target base>`, in the clone or in this checkout), then run

```bash
node .omni-loop/bin/omni.mjs prd <key>-<m> --landed-in <remote>/<target base> --repo <slug> [--clone <clone>]
```

It reads the blocker's merged pull requests (those saying `Part of <key>-<m>`, and the mission pull
request that merged their base onward) and whether one merged into that base's branch, or its merge
commit is in that base: a mission replays its branch, so a target PR merged into it counts though its
merge commit is gone (bug #3437). Exit 0
(`landed: yes · …`) is landed; so is the blocker's own page state reading `state: shipped`. A blocker
whose work merged into an earlier mission's branch, that mission's pull request then merged into the
default branch the base was cut from, is landed. Its page state reading `inbox` never makes it not
landed, and never guess a folder, a file or a path the blocker would add: only its merged work counts.
Exit 1 (`landed: no · …`) in every target is not landed; `landed: unknown · gh failed: …` is a read to
retry once, then not landed, its line quoted.

**Held on other PRDs** (bug #3345). A run that builds nothing because the spec's `blocked-by` or the
plan waits on PRDs not yet in the base it builds on (**Whether a blocker landed**) ends held, with
this line on its own just before its last line, each PRD by its id:

```text
held: PRD <key>-<n> waits on PRD <key>-<m>, PRD <key>-<k> · <page link>
```

A mission reads it: it sends the build again once each named PRD joined its branch.

**A stop on a person offers the mission** (PRD omni-loop-21). When the run stops on a person, the
PRD having no plan on its page, still waiting for approval (`held: PRD <key>-<n> still waits for
approval …`), drifted, refused, or its gate ended red, its stop line, as printed above, ends with the
one command that hands the PRD to a fleet:

```text
<stop line> · or hand it to a fleet: /omni:mission --prd <key>-<n> --level alone
```

The reply's last line stays the ending's own. A stop no person resolves (`server unreachable · held,
not failed`, a target's CI not green) offers nothing. The run stops as before and never runs
`/omni:mission`: starting the mission stays the Start button on its page, pressed by a person.

## 1. The plan repository

As `/omni:yolo` steps 1 and 2, on the plan repository: find the draft **plan PR** (the feature PR
`/omni:mega-brainstorm` opened), switch the clean checkout detached to its feature branch, read
`omni prd <n>` there (state `inbox`; `shipped` with the plan PR still a draft resumes at step 5,
green path, item 4). One difference: a PRD with no `plan.md` or no plan PR is planned first (**A
PRD with no plan**, below). Add `labels.inProgress` to the plan PR and rewrite its status comment, as
there.

**A PRD with no plan** (a roadmap writes every spec up front and each plan just in time, so a PRD can
reach this skill with its spec merged and no plan) is planned here, before its first wave, the way
`/omni:mega-brainstorm` plans one, with nothing asked:

1. Read the spec's `## Repositories` (for a PRD of a roadmap without one, the repositories its row
   of `roadmap.md` names): the target repositories the PRD lands in. Then, as
   `/omni:mega-brainstorm` step 3, a shallow read-only clone of each in a scratch folder
   (`mktemp -d`), its head the `read at` of that repository's row; **nothing runs in it**. A target
   that cannot be cloned stops the run in one line naming it: a plan is never written on a
   repository it could not read.
2. As `/omni:mega-brainstorm` step 8: follow `/omni:plan <n>`, its paragraph **In a plan
   repository** filling the `repo` column and the `## Repositories` table, and point `plan.slice`
   read per repository (`flow show plan.slice --repo <name>`), its hooks followed as planning
   guidance only. It cuts the feature branch, commits `plan.md` there, signed, and opens the draft
   plan PR, its **Slices** checklist grouped by repository.
3. `node .omni-loop/bin/omni.mjs plan check <n>` must be green; fix the plan until it is, every
   rule it names included (a slice in a read-only target, a consumer blocked by its provider). It
   prints each wave with the repository beside each slice.
4. Delete the scratch folder, then run `node .omni-loop/bin/omni.mjs prd <n>` again on the feature
   branch. No `repos:` line now means the plan lands in this repository alone: stop with exactly
   one line,

   ```text
   PRD <n> is an ordinary PRD: /omni:yolo <n>
   ```

`/omni:plan` may return `needs clarification`: the run stops there, with its question posted on the
PRD's issue, its first line `<!-- omni-needs-clarification -->` as `/omni:plan` writes it, and
nothing is built. Otherwise carry on below with the plan PR it opened.

Then read what moved since the plan was written:

```bash
node .omni-loop/bin/omni.mjs plan moved <n> --json
```

Each `moved` target becomes one **medium** outbox item, raised in the plan repository with
`omni item new --prd <n> --slice <the target's first slice> --file <file> --json` (slug
`<target>-moved`, no flag set, so the kit ranks it medium): the question is whether the plan still
holds, the decision is that the build goes on on the target's default branch today, and `gaps`
lists the changed files it printed. A moved target is never a stop. Adopt it
(`node .omni-loop/bin/omni.mjs adopt <file>`), commit it on the plan feature branch as
`chore(delivery): PRD <n> — <k> targets moved since the plan was read`, and push. An `unreachable`
target is held (step 2). A re-run that finds the item already there raises none again.

**A target whose flow moved** is reported as one that moved. Run
`node .omni-loop/bin/omni.mjs targets --json`: each imported target whose `state` is `stale` and whose
`detail` starts with `flow moved since read at` gets the same medium item, slug
`<target>-flow-moved`: the question is whether the plan still meets that target's rules, the
decision is that the build goes on under the target's committed flow (which every point in that
target reads), and `gaps` holds the detail. It is adopted and committed with the moved targets'
items, and is never a stop.

## 2. The targets

Read `## Repositories` from the plan, and each target's `owner/name` from the board
(`node .omni-loop/bin/omni.mjs board <n> --json` gives every slice its `repo` and `slug`). For
each target row, the plan repository's own row excepted:

1. **The clone.** A full clone at `<worktrees>/targets/<name>@<prd>` of the plan repository, one
   per PRD, so two PRDs built at once never share a clone's HEAD (`<worktrees>` is
   `omni config worktrees`, taken from the plan repository's main checkout: the folder holding
   `git rev-parse --path-format=absolute --git-common-dir`, so a run in a worktree finds the same
   clones): `gh repo clone <slug> <path>` when it is missing, `git -C <path> fetch --prune` on every
   run. When `git check-ignore -q <path>` fails, append the path to `info/exclude` under that
   common git folder, never to a committed file.

   **On a runner** (`OMNI_JOB` set), the clone is `<worktrees>/targets/job-<id>/<name>` instead,
   `<id>` being the value of `OMNI_JOB`: a folder of the job's own, so two jobs never share a clone.
   Every later mention of `<worktrees>/targets/<name>@<prd>` reads as that path. Off a runner the
   folder is as above. **A target the token does not reach:** when `gh repo clone` or the fetch of
   a target fails on a runner, stop the job at this step, push nothing for that target, and end on
   the line `install the Omni GitHub App on <owner/name>`, naming that repository.
2. **The default branch** is the target's own:
   `gh repo view <slug> --json defaultBranchRef --jq .defaultBranchRef.name`. Never
   `repo.defaultBranch`. Its **base**, `<target base>`, is the branch `--base-of` names for it, else
   that default branch (**Input**).
3. **The feature branch** is the plan repository's `branches.feature`, filled with the PRD's topic.
   Reuse it when the clone's remote has it. Otherwise cut it from `<clone remote>/<target base>` in a
   detached worktree of the clone, make one empty commit so a pull request can open
   (`git commit --allow-empty -m "chore(<topic>): open the feature branch of <plan slug>#<n>"`,
   signed as above), push it, and remove the worktree.
4. **The target feature PR.** Reuse the open one
   (`gh pr list --repo <slug> --head <feature branch> --state open --json number,isDraft,body,baseRefName`);
   one whose `baseRefName` is not `<target base>` is retargeted,
   `gh pr edit <n> --repo <slug> --base <target base>`.
   Otherwise open it as a draft, through `/omni:pr --repo <slug>` (the feature kind), with
   `gh pr create --repo <slug> --draft --base <target base> --head <feature branch> --body-file <file>`.
   Its body starts with `Part of <plan slug>#<n>` (the plan repository's `repo.slug`), lists that
   target's slices as a **Slices** checklist, and ends with the `omni sign footer` line. Labels
   follow `/omni:pr --repo`: one missing there is a human step, never created. That `Part of` line
   is what makes the omni-loop App pass the target's outbox check, linking the plan PR, rather
   than grade the PRD there: the one gate is the plan PR's (`/omni:pr --repo`).

   **The `Merge after` lines.** A consumer target's pull request body carries one
   `Merge after <owner/repo>#<n>` line for each provider target the plan makes it wait for (a slice of
   this target blocked by a slice of another target): `<owner/repo>` is the provider's `<slug>` and
   `<n>` its target feature PR, one line per provider, in the plan's order, as `/omni:mega-bug-fix`
   writes them, after the `Part of` line. A target that waits for none gets no line. A provider's
   target feature PR must exist first, so open the providers' before the consumers'.

**A plan of more than one landing** (`node .omni-loop/bin/omni.mjs plan landings <n> --json` lists
more than one) is delivered per target as that target's own chain of landings, each built as
`/omni:yolo`'s **Landings** says. For each target, read its chain:

```bash
node .omni-loop/bin/omni.mjs plan landings <n> --repo <name> --json
```

It keeps only the landings with a slice in that target, numbered within it: a target with slices in
one landing has one feature branch, `branches.feature`, and one target feature PR with no suffix, as
above; a landing with no slice in a target gets no branch and no pull request there. With more than
one landing there, item 3 cuts each landing's `branch` (landing 1 from `<target base>`,
landing k from landing k-1's branch, each with its empty commit when new), and item 4 opens one draft
target feature PR per landing: base its `base` (`<target base>` for landing 1), title the PRD's
title with its `titleSuffix`, body `Part of <plan slug>#<n>`, then its `mergeAfterLine` when it has one, then the **Slices** of that
landing in that target, then the `## Landings` overview of that target's chain, then the
`omni sign footer` line. Each is opened through `/omni:pr --repo <slug>`, so the target's own
`pr.open` point (its flow, `pr.openWith` included), read in its clone, decides how it opens. A re-run reuses every branch and PR.

A target that cannot be cloned, fetched or pushed to, or whose pull request cannot open, is
**held**: name it and the reason, and carry on. Its slices are not claimed; they and what they block
wait for a re-run.

## 3. Loop the waves

As `/omni:yolo` step 3, with `/omni:ultra-wave <n>` in place of `/omni:wave <n>`, `--base-of` passed
on when given, and the same stop table. A slice `unreadable` on the board (its repository could not
be read) holds like a `blocked` one, naming its repository. Refresh the plan checkout, as `/omni:yolo` step 1 items 1–2, and fetch
each clone before every board read.

**With sub-sessions on** (step 0 item 4), each wave is built through one **sub-session** per target
repository with slices in it: a session of its own, opened inside that repository's checkout, that
runs `/omni:ultra-wave <n> --only <owner/repo> --cap <k>` (its **One repository's part**) and starts
that repository's slice agents itself. The lead keeps everything else. For each wave:

1. **The wave** is the lowest wave still open on the board (`omni board <n> --json`, or, for a product
   PRD, graded as `/omni:ultra-wave`'s **From a product** step 1 grades it).
2. **Open and follow.** From the plan repository's root (for a product PRD, this checkout), run
   `node .omni-loop/bin/omni.mjs session wave <n> --wave <w>`, adding `--plan <file>` for a product
   PRD (the path `omni dossier get <key>-<n> plan` printed). It opens one sub-session per repository
   with slices in the wave, all at once, each inside that repository's checkout and refused anywhere
   else (`<repo>: not opened: <folder> is not inside <repo>'s checkout`), splits
   `limits.parallelSteps` across them as their caps (one repository past the cap waits for a free
   one), follows each through its transcript and its result file, and prints one line per event:
   `wave <w> · <repo>: sub-session opened in <opener>`, `<repo>: s3 merged, s4 left open (gate)`,
   `<repo>: taken over by <login>`, `<repo>: done`, `<repo>: failed · <why>`. Print each line as it
   comes. It ends on `wave result: <file>`. Run it in the foreground; when the shell moves it to the
   background past its time limit, read its output in this turn until it prints that line.
3. **Taken over.** A message in a sub-session the lead did not send marks it `taken over by <login>`:
   a person is working in it. It then has no time limit, and nothing is merged or relayed for it
   until it writes its result. Never type into it, and never close a thread, tab or window a
   sub-session opened: the person may be reading it.
4. **Failed.** A sub-session that ends with no result file, or whose transcript stays silent past
   `limits.claimStaleMinutes`, fails: its slices count as failed slices, as `/omni:ultra-wave`'s
   do, their claims go stale and the next wave retries them, up to `limits.attempts`.
5. **Built here instead.** A repository the command could not open (`<repo>: not opened: …`), and
   every repository of a wave that exits 1 (`no <kind> opener in this kit yet`), is built in this same
   wave by the lead as written above, `/omni:ultra-wave <n>` with that repository's slices only.
6. **Relay, adopt and tick,** once every sub-session of the wave has written its result: the file the
   command printed holds the wave's one result, each slice `merged`, `open` with its reason or
   `failed` with why, beside its `out` folder. As `/omni:ultra-wave` step 4 item 6 onward: relay each
   merged slice's `out` (`omni item relay <out> --prd <n>`), then its step 5 (adopt the medium items,
   commit once, the plan repository's check, each touched target's check, tick both feature PRs),
   then its step 6's report, its rows read from that result. A slice left open keeps its sub-PR and
   its `out`, named in the report, as one not merged there.
7. **Only into a target's feature branch.** A sub-session merges a sub-PR only into its target's
   feature branch (N-PRODUCT-15). Before ticking, read each merged slice's sub-PR
   (`gh pr view <n> --repo <slug> --json baseRefName --jq .baseRefName`): one whose base is not that
   feature branch is never ticked, and the run is **stuck** on it, naming the pull request.

Then the next wave, as written. The stop table and every step after this one run as written.

## 4. Finish each target

For each target with a slice merged into its feature branch, in a detached worktree of its clone at
`<clone remote>/<feature branch>`:

1. **Meet its base,** as `/omni:yolo` step 4 item 1: `git merge <clone remote>/<target base>` when
   it is not an ancestor (`<target base>` is its default branch unless `--base-of` names it). A
   conflict you cannot resolve with confidence: `git merge --abort`; the target is **stuck**, naming the files.
2. **Its setup, then its preflight,** only when it has a preflight (above): its committed setup
   first, when it has one, in this worktree. A red setup: the target is **stuck**, quoting the
   failing line, counting toward no attempt, the target never edited to make it pass. Then the
   preflight. Red in the PRD's slices: fix it here, each fix counting toward `limits.attempts`;
   never edit code outside the PRD's slices. Red for want of an install or a tool its setup does not
   give: never install in a target beyond its committed setup; name it as a human step and let its
   CI decide. Still red after the attempts: the target is **stuck**.
3. `git push <clone remote> HEAD:<feature branch>`, then remove the worktree.
4. **The body:** tick its merged slices, fill **Summary**, **Verified** (its preflight and its
   result, or `none — CI is the check`), **Risk and rollback** and **Reviewer focus**, in the shape
   `/omni:pr` owns (`gh pr edit <n> --repo <slug> --body-file <file>`), keeping the
   `Part of` line first and the `omni sign footer` line last.
5. **Ready,** once step 5's **The gate reads each target PR's base** holds, at point `yolo.ready`
   read in the target's clone (**Flow points**): every `before` hook, then
   `gh pr ready <n> --repo <slug>` as `/omni:pr`'s **Ready after a push waits for the push's run** says (item 3 just pushed), then every `after` hook; a `not ok` leaves the target
   PR in draft and the target **stuck**, naming the hook. Then follow `/omni:pr --repo <slug>`'s lifecycle until
   its CI is green or it is stuck. This is the only place a target feature PR is marked ready.

   **Held by a provider.** A consumer target's PR carries its `Merge after` lines (step 2), so run
   `node .omni-loop/bin/omni.mjs hold <owner/repo>#<n> --json` from the plan repository before `gh pr ready`, and follow it as
   `/omni:pr`'s **Held by a provider** says: each probe it names through
   `flow show merge-after.served` and `flow verdict merge-after.served`, ready only when every row
   is clear or passes. Held, it **stays a draft**, its status comment saying
   `waiting for <owner/repo>#<n> to be served: <why>`, and is not stuck: the run carries on with the
   other targets, and the plan PR waits, as for a landing whose previous one is open, until it is
   ready or merged (`/omni:mega-drive` reads the hold again each tick). A `fail` raises one high
   outbox item naming both pull requests, in the plan repository's outbox.

**Landings in a target.** Each landing of a target's chain is finished on its own branch, items 1
to 4 (item 1 meets its base: the previous landing's branch while that one is open,
`<target base>` once it has merged), and item 5 marks it ready only under `/omni:yolo`'s ready rule,
**within that target**: its slices merged into its branch, its CI green, and the previous landing's
PR **in that target** merged (`gh pr view <previous> --repo <slug> --json state --jq .state` prints
`MERGED`), never another target's. A landing whose previous one is still open stays in draft, its
status comment saying which merge it waits for, and the run carries on with the next landing and
the other targets. The plan PR then waits, below, until every target landing PR is ready or merged.

A stuck target keeps its target PR in draft with `/omni:pr`'s stuck comment, and holds the plan PR
in draft. The plan repository's own slices, when it has any, finish as `/omni:yolo` step 4 items
1–5 in a detached worktree of the plan feature branch.

## 5. One gate

**The gate reads each target PR's base.** Before any target feature PR is marked ready (step 4
item 5, or **From a product**'s step 5), and again at this gate,
`gh pr view <n> --repo <slug> --json baseRefName --jq .baseRefName` must print `<target base>`
(**Input**). One that prints another base is retargeted
(`gh pr edit <n> --repo <slug> --base <target base>`), then its CI and its outbox check are read
again on the pull request into that base: those are the ones the gate reads. Into a mission branch,
the App's outbox check counts an item the fleet answered as answered; into a default branch, it
holds that item until a person answers (BR-PRODUCT-145).

In a detached worktree of the plan feature branch:

1. **The plan PR's body,** as `/omni:yolo` step 4 item 6, with one more section: **Target pull
   requests, in merge order**, one line per target PR, `<slug>#<n> — <state>, CI <green | red |
   running>`. Merge order is the earliest wave among each target's slices, then the order of
   `## Repositories`; for a plan of several landings, the plan's landing order first, each target's
   landing PRs in their own order, each line naming its landing (`landing <k>/<K> <name>`). Tick
   every merged slice in the grouped **Slices** checklist as `<slug>#<sub-PR> <title>`: grouped by
   target, then, for a plan of several landings, by landing within each target.
2. The outbox on the plan PR, then the gate, as `/omni:yolo` steps 4 item 7 and 5:

   ```bash
   node .omni-loop/bin/omni.mjs comment --prd <n> --pr <plan PR>
   node .omni-loop/bin/omni.mjs status <n>     # exit 0 green, 1 red
   ```

- **Green, and every target PR ready with green CI** (for a plan of several landings: every
  target landing PR ready with green CI, or already merged): `/omni:yolo` step 5's green path, as written:
  the release note, `omni ship`, commit, push, then `gh pr ready <plan PR>` at point `yolo.ready`,
  the plan repository's, as `/omni:yolo` step 5 item 4 runs it. **This is the only
  place the plan PR is marked ready,** and always after every target PR.
- **Green, but a target PR is not ready or its CI is not green:** the plan PR stays draft; do not
  ship. The run is **held** by that target.
- **Red:** `/omni:yolo` step 5's red path: the plan PR stays draft with the questions posted.

Then release as `/omni:yolo` step 6 does, on the plan PR, with `slices: <merged> / <total> merged`
across every repository.

**Answer here, when the gate ends red.** Skipped when `OMNI_UNATTENDED` is set (a runner job, with
nobody to answer): offer no "answer here", ask no question, and end red with the plan PR in draft
and its questions posted, as `/omni:yolo` does. Otherwise `/omni:yolo` step 6's last part, as written, with one
difference: **Carry on** follows `/omni:ultra-yolo-fix` steps 2 to 7 in this same run, and ends with
its step 8's hand-off. A re-run of `/omni:ultra-yolo <n>` that reaches a red gate while the plan PR
already carries a person's answers below its outbox comment carries on the same way, without the
opening question.

## 6. Hand off

As `/omni:yolo` step 7: the report, then its three blocks. The report opens with the PRD's page:
run `node .omni-loop/bin/omni.mjs dossier link <n>`; exit `0` prints `PRD <n>: <link>`, anything
else `PRD <n>: no page yet, https://github.com/<owner>/<repo>/issues/<n>` (the plan repository's).
It adds, per target: its target PR, its base, its state and CI, its slices merged out of total, and
any target held or stuck with its reason. Under `--base-of`, a target PR into a mission branch is the
mission's to join, never a person's to merge: **What is next?** lists it as
`<slug>#<n> (…): joined by the mission into <target base>`, and only the others as merges.

**What is next?** differs in its steps and its last lines; the folder and **Where it is** blocks are
`/omni:yolo`'s, read in the plan repository.

**Green:**

```markdown
**What is next?**

1. Merge the target pull requests first, in this order, each once its CI is green (a landing PR
   only once the landing before it in its target is merged and deployed):
   <slug>#<n> (https://github.com/<slug>/pull/<n>), then <slug>#<n> (…)
2. Then merge the plan PR last: https://github.com/<owner>/<repo>/pull/<plan PR>
   → PRD <n> is shipped: it closes the PRD.
3. If the omni-loop app is installed, it then opens a retro PR and a knowledge PR in the plan
   repository: review and merge each.

Merging the target PRs, then #<plan PR>, is yours. Until then, to keep every one of them green,
conflict-free and its review comments handled while you do other things, start a fresh session
(in Claude: `/clear`), or open a new terminal, then run:

/omni:mega-pr-care <n>
```

**Red:** `/omni:yolo` step 7's red ending on the plan PR, its last line `/omni:ultra-yolo-fix <n>`.

**Held:** `/omni:yolo` step 7's held ending, the PR that holds it being the stuck sub-PR or target
PR when there is one, the plan PR otherwise; its last line `/omni:ultra-yolo <n>`.

The reply's last line is the ending's own, alone on it: `/omni:mega-pr-care <n>`,
`/omni:ultra-yolo-fix <n>` or `/omni:ultra-yolo <n>`. A run that stops before step 1 picks up the
plan PR keeps its one line and prints no hand-off.

## Guardrails

- **Never merge into any repository's default branch,** the plan repository's or a target's, nor
  into a `--base-of` branch: the mission joins each target PR there. Sub-PRs merge into a target's
  feature branch through `/omni:ultra-wave`; a person merges every target PR into a default branch,
  then the plan PR.
- **Never add `labels.outboxGo`,** in any repository.
- **Never create a label in a target,** whatever `labels.autoCreate` says: a missing one is a human
  step.
- **Never run a command in a target other than its own committed setup, then its own committed
  preflight** (beyond `git` and `gh`, the plan repository's own `omni` reading its flow, and its own
  hooks, followed only in its worktree), and never one from an imported copy's playbook.
- **Never mark the plan PR ready** while the gate is red, before `omni ship` is committed and pushed,
  or before every target PR is ready with green CI.
- **Never ask along the way.** One outbox, in the plan repository; the one question is step 5's last
  part, as in `/omni:yolo`.
- **With sub-sessions on, the lead keeps the relay, the adoption and the ticks,** and a sub-session
  merges only into its target's feature branch. The lead closes nothing a sub-session opened, and
  merges and relays nothing for one taken over until its result is written.

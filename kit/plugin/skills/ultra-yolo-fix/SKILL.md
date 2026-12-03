---
name: ultra-yolo-fix
description: Bring a multi-repository PRD back in line with what a person answered on its plan PR — settle the replies in the plan repository, rework every drifted decision in the repository it was taken in (one sub-PR each into that target's feature branch, through /omni:do-work --target, inside the bound the item stated), relay what the reworks write, check each touched target and follow its target PR's CI, then run /omni:ultra-yolo's gate and ship before ready. With a product PRD's id (<key>-<n>) it reads the approval first, refuses on drifted, parks on held, reworks the answers settled on the server and marks the target PRs ready once omni status <key>-<n> is green, with no plan PR. Raises no question of its own and never merges into any default branch. Triggers on "ultra-yolo-fix this PRD", "rework what I answered across the repositories", "/omni:ultra-yolo-fix".
---

# Ultra-yolo fix: replies in one place, reworks where they belong

After a person answered the outbox of a PRD `/omni:ultra-yolo` built. Every answer is read on the
plan PR, in the plan repository; each rework lands in the repository its decision was taken in.

It follows `/omni:yolo-fix` **step for step**, and never copies it: each step below either says "as
`/omni:yolo-fix` step N" and adds only what differs, or is new. Read `/omni:yolo-fix` alongside it;
where the two say the same thing, that skill's words are the rule. It **reworks; it does not
re-decide**, exactly as there.

`omni` below is `node .omni-loop/bin/omni.mjs`, always run in the plan repository. Never import the
kit, and never name a path, label, branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing.

**Code runs only from a target's own config,** as `/omni:ultra-yolo` says.

## Input

A PRD number, in a plan repository, whose plan PR carries replies to its outbox comment, or whose
ledger holds drifted entries. Re-running is safe, as for `/omni:yolo-fix`.

**`--for-review`** (PRD 2871), as `/omni:yolo-fix --for-review`: step 3 also reads and judges the
Reviewer's open threads on the plan PR (**The Reviewer's threads** of `/omni:yolo-fix` step 3, in the
plan repository, each thread fixed, pushed back or asked, with `omni care reply`); step 7 ships as
written, then leaves the plan PR a **draft** in place of marking it ready, and step 8 ends on
`/omni:yolo` §7's **For review**, its last line `/omni:review <n>`. Without it, nothing changes.

## Step 0

Given a product PRD's id (`<key>-<n>`, as `mobile-12`), follow **From a product** below from here
on, a plan section or not.

As `/omni:yolo-fix` step 0. The config must have a `plan` section and
`node .omni-loop/bin/omni.mjs prd <prd>` must print a `repos:` line; otherwise stop in one line,
`PRD <prd> is an ordinary PRD: /omni:yolo-fix <prd>`.

## From a product (`<key>-<n>`)

A **product PRD** (◆, PRD 1548) has no plan PR and no ledger file: its answers are settlements on
the server, given on the product's **Questions** tab or through `omni answers post`, each settled
the moment it is given (see `/omni:ultra-yolo`'s **From a product**). This run starts from any
kitted checkout of a repository the product holds, commits nothing there and opens no plan PR.
Every step below runs as written, with these differences.

**Step 0, the approval,** as `/omni:ultra-yolo`'s **From a product** reads it, with
`node .omni-loop/bin/omni.mjs prd <key>-<n>`: `inbox` goes on, `drifted` **refuses** (stop on its
`approval:` lines, no rework claimed), `unreachable` **parks on held** (`server unreachable · held,
not failed`), `prd` stops on its waiting line.

**Steps 1 to 3** find no plan PR and settle nothing locally: each answer is already a settlement on
the server. Adopt any medium item still open, by its id:
`node .omni-loop/bin/omni.mjs adopt <item> --prd <key>-<n>`. `omni replies` is not run.

**Step 4, the reworks** (bug #3468), are every answer settled `drifted` on the server, wherever it
was given: on the Questions tab between two runs, or by `omni answers post` in this one. Take the
plan with `node .omni-loop/bin/omni.mjs dossier get <key>-<n> plan` (its first line is the plan
file), then:

```bash
node .omni-loop/bin/omni.mjs rework plan <key>-<n> --plan <plan file> --json
```

It reads the PRD's settlements on the Omni page and prints the reworks as step 4 reads them, each
with its `answer`, `chosenOption`, `choice`, `bound`, its `repo` and `territory` from the plan row of
the slice it was raised on, its `branch` (`branches.slice` with `<key>-<n>` as the topic) and its
`base`, the target's feature branch. `held · server unreachable since <time> · held, not failed`
parks the run on held. The server keeps no `Closed:` line, so a rework an earlier run merged is found
by its branch: `gh pr list --repo <slug> --head <branch> --state merged --json number` naming a pull
request, or the slice's own sub-PR closed with the rework's `Drops <slice> · <item>` line (below),
means it is done. Name it `<slug>#<sub-PR>` beside its item and rework it no more.

**An answer that drops a slice** (it says not to build the slice, or to drop it, and the bound does
not forbid it) ends that slice; it is the rework, and it never edits the plan, since a push of the
plan voids the approval. The rework's sub-PR, claimed as step 5 says, removes from the feature
branch whatever of the slice already merged there (nothing, when none did) and its body carries one
line of its own, `Drops <slice> · <item>`. Close the slice's own sub-PR, if one is open, with
`gh pr close <n> --repo <slug> --comment "Drops <slice> · <item>: <the answer, verbatim>"`, never
merged. From then on `/omni:ultra-wave`'s **From a product** reads that slice as `dropped`: it is
never built again and blocks nothing, and the gate reads only the open items.

**Step 5, each wave of reworks,** runs as written, with `/omni:ultra-wave`'s **From a product**
for every rework: the clones and branches of `<key>-<n>`, the relay with
`node .omni-loop/bin/omni.mjs item relay <out> --prd <key>-<n>` (a rework raises no item; its
account stays in `<out>`, named), and no plan repository's check.

**Step 6** closes nothing in a ledger file (`omni rework close` reads a repository's PRD only): the
merged rework sub-PR is the closure, and the report names each rework as `<slug>#<sub-PR>` beside
its item, a dropped slice as `<slice> dropped by <item>`.

**Step 7, finish and gate,** is `/omni:ultra-yolo`'s **From a product**, steps 4 and 5: the gate is
`omni status <key>-<n>` (`--into <target base>` under `--base-of`, bug #3363), and the target feature PRs are marked ready only once it is green, with no
`omni ship` and no plan PR. **Step 8** hands off as its step 6 does, the held ending's command being
`/omni:ultra-yolo-fix <key>-<n>`.

**Under `--for-review`** (bug #3404), a mission sends this run after the Reviewer's round 1 posted
findings on the target PRs (`/omni:review <key>-<n>`'s **From a product**). Step 3's **The
Reviewer's threads** reads each target PR in turn instead of a plan PR: `node <home>/.omni-loop/bin/omni.mjs
review read <key>-<n> --pr <pr> --repo <slug>`, then its open threads under the
`<!-- omni-review: ` marker, each judged and answered there, in that target's clone and against its
own review form, with `omni care reply --thread`; a **fixed** one is a commit on that target PR's
own head branch (`gh pr view <pr> --repo <slug> --json headRefName`), pushed there, so it lands on
the pull request the Reviewer reviewed. Every `omni` command of this run is
`node <home>/.omni-loop/bin/omni.mjs`, `<home>` being the top of the checkout it started in
(`git rev-parse --show-toplevel`, read once before any clone): a target's clone carries its pull
request's kit, which may be older than this skill and refuse a product PRD's id (bug #3410). A command
that reads a clone runs with that clone as its working directory, by that path. Those findings are
the run's work even when no answer drifted. Step 7 never moves a target PR back to draft, and the
run ends on `/omni:review <key>-<n>`, its last line, for the Reviewer's round 2.

## 1. Find the plan PR

As `/omni:yolo-fix` step 1, on the plan repository's feature PR (the plan PR). Fetch each target's
clone (`<worktrees>/targets/<name>@<prd>`, the PRD's own; on a runner, with `OMNI_JOB` set, `<worktrees>/targets/job-<id>/<name>`, a folder of the job's own) too; a missing clone is made as `/omni:ultra-yolo` step 2 makes
it. After the plan PR has merged, its after-merge path applies in the plan repository; a target
whose target PR has merged gets a fresh feature branch and draft target PR, as `/omni:ultra-yolo`
step 2 opens them. A target the runner's token does not reach stops the job at the clone with
`install the Omni GitHub App on <owner/name>`, nothing pushed for that target.

## 2. Adopt what's left, first

As `/omni:yolo-fix` step 2, in the plan repository.

## 3. Read the replies and settle them

As `/omni:yolo-fix` step 3, on the plan PR, in the plan repository: `omni replies`, the write-back,
and the one settle sub-PR into the plan feature branch, merged before step 4. Nothing of this step
touches a target.

## 4. Derive the reworks

As `/omni:yolo-fix` step 4, with `node .omni-loop/bin/omni.mjs rework plan <prd> --json`. In a plan
repository each rework also carries `repo`, the repository of the slice its item was raised on:
that is where the rework is built. Its `territory` is paths in that repository.

## 5. Run each wave of reworks

As `/omni:yolo-fix` step 5, with `/omni:ultra-wave`'s differences for every rework whose `repo` is
a target (one whose `repo` is the plan repository's own runs exactly as there):

1. **Claim** through `/omni:pr --repo <slug>`'s **Claim** mode, in the target's clone, the sub-PR
   into that target's feature branch.
2. **Dispatch** with `/omni:yolo-fix` step 5's rework prompt, the command being
   `/omni:do-work --in-wave --target <repo>` and the feature branch named with its `<slug>`.
3. **Merge** as `/omni:ultra-wave` step 4, `--repo <slug>` on every call, grading territory against
   the rework's `territory`; then **relay** its scratch folder with
   `node .omni-loop/bin/omni.mjs item relay <out> --prd <prd>` into the plan feature branch. A
   rework raises no item, so only its account moves.
4. **Check** as `/omni:ultra-wave` step 5, without its adopt step: the plan repository's check, then
   each touched target's own setup, when it has one, then its own preflight, when it has one, in
   the same worktree. A red setup holds that target as stuck, quoting its failing line, counting
   toward no attempt, the target never edited to make it pass; a target without a preflight runs
   nothing, its setup included, and a target without a setup runs its preflight alone.

## 6. Close each reworked item

As `/omni:yolo-fix` step 6, in the plan repository:
`node .omni-loop/bin/omni.mjs rework close <itemId> --prd <prd> --pr <sub-PR>`, with the sub-PR's
number in its target; the commit message names each as `<slug>#<sub-PR>`.

## 7. Finish, gate, ship before ready

`/omni:ultra-yolo` steps 4 and 5, as written: finish each touched target (meet its default branch,
its setup then its preflight, push, the body, its target PR ready and its CI followed until green or stuck), then
the one gate in the plan repository. The release note is rewritten as `/omni:yolo-fix` step 7 says
when a merged rework changed what the PRD does. The plan PR is marked ready only on a green gate,
after `omni ship` is committed and pushed, and after every target PR is ready with green CI. Under
`--for-review` it is never marked ready here: it stays a draft for the Reviewer.

## 8. Hand off

As `/omni:yolo-fix` step 8, the PRD's page first (run `node .omni-loop/bin/omni.mjs dossier link
<n>`; exit `0` gives `PRD <n>: <link>`, anything else
`PRD <n>: no page yet, https://github.com/<owner>/<repo>/issues/<n>`), every rework named with its
repository and `<slug>#<sub-PR>`. Then end with `/omni:ultra-yolo` step 6's hand-off, as written,
with one difference: the held ending's command is `/omni:ultra-yolo-fix <n>`.

## Guardrails

- **Never merge into any repository's default branch.** The settle sub-PR merges into the plan
  feature branch; each rework into its target's feature branch; a person merges every feature PR.
- **Never add `labels.outboxGo`,** and **never create a label in a target**.
- **Never run a command in a target other than its own committed setup, then its own committed
  preflight** (beyond `git` and `gh`), and never one from an imported copy's playbook.
- **A rework lands in its `repo`,** never in another repository, and never wider than its bound.
- `/omni:yolo-fix`'s guardrails hold as written: raise no item, one rework per drifted item, the
  ledger grows only, and the plan PR is never marked ready while the gate is red.

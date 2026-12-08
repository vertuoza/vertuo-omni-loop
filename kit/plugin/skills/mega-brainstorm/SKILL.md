---
name: mega-brainstorm
description: The brainstorm of a plan repository — turns one idea into one PRD whose plan says which slice lands in which target repository. Surveys the targets through omni targets, designs with the person (which repository does what is asked, never assumed), reads each repository the design touches from a shallow read-only clone in the scratch folder (nothing runs in it), then writes the PRD issue, the spec with its Repositories section, a before/after page grouped by repository, a multi-repository plan graded by omni plan check, the draft feature PR and one phase-0 PR with a What lands where table, all in the plan repository. Writes nothing in any target, merges nothing. With --product <key>, runs instead from any kitted checkout of a product's repository, remembers the product, and ends with a product PRD on its page, no issue and no PR. With --product <key> --plan-only <key>-<n>, writes only the plan of an existing product PRD from its spec and pushes it to its page, and, sent by a mission with --mission <m>, ends on the omni plan record naming the pushed plan's sha256. With sub-sessions on (omni session flag) and two or more targets, it stays the lead and plans each target in a planning sub-session opened in its clone (omni session plan), settles their questions, then merges the parts (omni plan merge) and checks the plan; off, it plans as before. Ends with the /omni:ultra-yolo line. Triggers on "mega-brainstorm", "brainstorm across repositories", "one PRD for the back-end and the front-end", "plan this across the targets", "/omni:mega-brainstorm".
---

# Mega-brainstorm: one idea into one PRD across repositories

A **plan repository** (one `/omni:mega-invade` set up: its config has a `plan` section) holds no
product code; its **target repositories** do. This skill turns one idea into one PRD whose plan
names, for every slice, the repository it lands in: the quote-total API in the back-end, the screen
that shows it in the front-end. One spec, one plan, one draft feature PR and **one phase-0 PR**, all
in the plan repository, so the teams read the whole feature side by side before any code exists.

It follows `/omni:brainstorm` **step for step**: the same conversation, the same gate, the same
signing, the same files, the same phase-0 review. It never copies those steps: each step below
either says "as `/omni:brainstorm` step N" and adds only what differs, or is new. Read
`/omni:brainstorm` alongside it; where the two say the same thing, that skill's words are the rule.

`omni` below is `node .omni-loop/bin/omni.mjs`. Never import the kit, and never name a path, label,
branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing.

**Only here, never there.** Everything this skill writes lands in the plan repository: the issue,
the branches, the files, the pull requests. It writes nothing in any target repository: no branch,
no commit, no pull request, no issue, no comment. Those come later, from `/omni:ultra-yolo`.

**Nothing runs in a clone.** A target's clone is read, never executed: no install, no build, no
test, no script, no hook, no command from its README or its package manifest. Only `git` reads it
(`ls-files`, `rev-parse`, `log`, `show`) and the file tools, as in `/omni:mega-invade`. A planning
sub-session (step 8, **With planning sub-sessions**) reads its own clone the same way: it runs the
kit's commands there, and nothing of the target's.

## Step 0

1. Run `node .omni-loop/bin/omni.mjs config`. If it fails, stop and say so in one line: the
   repository is not installed. Keep the JSON: everything `/omni:brainstorm` step 0 keeps, plus
   `plan`.
2. **A plan repository only,** unless this is a product run: with `--product <key>`, or with a
   product this checkout remembers, follow **From a product** below from here on. Otherwise, when the
   JSON has no `plan` section, stop in exactly one line:

   ```text
   not a plan repository: run /omni:mega-invade first, or /omni:brainstorm for this repository alone
   ```

3. Then the briefing (`node .omni-loop/bin/omni.mjs session start`) and `/omni:dossier-open`,
   as `/omni:brainstorm` step 0 runs them. A sync status other than 🟢 in the output's `sync` block is said to the person in one line, with its fix, and the run carries on.
4. **The scratch folder:** `mktemp -d`, outside the plan repository and outside its worktrees. Every
   clone of step 3 goes there, and the folder is deleted when the skill ends, whatever the outcome.

## From a product (`--product <key>`)

A **product PRD** (◆, PRD 1548) lives on its product on the Omni page, and in no repository: its
id is the product's key and a counter, `mobile-12`, and its spec, plan, before/after page and voice
are its dossier's versions. This run starts from any checkout of a repository the product holds that
has the kit installed, a plan repository or not, and writes nothing in any repository: no PRD issue,
no feature branch, no commit, no phase-0 PR, no feature PR and no plan PR. Everything else runs as
the steps below say, with these differences.

**Which product.** With `--product <key>`, run `node .omni-loop/bin/omni.mjs product use <key>`: it
prints `product <key> remembered in this checkout`, and every worktree of the checkout reads it from
then on. Exit 2 means the key is not one (lowercase kebab-case, as `mobile`): print its line and stop.
Without `--product`, run `node .omni-loop/bin/omni.mjs product which`: a first line
`remembered: <key>` makes this a run for the remembered product, said in one line before anything
else (`from product <key>, remembered in this checkout`). Without `--product` and with nothing
remembered, the skill runs as written, in a plan repository only (step 0).

**Step 1, the targets,** are the product's repositories. When the config has `plan.product`,
`omni targets --json` reads them, as step 1 says. Otherwise the design names them: this checkout's
repository and each one the person names, asked and never assumed, as step 2 says. The guide and the
imported copies of step 1 are read when this checkout has them.

**Step 2, the design,** asks no product question: the product is `<key>`.

**Every target is `phase0: server`.** Once the design is approved, and before step 3 clones
anything, run `node .omni-loop/bin/omni.mjs product phase0 <owner/name>…` with every repository
the design touches. It prints one line each, exit 0 only when all are on server. A target on `pr`
is refused by name, with the line as printed:

```text
<repo> is phase0: pr · switch it to server on its Omni page, or leave it out
```

Take each refused target back to step 2: the person leaves it out or switches it and asks again.
A `<repo>: its phase0 could not be read: <why>` line holds the run: print it and stop, since a
target whose flag cannot be read is never assumed to be on server.

**Steps 4 to 9: the files go to the server.** Write the PRD's files, as steps 5 and 6 and the plan
of step 8 write them, into one folder of the scratch folder, `<prd folder>`, under their own names
(`spec.md`, `plan.md`, `before-after.html`, `voice.json` when the brainstorm writes one). The
spec's front matter says `phase0: server`, and its `prd:` line is filled once the PRD has an id.

1. **Create it** once the spec and the before/after page are written:
   `node .omni-loop/bin/omni.mjs dossier push --product <key> --new --from <prd folder>`. It prints
   the new id, `<key>-<n>`, then the PRD's page link and the versions added. A refusal (no such
   product, no sign-in, the server unreachable) is printed as is, and the run stops there: nothing
   was created.
2. **Plan it** as step 8 says, writing `plan.md` into `<prd folder>`, its `## Repositories` table
   from the clones of step 3. `omni plan check` reads a repository's PRD only: the hand-off names it
   as not run.
3. **Save each edit** with `node .omni-loop/bin/omni.mjs dossier push <key>-<n> --from <prd folder>`:
   the filled `prd:` line, the plan, any change after a review. A file that did not change adds no
   version.
4. **Read it back** with `node .omni-loop/bin/omni.mjs prd <key>-<n>`: `birthplace: server` and its
   approval, pending until an approver of the product approves it on its page.

Step 4's issue, step 7's commit and `check inbox`, step 8's feature PR and step 9's phase-0 PR are
not made. The scratch folder, `<prd folder>` with it, is deleted when the skill ends, as step 0
says: the server holds every file.

**Step 10, the hand-off,** reports the PRD's id, its page (the link `dossier push` printed), the
waves the plan holds, every check that ran or did not, and each refused target. Its **What is
next?** block reads:

```markdown
**What is next?**

1. Review and approve PRD <key>-<n> on its page: <page link>
2. Once it is approved, start a fresh session (in Claude: `/clear`), or open a new terminal, then
   run:

/omni:ultra-yolo <key>-<n>
```

## Plan only (`--product <key> --plan-only <key>-<n>`)

PRD omni-loop-21: a product PRD already on its page, with a spec and no plan (or a plan to redo), is
planned on its own. This is the run a mission's PM is sent for a product PRD in its scope. It follows
**From a product** above for the product (`product use <key>`) and for the files going to the
server, and replaces everything else: no survey, no design, no issue, no commit, no phase-0 PR, no
feature PR, no before/after page and no hand-off to `/omni:ultra-yolo`. The spec is read, never
rewritten: this run never changes the spec, the before/after page or the voice, save to answer the
Architect's open points on a PRD the mission's PM wrote (**The Architect's open points** below).

1. **Read where the PRD stands:** `node .omni-loop/bin/omni.mjs prd <key>-<n>`. Without `--mission`, a
   `state:` other than `inbox` (`drifted`, `unreachable`) writes nothing: print its line and stop.
   Under `--mission`, only `unreachable` stops (bug #3326): every other state is planned, and
   `drifted` is planned as `inbox`, since the PM's own newer plan version voids an earlier approval
   (BL-APPROVALS-1) and the fleet approves the PRD again from the PM's record and the Architect's
   review on the latest version.
2. **Read its spec:** `node .omni-loop/bin/omni.mjs dossier get <key>-<n> spec`, which writes a
   scratch file and prints its path. When the PRD has no spec on its page (the command prints no
   file), stop in exactly one line, before anything is written:

   ```text
   <key>-<n> has no spec on its page: nothing to plan
   ```

3. **Plan it** as `/omni:plan` does for a PRD and as step 8 says, from the spec alone: thin
   tracer-bullet slices, each with a territory, a blocker list and a wave, and a `## Repositories`
   table from the spec's own repositories (each target read at its head, a shallow read-only clone in
   the scratch folder as step 3 says, nothing run in it). Write it as `plan.md` into `<prd folder>`
   (a folder of the scratch folder). When the PRD already has a plan, `dossier get <key>-<n> plan`
   reads it first and the new one replaces it only where the spec asks for it. A plan that would need
   a changed spec is not written: say so in one line and stop. Under `--mission` with open points to
   answer, this stop does not apply: the PM rewords its own spec instead, as **The Architect's open
   points** says.

   **Its `## Repositories` table is always written** (bug #3275), even for one repository: a
   mission cuts its branch in each repository it names, and holds the PRD on a name it cannot find.
   One row per repository a slice names, and its `repo` cell is that repository's full `owner/name`:
   the one `omni targets --json` lists when the config has `plan.product`, else the one the spec's
   `## Repositories` names (this checkout's own repository is `repo.slug`), never the product's key,
   a short name or a sentence. The slice table's `repo` column names the same `owner/name`.

   **A plan that names no repository is rewritten** (bug #3304), even when the spec did not change:
   when the plan `dossier get <key>-<n> plan` read has no `## Repositories` table, or one with no
   `owner/name` row, write the table into it and push it, a new plan version, never "kept it and
   pushed nothing new". Above `with-you`, a mission never builds a PRD whose plan names no
   repository: it sends this run again, then waits on a person.

   ```markdown
   | repo | role | read at | knowledge |
   | --- | --- | --- | --- |
   | <owner>/<name> | <the role> | <40-character commit> | <knowledge> |
   ```

   **With planning sub-sessions** (PRD omni-loop-37): read the flag as step 3's **Planning
   sub-sessions, read once** says, with `--product <key>`. On, and the spec naming two or more target
   repositories, the slices are planned as step 8's **With planning sub-sessions** says, items 1 to 7,
   the briefs written from the spec, and the merged plan written with `--out <prd folder>/plan.md`;
   its `## Repositories` table comes from the parts. Off, or one target, plan as written here.
4. **Push it:** `node .omni-loop/bin/omni.mjs dossier push <key>-<n> --from <prd folder>` adds `plan.md`
   as a new plan version on the PRD's page, and a file that did not change adds none. A new plan
   version voids the PRD's approval (BL-APPROVALS-1): it is approved again on its page; in a mission,
   by the committee for a PRD a person wrote, and for a PRD the mission's PM wrote by the PM's plan
   record below and the fleet's Architect's tech review (PRD omni-loop-26). `omni plan check` reads a repository's PRD only: the hand-off names it as
   not run.
5. **Read it back** with `node .omni-loop/bin/omni.mjs prd <key>-<n>`, and print the page link.

**Under `OMNI_UNATTENDED`** the run asks nobody: where the spec does not settle which repository
takes a slice, take the most reversible answer and carry on, and record it as a high outbox item on
the PRD, as **For a mission's PM** does. The run's last line, printed with no question asked:

```text
plan-only <key>-<n>: plan pushed · <page link>
```

**The Architect's open points** (bug #3286). A line that ends `--mission <m>` plans a PRD the
mission's PM wrote, and the fleet's Architect may have left it open points, each addressed to the
PM. Before step 3, read them: `node .omni-loop/bin/omni.mjs mission get <m> --out <scratch>/mission`
writes the mission's files there, and `<scratch>/mission/open-points/<key>-<n>.md` lists the points
the PM has yet to answer, one bullet each, under the plan version the Architect reviewed. No such file
means none: plan as above. When `mission get` exits 1, stop on its line and print no record: the
mission sends the job again. Answer every point, one at a time:

- **The spec or the plan settles it.** Change the plan as step 3 says. When the point needs the spec
  reworded (an acceptance criterion naming the wrong package, a goal a slice cannot reach), copy the
  spec step 2 read into `<prd folder>` as `spec.md` and change only the words the point needs: the PM
  wrote this PRD, so its spec is the PM's to reword. Never touch the before/after page or the voice.
- **Only a person can decide it** (a budget nobody set, a scope or a product choice the spec and the
  mission's goal leave open). Take the most reversible answer, write it into the plan, and record it
  as a high outbox item on the PRD: write its question and the answer taken, with
  `hardToRevert: true`, to a file, then
  `node .omni-loop/bin/omni.mjs item new --prd <key>-<n> --slice <the slice it bears on, s1 when none> --file <file> --out <scratch>/items --json`
  and `node .omni-loop/bin/omni.mjs item relay <scratch>/items --prd <key>-<n>`. A person settles it
  on the PRD's page.

Then record each point and its answer in the spec's **Decisions**, under `### The Architect's open
points` (the spec copied into `<prd folder>` when it was not already), push both with step 4's
`dossier push <key>-<n> --from <prd folder>`, which adds a spec version and a plan version, and
read it back as step 5 says. The plan approval below names the version pushed, and the Architect
reviews it again. A PRD a person wrote never gets this run: its committee answers for it.

**The PM's plan approval** (PRD omni-loop-26). A line that ends `--mission <m>` is a mission's PM's
(bug #3273: the mission names itself, never guessed from being on a runner), and the PM approves the
plan it pushed: after the push and the read-back,
`node .omni-loop/bin/omni.mjs dossier get <key>-<n> plan` prints the latest plan version's sha256,
the one pushed or, when nothing changed, the one already there. Then the record line, the run's
last output, after the line above, one line exactly, plain text that starts its line and stands
alone on it: no bullet, no quote, no bold, no code span (bug #3524):

```text
omni plan: {"v":1,"prd":"<key>-<n>","plan":"<sha256>","outcome":"approved"}
```

The Omni app reads it from the job's log, as the service, and records the PM's approval of that
plan version; it ignores it for a PRD a person wrote, which its committee approves. A run that
stops before the push (a state step 1 stops on, no spec, a plan that needs a changed spec)
prints no record, and nothing is approved.

The scratch folder is deleted when the skill ends, as step 0 says.

## 1. Survey the targets

1. Run `node .omni-loop/bin/omni.mjs targets --json` and print its rows as a table
   (`repo · role · knowledge · loop · state`), each target's `description` printed beside it on its
   own line. Its exit `1` is not a failure here: it means a row is not `ok`.
   **A `tool` target is outside the product.** A change in it is written for the team that uses the
   tool, never as a product feature; the alignments it asks for in the product's repositories are
   ordinary slices there.
2. **Warn, never stop.** A `stale` or `drifted` target is warned about in one line each, with
   `/omni:mega-invade --sync` suggested; never run it from here. The design may still use that
   target, and step 5 writes the warning into the spec's Risks. An `unreachable` target is left out:
   it can hold no slice, and the person is told so.
3. **Read what each target is.** First the page `plan.guide` names, when it is set. Then each
   reachable target's knowledge, where its `knowledge` says it lives:
   - `own`: its knowledge base, read from its clone (step 3) once the design touches it, and until
     then from what `omni targets` and the guide say;
   - `imported`: the draft copy under `<paths.knowledge>/repos/<name>/`, `<name>` being the part of
     `repo` after the `/`;
   - `none`: the guide alone.

## 2. Design

As `/omni:brainstorm` step 1: discover the intent, write back your understanding, classify out loud
(spike, bounded, architectural), ask one question at a time, and hold **the gate**: nothing below
starts before an explicit yes. A spike ends here, as there.

One difference: **which repository does what is part of the design.** Say, for each part of the
change, which target (or the plan repository itself, for a docs change the feature needs there)
you propose it lands in, and why, and have the person confirm it. Never assume it from a role's
name. A design that touches no target is not a mega-brainstorm: say so, and suggest
`/omni:brainstorm` in the repository it touches.

**The product question,** as `/omni:brainstorm` step 1 asks it (PRD 1364), once the design is
approved: `node .omni-loop/bin/omni.mjs product which`, run in the plan repository, names the products
the plan repository is in. Only when it prints more than one, ask *"Which product is this PRD for?"*,
each product and **No product**; with one, `none` or exit 1, ask nothing. The PRD's product links every
repository its plan names to that product on the Omni page, so the answer is the product the targets
build for.

## 3. Clones: read-only, in the scratch folder

For each target repository the approved design touches, one at a time:

1. `gh repo clone <repo> <scratch>/<name> -- --depth 1 --single-branch`: a shallow clone of its
   default branch. **Nothing runs in it** (see **Nothing runs in a clone**).
2. Its head, `git -C <scratch>/<name> rev-parse HEAD`, the full 40 characters, is that
   repository's `read at` in the plan's `## Repositories` table (step 8).
3. Read the paths the design touches (`git -C <scratch>/<name> ls-files`, then the files), so every
   territory step 8 writes is a real path of that repository, and an `own` target's knowledge base
   where it lives in the clone.
4. Run `node .omni-loop/bin/omni.mjs conventions --root <scratch>/<name>`: the index of the files where
   that repository writes its conventions. Read the pages the design bears on: a design that adds or
   renames a table or a column reads the pages on the database and its migrations, a design that
   changes a GraphQL schema reads the pages on the schema, and the pages on use cases, services and
   the repository layer are read when the design touches those layers. Keep what each page settles for
   step 5's `## Conventions`.

A clone that fails leaves that repository out of the design: tell the person in one line, and take
the design back to step 2 for what it held. The clones stay until step 8 has written the plan, then
the scratch folder is deleted.

**Planning sub-sessions, read once** (PRD omni-loop-37). Once the clones are read, run
`node .omni-loop/bin/omni.mjs session flag` (for a product run,
`node .omni-loop/bin/omni.mjs session flag --product <key>`), print its line as is, and keep what it
said for the rest of the run, never reading it again. With `sub-sessions: on (…)` and two or more
target repositories in the approved design (the plan repository's own slices do not count), the run
is the **lead**: step 8 plans **With planning sub-sessions**, and
`node .omni-loop/bin/omni.mjs session opener` once prints where each planner opens. Anything else,
`sub-sessions: off (…)`, `sub-sessions: off · <why>` or one target, and the run is as written, with no
planning sub-session anywhere: these clones and step 8 plan exactly as today.

## 4. The PRD issue and the feature branch

As `/omni:brainstorm` steps 2 and 3, in the plan repository: the issue first (its number is the
PRD's), signed, then the feature worktree cut from the plan repository's default branch. The
issue's **Handoff** block names `/omni:ultra-yolo <n>` as its next command, once the phase-0 PR is
merged, instead of `/omni:yolo <n>`.

## 5. The spec

As `/omni:brainstorm` step 4 (the same front matter, the same sections, the same self-review and,
for an architectural design, the same written-spec review), with two additions:

- **`## Repositories`**, after `## Solution`: one paragraph per repository a slice will name, in the
  order step 8's table lists them: its role, what changes there, and which knowledge it was read from
  (its own, the imported copy, or the guide alone). A repository whose line of step 1 reads
  `contracts: declare <kinds>` ends its paragraph with a `Contract:` line naming the kinds the change
  commits it to, in that repository's own words (`Contract: schema, db`), or `Contract: none`: step 6
  draws one block per kind from it, and step 8's `contract` column declares the same kinds.
- **`## Conventions`**, after `## Repositories`: the table of `/omni:brainstorm` step 4, one row per name
  the design picks in any repository, its source read from that repository's pages (step 3).
- **Risks** also names every stale or drifted copy the design relied on (step 1), and what a merge
  publishes in each target: from that target's releasing form (its own `releasing` form in the
  clone, or the imported copy's), or `unknown: no knowledge base` for a `none` target.

## 6. The before/after page

As `/omni:brainstorm` step 5, one page in its three tabs (Functional, Technical, Pixel perfect),
written through
`node .omni-loop/bin/omni.mjs before-after new <n> --services <repo>,<repo>…`, `render`, the word
pass and `omni check inbox`, in that order. Each repository the design touches is one **service**,
headed by its name and role, and `--services` lists them in the order the plan builds them. Each
repository's blocks carry their own today beside after, in the Functional and Technical tabs, every
section in one of the three states of step 5.
The Pixel perfect tab is one section for the whole page, never one per repository: it draws whole
screens at their declared width inside their shared screens, with the marks and references of
`/omni:brainstorm` step 5 (`data-ref`, `data-when`, `data-viewport`, a reference never
renumbered), grouped by repository, a heading before each group, the numbers running across the
page (repository A's screens `1`, `2`, repository B's `3`, never restarting at `1`). Then
**The first look** of `/omni:brainstorm` step 5, as written there: after the grader and before the
commit of step 7, only with a tool that publishes a page privately to its person (in Claude: the
Artifact tool), attended, and a graded page; one page and one link, Iterate or Carry on, the
read-back, the grader run again on the export, the link stored nowhere. With no such tool, or with
`OMNI_UNATTENDED` set, the step reads as a run with no first look. Never publish the page as the
copy others read.
Each repository's technical sections carry its contract blocks (**The contract blocks** there): one block per
kind its `Contract:` line of step 5 names, today beside after, headed `Contract: <kind> — <repository>`
and marked `data-contract="<kind>"`, in that repository's block of the Technical tab, never below the screens. A
repository whose line reads `Contract: none` has no block. `omni plan check` (step 8) refuses a slice
declaring a kind the page has no block for.
**More than four units.** The count of `/omni:brainstorm` step 5 is taken per repository, never per
page: the distinct `data-unit` names on that repository's blocks of the page, `removed` units left
out. Each repository is counted alone, so five units spread over two repositories make no count past
four. Step 10 prints what a count past four adds.
Acceptance scenarios, when `acceptance.enabled`, as `/omni:brainstorm` step 6.

## 7. Commit, check, push

As `/omni:brainstorm` step 7: commit the folder as `docs(prd): <topic>`, signed, then
`node .omni-loop/bin/omni.mjs check inbox` until green, `node .omni-loop/bin/omni.mjs prd <n>`,
push the feature branch, then `/omni:dossier-push <n>`, its first push carrying the product step 2
picked, as `node .omni-loop/bin/omni.mjs dossier push <n> --product '<name>'`, exactly as there.

## 8. Plan it

As `/omni:brainstorm` step 8: follow `/omni:plan <n>` from the feature worktree. Its paragraph
**In a plan repository** says how to fill the `repo` column and the `## Repositories` table: each
target's `read at` is the clone's head from step 3, and the plan repository's own row reads `—`.
`node .omni-loop/bin/omni.mjs plan check <n>` must be green; it prints each wave with the repository
beside each slice.

The draft feature PR opens in the plan repository. Its **Slices** checklist is grouped by
repository, a `**<name>** (<role>)` line above each group. It is the one pull request that closes the
PRD: `/omni:ultra-yolo` hangs each target's pull request on it and runs its one gate there.

**Point `plan.slice`, per repository.** `/omni:plan` runs its point `plan.slice` for each slice,
with `flow show plan.slice` and `flow verdict plan.slice` as its **Flow points** say. A slice of the
plan repository's own reads the plan repository's flow, as written. A target's slice reads **that
target's** flow, from the copy step 1 read:
`node .omni-loop/bin/omni.mjs flow show plan.slice --repo <name> --prd <n> --slice <id>`, the same
copy `omni plan check` grades its rows against. Its hooks are followed as planning guidance only:
they may reshape the slice's row, and no command they name is run (nothing runs in a clone or from a
copy; a target's hooks run only in its worktree, when `/omni:ultra-wave` builds it). A target with no
copied flow (`--repo` says so, exit 2) meets the kit's defaults: no hook.

`/omni:plan` may return `needs clarification`: stop there, as `/omni:brainstorm` step 8 does.

### With planning sub-sessions

Only when step 3 read the flag on and the design touches two or more target repositories. The lead
keeps the design, the spec, which repository does what, the contracts between them, the merge, the
waves, the check and the hand-off; each target's slices are planned by a **planning sub-session**, a
session of its own opened inside that target's checkout, which reads its own instructions and real
code, and commits, branches, installs and pushes nothing. In place of following `/omni:plan <n>` for
the slices:

1. **The clones.** For each target, the lead's clone `<worktrees>/targets/<name>@<prd>`, made as
   `/omni:ultra-yolo`'s **The clone** makes it (`gh repo clone <slug> <path>` when it is missing,
   `git -C <path> fetch --prune` every run, the path kept out of git). Then detach it at its base:
   `git -C <clone> switch --detach origin/<base>`, `<base>` being the branch `--base-of
   <owner/repo>=<branch>,…` names for it when the line carries one (a mission's), else its default
   branch (`gh repo view <slug> --json defaultBranchRef --jq .defaultBranchRef.name`). A planner
   opens there only: never a person's own checkout, never the plan repository nor a folder above
   several repositories. Nothing of the target runs in it, as **Nothing runs in a clone** says.
2. **The briefs.** One folder, `<briefs>`, in the scratch folder, and for each target one brief,
   `<briefs>/<owner>__<name>/brief.md`: the PRD's id, the approved design, that repository's role,
   its description, and its part of the design (for a `tool`, the brief says it is outside the
   product: its change is written for the team that uses it), the contracts it provides and needs (named as the spec names them,
   with the repository on the other side), and the spec's path. The plan repository gets no brief.
3. **Open the planners.** From the plan repository's root (for a product run, this checkout), run
   `node .omni-loop/bin/omni.mjs session plan <n> --briefs <briefs>`, adding `--product <key>` for a
   product run and `--base-of …` as the line gave it. Run it in the foreground and print each line as
   it comes: `planning · <repo>: planner opened in <opener>`, `<repo>: part in`,
   `<repo>: taken over by <login>`, `<repo>: the lead plans it · <why>`. A planner a person types
   into is taken over: it has no time limit, and the lead waits for its part. Never type into one,
   and never close a thread, tab or window a planner opened. It ends on `parts: <dir>`, then
   `lead plans: <repos | none>`. A first line `planners: none · <why>` (the flag off on the page, one
   brief, a runner lead) opened none: plan every repository as the steps above say, as today, and
   skip the rest of this block.
4. **The repositories the lead keeps.** Each one `lead plans:` names (its planner wrote no part, was
   silent past `limits.claimStaleMinutes`, or its clone was not ready), and the plan repository's own
   slices when the design has some, the lead plans itself, from step 3's shallow read, as today, and
   writes its part at `<briefs>/<owner>__<name>/part.json` in the shape `/omni:plan`'s
   **One repository's part** gives, the rules line included (its ADRs and the laws
   `omni kb laws --paths <files>` prints, or `none in this repository`), `readAt` the head it read.
5. **The exchange.** Read each part's `questions` (a contract it cannot keep as briefed, a
   departure from an ADR or a law). For each repository that asks one, answer from the design and the spec in `<briefs>/<owner>__<name>/answer.md`, then
   reopen only that repository's planner:
   `node .omni-loop/bin/omni.mjs session plan <n> --briefs <briefs> --reopen <owner/repo>`. It plans
   again from the answer and writes its part again. They agree when its part asks nothing more. An
   answer that changes a contract another repository's part provides or needs is that repository's
   question too: answer it the same way. When the command prints `lead decides: <repo>` (past
   `limits.attempts` rounds), the lead has the final word: it writes that repository's part to its
   decision and records it as a high outbox item, its question and the answer taken, with
   `hardToRevert: true`, through
   `node .omni-loop/bin/omni.mjs item new --prd <n> --slice <the slice it bears on> --file <file> --json`
   (for a product PRD, with `--out <scratch>/items`, then
   `node .omni-loop/bin/omni.mjs item relay <scratch>/items --prd <key>-<n>`). A person answers it.
6. **Merge,** only once every repository has its part and no question is left:
   `node .omni-loop/bin/omni.mjs plan merge <n> --parts <briefs> --title "<the PRD's title>"` (for a
   product PRD, `--out <prd folder>/plan.md`). It writes one `plan.md`: the `## Repositories` table,
   each target's `read at` its part's `readAt`, every slice numbered across the plan, a consumer
   blocked by its provider, the waves within `limits.parallelSteps`, and the line
   `planned: sub-sessions`. A part it refuses (missing or invalid, with why) writes nothing: send it
   back to its planner once with the refusal in `answer.md` and `--reopen`, then plan it yourself.
7. **Check.** `node .omni-loop/bin/omni.mjs plan check <n>` must be green: for a plan that says
   `planned: sub-sessions`, it refuses a slice with no `- rules:` line in a repository with ADRs or
   laws, and an id that repository does not hold. A part naming such an id goes back to its planner
   once, as item 6 says, then the lead fixes the rules line itself. A product PRD is not checked
   here: `omni plan check` reads a repository's PRD only, and the hand-off names it as not run.
8. **Then as today:** `/omni:plan` steps 6 and 7 on the merged plan (commit it, open the draft
   feature PR, hand off), its **Slices** checklist grouped by repository as above; for a product run,
   **From a product** item 3 pushes it. The planners commit nothing; the plan is the lead's.

## 9. One mega phase-0

As `/omni:brainstorm` step 9: one ordinary phase-0 PR in the plan repository, from its phase-0
branch, graded by `node .omni-loop/bin/omni.mjs phase0 <n>` unchanged, then `/omni:dossier-push <n>`.
There is **no phase-0 PR in any target.**

Its body adds, after Summary, a **What lands where** table, so each team finds its part:

```markdown
## What lands where

| repo | role | slices | waves |
| --- | --- | --- | --- |
| <name> | <role> | s1, s4 | 1, 2 |
```

One row per `## Repositories` row, in its order: the slices whose `repo` it is, and the waves they
sit in. The body still opens with the PRD's page, the link `node .omni-loop/bin/omni.mjs dossier link <n>`
prints when it prints one (left out otherwise, as `/omni:brainstorm` step 9 says), then `prLinks.phase0`
filled, and ends with the `omni sign footer` line.

**A person reviews and merges it.** Never merge it yourself, and never mark the feature PR ready.

## 10. Hand off

As `/omni:brainstorm` step 10: report the PRD issue, the feature PR, the phase-0 PR, the waves
`omni plan check` printed and every check that ran or did not, then the same three blocks. Step 1 of
**What is next?** gives the PRD's page from `node .omni-loop/bin/omni.mjs dossier link <n>`, or,
when it prints no page, `(PRD <n> has no page yet: https://github.com/<owner>/<repo>/issues/<n>)`.

**More than four units** (step 6's count, per repository). Where no Tech Approval question was asked
(a PRD approved by pull request, a product PRD, or `OMNI_UNATTENDED` set), the hand-off gains, just
before **What is next?**, one line per repository past four:
`<repository>: <k> <units> change. A tech review is worth it: /omni:tech-review <id>`, `<units>`
being that repository's own word in the plural. Four or fewer adds nothing.

Two differences, in the third block only:

- **The command** on the reply's last line is `/omni:ultra-yolo <n>`, never `/omni:yolo <n>`: a plan
  that spans repositories is not built inside the plan repository.
- **While the kit has no ultra-yolo,** that is while `node .omni-loop/bin/omni.mjs help /omni:ultra-yolo`
  exits non-zero, the line just above the command reads:

  ```text
  ultra-yolo is not in this kit yet: the plan waits in the inbox
  ```

```markdown
**What is next?**

1. Review the PRD: https://github.com/<owner>/<repo>/pull/<phase-0 PR>
   (spec, plan and before/after side by side: <dossier link>)
2. Merge that PR. → PRD <n> moves into the inbox.
3. Once it's merged, start a fresh session (in Claude: `/clear`), or open a new terminal, then run:

ultra-yolo is not in this kit yet: the plan waits in the inbox
/omni:ultra-yolo <n>
```

## For a mission's PM

`/omni:mega-brainstorm --mission <m> --cap <k>` is the line a mission at Works alone sends its PM on
a runner when the mission's PRDs live in this plan repository (PRD 2896, "7. The PM's own PRDs").
A runner refuses it on any other job, and nobody sends it by hand. It runs as `/omni:brainstorm`'s
**For a mission's PM** says, in the plan repository, with these differences.

- **The idea** is the mission's goal and measures, read from its page: run `omni mission get <m>`
  first, in the plan repository, and read `mission.md` in the folder it prints; when it exits 1, stop
  on its line (`mission <m> not read: <why>` or `no mission #<m> on the page`) and write no PRD. Step 2 asks nobody: which
  repository does what takes the most reversible answer, and becomes a high outbox item on the PRD
  like every other question.
- **Born on the server, planned, never sent.** Step 8 plans it; step 9 opens no phase-0 PR, here or
  in any target; step 10 hands off no `/omni:ultra-yolo` line: the mission builds it once its
  committee approves, the PM sitting out.
- **The record line,** the run's last output, one line exactly, `prds` empty when it wrote none:

  ```
  omni pm: {"v":1,"mission":<m>,"skill":"mega-brainstorm","cap":<k>,"prds":[<n>],"unwritten":[]}
  ```

## Guardrails

- Runs only in a plan repository, and writes only there: never a branch, a commit, a pull request,
  an issue or a comment in a target.
- Nothing runs in a clone; every clone of step 3 lives in the scratch folder and is deleted. A
  planner's clone is the lead's, `<worktrees>/targets/<name>@<prd>`, kept for `/omni:ultra-yolo`.
- A planning sub-session commits, branches, installs and pushes nothing: the plan is the lead's.
- Which repository does what is asked and confirmed, never assumed.
- A stale or drifted target warns and goes into Risks; an unreachable one holds no slice.
- One idea, one PRD, one feature PR and one phase-0 PR, all in the plan repository.
- Never merge, never add `labels.outboxGo`, never create a label unless `labels.autoCreate` is true.

---
name: bug-fix
description: Takes a bug from one line, or an existing issue, to one pull request a person merges — opens (or reads) its issue, classifies it, posts a triage (domain, risk, regression), proves a reproduction red before any fix, fixes it test-first on a fix branch, adds the guard that would have caught it, runs mutation testing when the repository has it, records the fix, opens the PR into the default branch as a draft on the reproduction alone, takes its proof from the first level that works (a preview environment, CI, this machine), checks the open PR's body with omni bug before it is marked ready, and sends the record to the fix's page on the Omni page. No PRD, spec, plan, phase-0 PR, feature branch or wave, and an outbox only when the range changes a law — one high item per change, in the fix's folder, for a person to answer. Stops on a flaky check (tooling, not a bug), on a reproduction that passes before the fix (naming the merged pull request that fixed the bug, when one is proven, and asking for the exact steps when none is and they are missing), and hands over the /omni:brainstorm line when the fix needs a product decision, a stored shape, a shared contract or a new screen, route or API. On a runner (OMNI_UNATTENDED set) that stop first asks the person on its job, with omni runner ask, and ends on a Waiting for an answer on Omni line; --answers <job> resumes from what they answered on the Omni page, and Design it first hands over the same line. Never merges. Triggers on "fix this bug", "fix #612", "this is broken", "bug fix", "/omni:bug-fix".
---

<!-- Ported from nimbus-brain@47a1a194a:.claude/skills/nimbus-fix-bug/SKILL.md — changes in kit/porting/plugin--bug-fix.md -->

# Bug fix: one bug to one pull request

A fast lane beside the loop, not inside it. A bug something a user, a browser or an API caller can
observe gets an issue, a triage, a reproduction seen failing before the fix, one fix branch and one
pull request. There is no PRD, inbox folder, spec, plan, phase-0 PR, feature branch, wave or
outbox, except one item per change to a law the fix makes (**A change to a law**): the red
reproduction is the spec. The record is committed with the fix and sent to the
fix's own page on the Omni page, a Bug Fix. No release note and no retro follow a bug fix. It ends
at a review gate: **a person merges.**

In order: **start** (step 0); open or read the **issue** (1); **classify** (2); **triage** (3);
check the **boundary** (4, and at every step after); cut the **branch** (5); **words first** (6);
**prove red** (7); **fix** (8); **guard** (9); **mutation** (10); **record** (11), with **a change to
a law** when the range makes one; **ship** (12);
**hand off** (13). Announce each step in one line as you start it. Every step leaves something on
disk or on GitHub, so a fresh session (in Claude: `/clear`) or a crash loses nothing. **Nothing is
reported as proven that was not run.**

`omni` below is `node .omni-loop/bin/omni.mjs`. Never import the kit, and never name a path, label,
branch shape or command you can read with `omni config <key>`.

**Signing.** Every commit this skill makes ends with the co-author trailer your agent adds, if it
adds one (in Claude: the `Co-Authored-By` line its session gives), then the line `omni sign trailer`
prints as the message's last line, with no blank line between them. Every pull request or issue it
opens ends its body with the line `omni sign footer` prints, as a paragraph of its own just above
your session's own attribution lines, and a body it rewrites keeps that line. Comments are never
signed. A command that prints nothing means signing is off here: add nothing.

**Under `OMNI_GITHUB_APP`.** While `OMNI_GITHUB_APP` is set (a runner job that runs as an API key's own
GitHub App, PRD 2433), everything this skill writes on GitHub is that app's, and no person is named in
it: request no reviewer on any pull request, even one the `pull-requests` form names; add no assignee to
the issue or the pull request; and mention no `@login` in anything written on GitHub (an issue, a comment,
a body, a commit message). Where a step below writes `@<login>` (the `Decided in Omni by` line), write the
login with no `@`. A `CODEOWNERS` file still makes GitHub request its owners: that is the repository's own
rule, outside the job. With `OMNI_GITHUB_APP` unset, nothing here applies.

## Input

| input | example | what it is |
|---|---|---|
| a description | `/omni:bug-fix 'saving twice duplicates the row'` | the bug, in the person's words; the skill opens its issue |
| an issue | `/omni:bug-fix 612`, `/omni:bug-fix #612`, or `/omni:bug-fix https://github.com/<owner>/<repo>/issues/612` | an issue that already reports the bug; the skill uses it as it is |
| `--answers <job>` | `/omni:bug-fix #612 --answers 4821` | a resume (PRD 2255): a person answered on the Omni page the questions job `<job>` asked at a stop for a decision; see **Resuming with answers** |
| `--ci <job>` | `/omni:bug-fix #612 --ci 4821` | a continuation (PRD 3480): Omni started it when the CI runs job `<job>` parked on finished; see **Parking for CI** and **Resuming after a park** |
| `--base <branch>` | `/omni:bug-fix #612 --base feat/mission-7` | the branch the fix is cut from and its PR targets, in place of `repo.defaultBranch` (PRD 2980: `/omni:repair` fixes into a mission branch); see **The base** |

**The base.** `<base>` below is the branch given by `--base`, else `repo.defaultBranch`. A `--base` branch must exist on `<remote>` (`git ls-remote --exit-code --heads <remote> <branch>`), or the skill stops in one line saying so. With `--base`, steps 5, 7, the `bug-fix.review` and `bug-fix.proof` points and step 12 read `<base>` wherever they say `repo.defaultBranch`; the regression evidence of step 3 still reads the default branch. A fix PR never targets the default branch under `--base`: it targets the branch given.

The three issue forms are all read as its number, `<n>`. An issue URL must name `repo.slug`: a URL
of another repository stops the skill with one line saying which repository it belongs to, since
the fix branch and the PR live here. With no input, say that this skill takes a description of the
bug or an issue, and stop. `--answers <job>` goes with an issue, the one the job stopped on: given
alone, say that a resume needs its issue, and stop. `--ci <job>` goes with an issue too, the one the job
parked on, and is never given with `--answers`.

## Step 0

**Start.** Run `node .omni-loop/bin/omni.mjs config`. If it fails, stop and say so in one line: the
Omni Loop kit is not installed in this repository. Keep the JSON; later steps read `repo.*`,
`branches.fix`, `worktrees`, `paths.delivery`, `paths.glossary`, `paths.knowledge`,
`paths.context`, `labels.bug`, `labels.regression`, `labels.riskCritical`, `labels.riskHigh`,
`labels.riskMedium`, `labels.riskLow`, `labels.needsFix`, `labels.autoCreate`, `risk.storedShape`,
`risk.sharedContract`, `acceptance.*`, `commands.preflight`, `commands.mutation` and
`limits.attempts` from it. `<remote>` below is `repo.remote`.

Then, before any other step, print the briefing: `node .omni-loop/bin/omni.mjs session start`.
Its rules bind every step below. Then read `node .omni-loop/bin/omni.mjs kb show bug-fixing` (the
risk levels, the regression evidence and the guard question steps 3 and 9 use) and
`node .omni-loop/bin/omni.mjs kb show testing` (the level a reproduction is written at, step 7).
Each `omni kb show <form>` prints one form of the repository's playbook, section by section: a
section the repository left blank prints the kit default, and a `[hole]` is a question for a person,
never a reason to stop. The `bug-fixing` form adds to the steps below; it never overrides them.

## 1. Issue

Labels follow `/omni:pr`'s **Labels** rules: a missing label is created only when
`labels.autoCreate` is true, and a label that cannot be added is said in the triage comment (step 3),
never a reason to stop.

- **With a description:** open the issue, labelled `labels.bug`, signed (**Signing**):

  ```bash
  gh issue create --title "Bug: <line>" --label "<labels.bug>" --body-file <file>
  ```

  ```markdown
  <the line, as the person wrote it>

  A bug fix: `/omni:bug-fix` triages it, proves a reproduction red, fixes it, and opens one pull
  request that closes this issue.

  <the line `omni sign footer` prints>
  ```

- **With an issue** (`<n>`, `#<n>` or its URL): read it with `gh issue view <n> --comments`, and
  follow every CI run it links (`gh run view <id> --log-failed`). Use it as it is. When it does not
  carry `labels.bug`, add it (`gh issue edit <n> --add-label "<labels.bug>"`).

`<n>` below is the issue's number, `<nnnn>` is `<n>` zero-padded to four digits, and `<slug>` is a
short kebab-case name of the bug.

## 2. Classify

A bug is something a user, a browser or an API caller can observe. A flaky test, a CI timeout or a
slow job is **tooling**, not a bug: post the triage comment (step 3) with only
`- **Kind:** tooling — not a behaviour bug` and one sentence why, and stop (stop rule 1).

## 3. Triage

Establish, with evidence you can cite, the risk levels and the regression evidence being the ones
`omni kb show bug-fixing` defines:

- **Domain:** the knowledge area or code area that owns the behaviour.
- **Risk:** `critical`, `high`, `medium` or `low`, and one sentence: who is hurt, how, workaround or
  not.
- **Regression:** `yes` only with evidence: the culprit PR or commit (`git log <green>..<red>` on
  `<remote>/<repo.defaultBranch>`, then read the suspect diff), a green run followed by a red one, a
  release range, or the report saying when it last worked. Otherwise: new bug — no evidence this ever
  worked. A release range is `<previous tag>..<tag> (first seen <time> UTC, none before)`, when the
  first occurrence follows that release and none came before it; the suspect diff is read with
  `git log <previous tag>..<tag>`.
- **Production:** only when the report comes from production. The first occurrence is read from the
  report's source, with its time zone (the error tracker's own first-seen time), never from the
  issue's date, and written in UTC. Match it against releases: `gh release list --json
  tagName,publishedAt`, and the repository's GitHub deployments (`gh api
  repos/<repo.slug>/deployments`) when it has them. The deployed version is the last one published, or
  deployed, before it. When the tracker gives the stack unminified, cite its top frame as
  `<file>:<line>`.
- **Handed cause:** only when the issue offers a cause as a guess (a section titled `Cause supposée`,
  or a cause called suspected or supposed). It is a lead, never the triage: reach your own diagnosis
  from the code on `<remote>/<base>` first, then compare it with the lead and with the issue's own
  example (the steps, values or records it names). Write `agrees — <file>:<line>`,
  `differs — <what the code shows instead>` or `not checked — <why>`, then, apart,
  `example: <what was checked | not checked — <why>>`. When they differ, the reproduction and the fix
  follow the code, not the lead.

**Ask Jev about the risk.** Once you have set the risk level and its sentence yourself, and before
you post the comment, write the bug's state to a scratch file (never in the repository):
`{ "title": "<the issue's title>", "body": "<the issue's body>", "reproduction": "<the
reproduction's path, or null>", "domain": "<the domain>", "risk": "<your one sentence>" }`. Then
run:

```bash
node .omni-loop/bin/omni.mjs decide bug-risk --state-file <state file> --old <your level> --ref "<repo.slug>#<n>"
```

It always exits 0. When it prints `unset`, keep your own level and change nothing: the step is as it
was. When it prints `<level> <confidence>` (`high 0.82`), the workspace has put this decision On and
Jev's level counts, even against yours: it is the level of the Risk line and of the risk label below,
and the Risk line ends with ` (Jev, <confidence>)`. Jev answers the level only: Kind, Domain,
Regression and the Risk line's sentence stay yours.

**The Ref line** (PRD 2648) is there only when `pr.ref` is set: `node .omni-loop/bin/omni.mjs config
pr.ref` prints `null` otherwise, and then the triage has no Ref line. When it is set, run
`node .omni-loop/bin/omni.mjs ref <n> --title "<the issue's title>" --json` (a read: nothing is
posted or changed). Its `ref` is the Ref line's value, or `none` when `ref` is null. Exit 1 (the
issue cannot be read through `gh`) gives `unreadable (gh)`. Only the marker counts: never a key
read from the issue's prose.

The triage is posted in this step, at once, with `- **Reproduction:** pending` and
`- **Branch:** pending`: neither exists yet, and every stop after this step leaves a triage on the
issue. Steps 5 and 7 fill those two lines, edited in place by its marker.

Post **one** comment on the issue (a comment is never signed), found by its marker and edited in
place on a rerun:

```bash
gh api repos/<repo.slug>/issues/<n>/comments --paginate \
  -q '.[] | select(.body | startswith("<!-- omni-bug:triage -->")) | .id'
gh issue comment <n> --body-file <file>                                          # no id: a new comment
gh api -X PATCH repos/<repo.slug>/issues/comments/<id> -F body=@<file>           # an id: edit it
```

```markdown
<!-- omni-bug:triage -->

## Triage

- **Kind:** behaviour bug
- **Domain:** <the knowledge area or code area that owns the behaviour>
- **Ref:** <ref | none | unreadable (gh)>
- **Risk:** <critical | high | medium | low> — <who is hurt, how, workaround or not>[ (Jev, <confidence>)]
- **Regression:** yes — <culprit PR or commit | green run → red run | the report's "last worked">
  | <previous tag>..<tag> (first seen <time> UTC, none before) | new bug — no evidence this ever worked
- **Production:** <deployed version> · first seen <YYYY-MM-DD HH:MM> UTC (<source>) · <count> occurrences
- **Handed cause:** <agrees — <file>:<line> | differs — <what the code shows> | not checked — <why>> · example: <what was checked | not checked — <why>>
- **Reproduction:** pending
- **Branch:** pending
```

The **Production** line is there only when the report comes from production, the **Handed cause**
line only when the issue offers a cause as a guess.

Then label the issue with the label of the risk that counted, Jev's or yours (`labels.riskCritical`, `labels.riskHigh`,
`labels.riskMedium` or `labels.riskLow`) and, for a regression only, `labels.regression`:
`gh issue edit <n> --add-label "<risk label>[,<labels.regression>]"`. A label that could not be
added is one more line in the comment.

**Open fixes.** Before the branch, look for an open pull request already on this defect. The suspect
is the file and function where your own reading of the code puts the cause. Run the search, one
command (bug #3627: the same read and the same rule `omni bug <n>` grades the **Open pull requests**
line by):

```bash
node .omni-loop/bin/omni.mjs bug open-fixes <n> <suspect file>... [--keys <KEY>,...]
```

`--keys` takes each ticket key (`<LETTERS>-<digits>`) the Ref line or the issue's title holds; leave
it out when they hold none. It prints `none`, exit 0: no open pull request names this issue, names its
ticket or changes a suspect file. Exit 1 prints one `#<m> — <title> — <why>` line per hit, or
`not judged: <why>` when gh could not read the open pull requests: sign gh in and run it again; a
search not judged is never `none`, and the branch waits for it. A pull request whose head is the
current branch, this run's own draft, never counts. Exit 2 is a usage error.

Read each hit's body and its patch of the suspect files only (`gh api
repos/<repo.slug>/pulls/<m>/files -q '.[] | select(.filename == "<file>") | .patch'`). Stop rule 9 is
a hit whose body or title names this issue or its ticket and that changes any production code, or a
hit found by file that changes the suspect function for the same behaviour: post **The open-fix
comment** on the issue; open no branch and no pull
request. Any other hit is a line of the body's **Open pull requests** (step 12), with why it is not the
same defect. Before step 12 pushes the fix, run the search again on the files the fix changed and
judge each new hit the same way. The pull request this run opened, or resumes, never counts.

**The open-fix comment.** A program reads it to wait on that pull request, so its first two lines are
these, word for word, the marker first, the link in full and never shortened to `#<m>`:

```markdown
<!-- omni-bug:open-fix -->
Another open pull request already fixes this defect: <full pull request URL>

<what it covers or lacks, and that closing it lets a new run start>
```

With several such pull requests, that line names the one that covers the defect best; the others go
below it.

## 4. The boundary

Checked here, and at every step after. A bug fix restores behaviour the product already meant to
have. It crosses the line when:

- **the right behaviour is not already settled**: no spec, knowledge register, doc or plain intent
  says what should happen, so fixing it needs a product decision;
- **the fix touches a path in `risk.storedShape` or `risk.sharedContract`**: a stored shape or an
  interface others depend on;
- **the fix needs a new screen, route or API.**

Size alone is not the test: a fix across several files is still a bug fix when none of the three
holds.

**The stop.** Crossing the line, here or at any later step, stops the skill (stop rule 4). Comment on
the issue with what crossed it, in plain words, and the command to run instead:

```bash
gh issue comment <n> --body-file <file>
```

```markdown
This is more than a bug fix: <what crossed the line, in one or two sentences>.

Run this instead, to design it first:

`/omni:brainstorm <the issue's line>`
```

Then stop. Open no pull request. A reproduction already written is kept (**A stop keeps the
reproduction**, step 7): it is committed alone on the fix branch and the branch is pushed, and the
comment links the branch and names the reproduction's path. A worktree step 5 had already cut stays
where it is, never deleted, and the hand-off names its path and its branch.

On a runner, with `OMNI_UNATTENDED` set, ask the person on the job before this comment goes up:
**Asking on a runner**, below. Anywhere else, this is the stop.

## 5. Branch

Only once **Open fixes** (step 3) printed `none`, or each hit was read and judged another defect: never
before its search ran. Cut a worktree on `branches.fix`, with `{topic}` = `<n>-<slug>`, from `<base>`
(**The base**):

```bash
git fetch <remote>
git worktree add -b <fix branch> <worktrees>/<n>-<slug> <remote>/<base>
```

Every change below is made in this worktree. Never commit on `repo.defaultBranch`, nor on `<base>`.

Edit the triage comment in place, found by its marker `<!-- omni-bug:triage -->` (step 3's
`gh api` lookup, then its `PATCH`): its `- **Branch:**` line becomes `- **Branch:** `<fix branch>``.

## 6. Words first

List the nouns and verbs the reproduction needs. Read `node .omni-loop/bin/omni.mjs kb glossary` for
them: where a term is in both it and `paths.glossary`, the page wins. When `paths.glossary` is set,
each is in it; a missing term is added there, in the section that owns it, in the same commit as the
reproduction. With no glossary, the words come from `paths.knowledge` and `paths.context`. An offline
or product-less read prints its copy or one line, and the skill carries on with what it has. A term that cannot be
defined without inventing product behaviour stops the skill with a question to the person, naming
the term (stop rule 2).

## 7. Prove red

**Point `bug-fix.reproduce`.** Before the reproduction is written, run
`node .omni-loop/bin/omni.mjs flow show bug-fix.reproduce --path <p>` (once per path the fix may touch, or with no
`--path` for the default area's hooks) and follow it (`/omni:do-work`'s **Flow points**, read from this repository's config): every `before` hook,
the kit's step (empty: only hooks run), then every `after` hook, `{issue}`, `{branch}`, `{suspect}`
(the triage's suspect) and `{boundary}` (step 4's) filled by you from this fix. A hook gives back notes you read
to write the reproduction; it never replaces it (the point allows no `replace`: the red is always a
test committed alone). End each hook with `node .omni-loop/bin/omni.mjs flow verdict bug-fix.reproduce
--from <file>`. A hook that fails (`not ok`, or a missing file) never stops the fix: the PR's
**Reproduction** section gets one line, `Hook bug-fix.reproduce failed: <why>`, and step 7 goes on.

Write the reproduction, in the domain's words:

- an acceptance scenario under `acceptance.dir` when `acceptance.enabled` is true and the harness
  (`acceptance.run`) can observe the bug;
- otherwise an ordinary test, at the level `omni kb show testing` picks.

**On the user's path.** The reproduction calls code already on `<base>` that the user's request runs:
the entry the issue's example goes through, or the function on that path where the cause sits. It never
calls a function, class, file or parameter the fix will add, and its commit holds test files only
(tests, fixtures, stories, the glossary; `git show --stat <reproduction sha>`), with no stub written to
fail. Its red is its own assertion about the value or state the issue says is wrong, or the error the
user meets thrown from production code it calls; a symbol the test names that `<base>` lacks, an import
error in the test or an error in its own setup is no red, here or in CI's `red.txt`. Mend the test and
run it again, at most `limits.attempts` times, then stop rule 5. When no test the repository runs can
reach that path, say so on the body's **Path** line (step 12) and move up to the smoke level, as under
the third reading. A reproduction that turns an existing assertion around names it and the commit that
wrote it (`git log -S`) on the **Path** line: that is a product decision (step 4) unless a spec, a
knowledge register or a person's comment on the issue, not the report itself, says it is wrong.

Run it **before any fix**:

- **It fails:** keep the failing line verbatim; it is the red evidence. Edit the triage comment in
  place, found by its marker `<!-- omni-bug:triage -->`: its `- **Reproduction:**` line becomes the
  reproduction's path.
- **It passes:** it has three readings, in this order: **it misses the bug**, **the bug is already
  gone**, or **this level cannot see it**. The third applies when the evidence points at what only
  the build changes: an error in production that the source cannot produce (a module's shape,
  CommonJS/ESM interop, server-side rendering, minification, a production-only environment value),
  or a regression range that changes the toolchain (the bundler, the package's `"type"`, the
  framework). Under the first two, stop (stop rule 3): first look for the merged pull request that
  already fixed the bug (**Who fixed it**, below), then comment on the issue; a person decides. Under
  the third, move up a level, below.
- **It cannot run in this session** (a harness or a service the session lacks): first run the
  narrowest command the repository documents for one test or one file (its agent notes, such as
  `AGENTS.md` or `CLAUDE.md`, the `testing` form, or a package script), from the directory it names.
  A note that such tests "run in CI" is no reason when the same notes name that command. A browser
  the command lacks is installed through the repository's own Playwright (`playwright install chromium`,
  run with the repository's package runner), as `omni before-after` fetches its Chromium. Only when that
  command cannot run is the evidence the sentence `Red not proven here — <why>; CI is the proof`, where
  `<why>` names the command run and the harness its output says is missing (`chromium is not installed`,
  `no .env`, `docker is not running`), never that the tests run in CI; and the skill carries on.

**Move up to the smoke level.** Under the third reading, write the reproduction as one more case of
what `commands.smoke` checks (the failing route added to the routes it loads, or the equivalent), then
run `setup`, then `commands.smoke`, before any fix. `commands.smoke` builds what the repository ships
to production, then runs checks against the built output. It is the only way to the build level: never
run a build script or a probe of your own.

- **Smoke fails:** its failing line is the red (the record's level is `smoke`), and steps 8 onward run
  as today, with `commands.smoke` green as the proof the fix works, beside the preflight.
- **Smoke passes too:** stop rule 3, with **Who fixed it**. A unit-level pass alone never reaches stop
  rule 3 while the third reading applies; a smoke-level pass does.
- **Smoke is set but cannot run in this session** (a browser or a tool the session lacks): push the
  reproduction alone on the draft PR; the red is the CI run of `commands.smoke` on it, when the
  repository's CI runs it (a workflow under `.github/workflows/` holds the command's text). When it
  does not, stop rule 7.
- **`commands.smoke` is null:** stop rule 7.

**A stop keeps the reproduction.** At stop rules 3, 4 and 7, commit the reproduction alone on the fix
branch and push the branch (`git push -u <remote> <fix branch>`). The stop's comment links the branch
and names the reproduction's path. Stop rule 7 also opens the fix PR as a draft, labelled
`labels.needsFix` (`gh pr create --draft --label "<labels.needsFix>"`), its body saying it stopped and
why. When the triage's risk is `critical`, the stop's comment starts with `> [!CAUTION]` then
`> critical — nothing is fixed.`, mentions nobody, and the hand-off prints that line first; the issue
keeps `labels.riskCritical`.

**Stop rule 7's comment** names the suspect (`<file>:<line>`), the triage's **Production** line, the
exact YAML to commit in `.omni-loop/config.yml` (`commands.smoke: <a command that builds and checks the
route>`), and the command that reruns the fix.

**Film it.** The run folder is `<worktrees>/proof-bug-<n>/<run>/` (`<worktrees>` is
`node .omni-loop/bin/omni.mjs config worktrees`, `<run>` is `<YYYYMMDD-HHMMSS>`), outside the tracked
tree. The red output goes to `red.txt` in it. A *component bug* (a front-end bug that shows in one
component, in a repository with Storybook, whose reproduction is a story and the test that renders
it) also starts Storybook once and films the story headless with Playwright, at 1280×720, as
`/omni:prove` films a criterion, to `before.webm`. Every other bug is filmed from its reproduction's
output. A story that cannot be filmed (no Playwright, Storybook does not start, the story does not
render) is no stop: keep the reason for step 12 and go on with the outputs alone.

**The preflight's output.** Every run of `commands.preflight` (or `commands.preflightFull`), here and
at steps 8 and 9, writes its whole output once to a file in the run folder, `preflight-<k>.txt`, `<k>`
counting the runs (`<the command> > <run folder>/preflight-<k>.txt 2>&1`). The agent reads that file
(`grep`, a line range), never the command again piped through `grep`, `tail` or `cut` to read another
part of the same output: a whole-app lint can take minutes a run. The preflight runs again only after a
change to the files it checks.

**The draft pull request, on the reproduction alone.** Once the reproduction failed (or smoke did), or
cannot run in this session, and before any fix, the pull request opens: a preview environment is
built from it and CI runs on it, which levels A and B of step 12's proof read. **The fix is never
committed before this draft exists.** Until `gh pr create --draft` has printed `<pr>`, the fix branch
holds the reproduction commit alone on top of the base: no fix commit, and no fix in the reproduction
commit. A fix written while red was being proven stays uncommitted until then. Pushing the
reproduction with the fix, or opening the pull request once the fix is in, is this step skipped: it is
never level B's reason, and `omni bug <n>` refuses it as one.

**The preflight on the reproduction.** Before the reproduction's commit, run the formatter the
repository uses (the one its agent notes, a package script or `commands.checks` name) on the files the
reproduction adds or changes, then `commands.preflight` (**The preflight's output**). The reproduction
is committed only once it is red for the reason of the bug and the preflight is clean on its files: its
own failing test is the one failure expected of it, and a rule it breaks (a module mock the repository
refuses, a format or type check) is mended in the test now, before the draft, never after the fix. Run
both again after any amend of that commit, before it is pushed again. A preflight failure that is not
about the reproduction's files (a script that needs a `.env` file, a service or another app the
worktree lacks, a red test elsewhere on `<base>`) never blocks the reproduction: run the narrowest lint
and test command the repository documents for those files instead, and say which it was, on one line
kept for the PR's **Verified** section, `Preflight on the reproduction: <the command run> — <clean on
its files | the failure, and why it is not the reproduction's>`. With `commands.preflight` null, the
line says `none set here`.

1. Commit the reproduction alone, with the glossary terms step 6 added, as
   `test(<scope>): reproduce <the line> (#<n>)`, signed (**Signing**). Keep its sha: it is the
   reproduction commit level B reads.
2. Push the fix branch: `git push -u <remote> <fix branch>`.
3. Write the draft's body to a file outside the repository (`mktemp`): `Closes #<n>`, then
   `## What was wrong` as the triage tells it, then `## Proof` holding the one line
   `Pending: the fix is not pushed yet.`, then the `omni sign footer` line (**Signing**). Open it
   through `/omni:pr`, as a standalone PR and as a **draft**, at point `pr.open` as `/omni:pr` says
   (its hooks see the reproduction alone) with `--issue <n>`, so its `pr.open` step can title it
   from the issue's marker (PRD 2648): base `<base>`, label `labels.bug` (subject to
   its **Labels** rules), title the fix's commit subject to come,
   `gh pr create --draft --body-file <file>`. Keep its number, `<pr>`. `/omni:pr`'s watch does not
   start here: it starts at step 12, once the fix is pushed.
4. **The marks of a pull request an agent owns.** The draft carries `labels.inProgress` (with
   `labels.bug`, subject to `/omni:pr`'s **Labels** rules) and the status comment `/omni:pr` keeps, from
   the moment it is opened, never only once the watch starts: with `gh pr create`, add
   `--label "<labels.inProgress>"`, then post the status comment right after it prints `<pr>`, state
   `implementing`, with the line `- proof: pending` (`/omni:pr`'s **The status comment**). A draft
   opened without them gets them now, before any fix is written.

**Park `red`, on a runner.** Only when `OMNI_UNATTENDED` is set (**Parking for CI**), once the draft
`<pr>` is open and before any fix is written, run
`node .omni-loop/bin/omni.mjs bug ci <n> --once --pr <pr> --reproduction <reproduction sha> --fix none --test <the reproduction's test name> --out <run folder>/ci/`.
Exit 3 (it printed `waiting: <sha>`): the job writes **no fix**: it ends on the hand-off of **Parking
for CI** with `wait red` and `fix none`. Exit 0 (the reproduction's red is proven, `red.txt` written) or
exit 1 (level B's reason): go on to step 8 in this same job, as today. `gh failed: <its last line>` is no
park: step 8 goes on and the ladder reads it as level B's reason. With `OMNI_UNATTENDED` unset, nothing
here runs and step 8 follows the draft, after **A red only CI sees** when red was not proven here.

**A red only CI sees.** When red was not proven here, no fix is written before CI's red is read: on a
runner through **Park `red`**; in a terminal, the same command without `--once` (it waits), its exits
read as **Park `red`** reads exit 0 and 1. `red.txt` counts only as **On the user's path** says; a
mended reproduction is pushed and read again (on a runner, parked again as `wait red`).
`the named test failed before its assertion on <reproduction sha>: <class>` and `no known test runner
in the failed log of <job>` are level B's reasons: the red is not proven. `the named test passed on
<reproduction sha>` is **It passes**, never level B's reason.

**The red on the reproduction counts no attempt.** A check that fails on this commit is level B's red,
the one the draft was opened to show: it counts nothing against `limits.attempts` (stop rule 5), and
nothing is fixed for it.

**Who fixed it.** Only when the reproduction passed (stop rule 3): the bug may be gone because a
merged pull request fixed it since it was first seen. Look before commenting.

- **Candidates:** the pull requests merged since the bug was first seen (the issue's date, or the
  report's "last worked") that touch the reproduction's files or the files its error trace names. Find
  them with `git log --merges -- <files>` and
  `gh pr list --state merged --search "<terms from the issue's line>" --json number,url,mergeCommit`.
- **Proven:** a candidate is proven only when you ran the reproduction, in this repository, and it is
  **red at its merge commit's first parent** and **green at its merge commit**. Run it on each commit
  in a detached worktree (`git worktree add --detach <worktrees>/<n>-probe <commit>`, the
  reproduction's files copied in, removed once it has run), the way step 7 ran it, and never edit the
  reproduction to turn it red or green. A candidate you could not run at both commits is not proven.
- **The comment** goes on the issue (`gh issue comment <n> --body-file <file>`, as step 4's stop
  does). For a proven candidate it names it and the two commits, with the reproduction's command:

  ```markdown
  The reproduction passes before any fix: the bug is already gone.

  Fixed by #<n>

  Red at <short sha> (before #<n>), green at <short sha>: `<the reproduction's command>`
  ```

  `Fixed by #<n>` names a pull request of this repository, `Fixed by <PR URL>` one elsewhere. The line
  starts its line, stands alone on it and is written once, for the one proven candidate (the earlier
  merge, when two qualify; the other becomes a `Maybe:` line).
- **The hand-off's line** (PRD 2425): for that one proven candidate, the hand-off (step 13) carries
  `Fixed by: <PR URL>` too, the proven pull request's full link on a line of its own, right after the
  `Outcome:` line (**The outcome line**), whichever repository it is in. That is the only place the
  hand-off writes it.
- **No proven candidate:** no line starts with `Fixed by`, in the comment or in the hand-off. Each
  candidate gets a `Maybe: #<n>` line and the comment keeps the two readings, the reproduction misses
  the bug or the bug is already gone:

  ```markdown
  The reproduction passes before any fix: it misses the bug, or the bug is already gone.

  Maybe: #<n>
  ```

- **No proven candidate, and the steps missing:** the pass proves nothing, so the run never reports
  the bug fixed: it asks for the steps (**Missing steps**, below).
- **The skill never closes the issue.** A person decides, and the skill stops there.

**Missing steps.** With no proven candidate, a pass is read as the bug gone only when the reproduction
followed the exact steps that show it. The steps are missing when the issue and its comments do not
say where it shows (the screen, the element, the record), what triggers it (the input, the action,
their order) or in what (the browser, the device, the data), and the run had to guess one of them; or
when the reproduction ran at a level that lacks what the steps need (a component test for a bug the
issue shows in a real browser, a fixture for data the issue names). Then the comment on the issue asks
for them, in place of the `Maybe:` comment above, found by its first line and edited in place on a
rerun, its `Maybe:` lines kept:

```markdown
<!-- omni-bug:steps -->

The reproduction passes before any fix, but it may not follow the steps that show the bug: nothing is fixed, and nothing proves it gone.

Tried: <the steps the reproduction followed, and the level it ran at>
Missing: <what the issue does not say: where it shows, what triggers it, in what browser or data>

Reply here with the exact steps, then run `/omni:bug-fix <n>` again.

Maybe: #<n>
```

On a runner (`OMNI_UNATTENDED` set), ask on the job before this comment goes up (**Missing steps on a
runner (stop rule 3)**, under **Asking on a runner**). In a terminal, post the comment, then ask in the
chat for the steps: steps given there are added to the issue as one comment, and the run carries on
from them as **After missing steps** (under **Resuming with answers**) says. Either way, a run that
ends here ends on `Outcome: need-human`, never `Outcome: already-fixed`: a person gives the steps, or
says the bug is gone.

## 8. Fix

**The draft comes first.** Step 7's draft pull request `<pr>` is open on the reproduction commit
before this step commits anything: no `<pr>` yet, back to step 7's **The draft pull request**.

Before changing a line, when `laws.source` is `knowledge`, read the knowledge the fix touches, never
the whole folder: run `node .omni-loop/bin/omni.mjs kb laws --paths <file>…` on the files the fix
will change. Under **Applies here** it prints each law (one plain line, with who must approve a
change to it), rule and decision record that reaches those files, by its `Governs:` line, its
domain or its layers, each line saying why; under **Global**, what nothing narrows, the Legal
entries included; then it counts the locked laws of other areas. The fix keeps each entry it
prints true. A fix
that would change a locked law follows **A change to a law**, and its PR waits for that person.

**Who else reads and writes it.** Before changing a line, search the other callers and writers of each
function, method, query, field or stored state the fix will change (`git grep -n <name>`; for a field or
a stored state, its column or table name too). A caller whose result changes, in any branch or mode (a
loop, an aggregate, another period), is followed once more to its own callers. Each one whose result
the fix changes is the reproduction's own branch or gets a test case in the fix commit (three at most;
the rest listed with why their new result is right); a caller the fix would make wrong means a narrower
fix; one that shares the bug and stays outside the fix is a `Follow-up:` line (step 13). A function,
method or class the fix adds is called from the diff, and a test reaches it through that call. Each
place the issue or its handed cause names is changed, or listed with why not. The body's **Callers and
writers** gives each search, its count and each hit's verdict; above twenty hits, the count and the
hits whose result changes.

Test-first, the smallest change that turns the reproduction green, in the repository's own patterns
(`node .omni-loop/bin/omni.mjs kb show conventions`). Where the cause is unit-testable, write the
failing unit test first, watch it fail, then make it pass: a test of a function the fix adds sits
beside the reproduction, never in its place. **Never edit the reproduction to make it pass.** Then
run `commands.preflight` until it is green, its output read from the run folder
(**The preflight's output**, step 7); when it is null, say so, and name it in the
PR's **Verified** section. Each red run of the fix counts as an attempt (stop rule 5).

**Film the fix.** The same reproduction, green, goes to `green.txt` in the run folder of step 7. A
component bug films the same story again, after the fix, to `after.webm`, then stops Storybook.

## 9. Guard

Answer in one sentence: which cheap check would have caught this before it shipped? When one is
guard-sized (a check script, a lint rule, a unit test), add it with its own test, and confirm it
fails on the default branch's version of the offending code and passes on the fix branch. Otherwise
the guard line is `Guard: none — <reason>`.

**A bug proven red at the smoke level.** The case the reproduction added to `commands.smoke` is the
guard. Check, read-only, whether the repository's CI runs `commands.smoke` (the command's text in a
workflow under `.github/workflows/`):

- **It does:** `Guard: <the case> in commands.smoke, run by CI`.
- **It does not:** `Guard: none — <repository>'s CI does not run commands.smoke`, and the PR body and a
  comment on the issue name the CI step to add.

The skill never edits CI: a repository's workflows are a person's to change.

**Point `bug-fix.review`.** After the guard and before mutation, run
`node .omni-loop/bin/omni.mjs flow show bug-fix.review --path <p>` (as above)
and follow it (every `before` hook, the kit's step (empty), every `after` hook; `{issue}`, `{branch}`
and `{base}` (`<repo.remote>/<base>`) filled by you), each ending in `node .omni-loop/bin/omni.mjs flow verdict bug-fix.review --from <file>`.
A hook may commit fixes, signed (**Signing**): run `commands.preflightFull` (or `commands.preflight`)
again after it (**The preflight's output**, step 7), and a red one counts as an attempt (stop rule 5), as a red fix does. A hook that
fails never stops the fix: the PR's **Guard** section gets one line,
`Hook bug-fix.review failed: <why>`, and the fix goes on.

## 10. Mutation

- **`commands.mutation` set:** commit first (it reads committed changes), run it, and read what
  survives inside the lines the fix changed. Survivors there: strengthen the test once and rerun
  once. Its last line is the mutation evidence.
- **`commands.mutation` null:** the line is `Mutation: not set here`.
- **It cannot run at all:** the line is `Mutation: not run — <its last error line>`, without a
  retry.

## 11. Record

Write `<paths.delivery>/bugs/<nnnn>-<slug>/bug.md`, the only file in that folder. It is what the
future Bugs view reads:

```markdown
# Bug <n>: <the line>

## Triage

- **Domain:** <…>
- **Risk:** <level> — <sentence>
- **Regression:** <yes — evidence | new bug — no evidence this ever worked>

## Reproduction

- **File:** `<repository path of the test or scenario>`
- **Level:** <unit | acceptance | smoke>
- **Red:** <the failing line, verbatim | Red not proven here — <why>; CI is the proof>

## Fix

<What was wrong and what changed, in two or three sentences.>

## Guard

<What it is and what it catches | none — <reason>>

## Mutation

<The last line | not set here | not run — <why>>

## Still open

- <a problem the run saw and did not fix, one sentence, as in a `Follow-up:` line | none>
```

A job that parked (**Parking for CI**) writes one plain line there, not a bullet and no follow-up: `Parked for CI: wait <red|green> on <short sha>`. Its continuation writes it (`--ci <job>`), never the park itself: a park pushes nothing (**Parking for CI**).

`## Still open` is optional (PRD 2739). Each `Follow-up:` line of the hand-off is also a bullet here, without
its repositories. Each bullet gets a file: run
`node .omni-loop/bin/omni.mjs follow-up add --source 'bug #<n>' --text '<the bullet>'` (add
`--repos <owner/name>,…` for its repositories), then commit the files on the fix branch, so they merge with
the fix. `omni bug <n>` refuses a bullet with no file, and the PR does not leave draft before then.

## A change to a law

Only when `laws.source` is `knowledge`; otherwise skip this section. A law is a locked rule or
invariant of the knowledge base: one a CODEOWNER locked with a `Locked:` line. Every rule and
invariant, locked or not, is proven by the test its `Enforced by:` line names, and a fix may change
one only with a person's answer. Step 12's `node .omni-loop/bin/omni.mjs bug <n>` names each
change to a rule or a law the range makes, one `not ok` line each, by its rule:

| rule | the range |
|---|---|
| `law-proof` | changes a file a rule's or a law's `Enforced by:` names |
| `law-text` | rewords, adds or removes a rule, a law or a domain contract in a register |
| `test-removed` | deletes a test, a law's among them |
| `law-demoted` | turns an `Enforced by:` path back to `pending` or `unenforced`, or removes the entry |
| `briefing-text` | changes the briefing (`<paths.playbook>/briefing.md`), its `points-to` file or a file one of its `See:` lines names |

**A locked law asks more.** Changing one (its text, its `Locked:` line, or the test that proves it)
also keeps the pull request's outbox check red under `law-locked`, until a CODEOWNER of the law's
files approves the pull request on GitHub. No item, label or trailer clears it. Say so in the PR's
body in one plain sentence (what breaks, and who gets hurt), and name the person
`omni kb laws --paths` printed for that law.

Each line reads `- <path> (<rule>): a change to a law needs an item ranked high in
<folder>/outbox/ and an account naming it in <folder>/outbox/accounts/.`

First ask whether the fix needs that change. When it does not, undo it and rerun: that is the most
reversible answer. When it does, keep it and raise it for a person, in the fix's folder
(`<paths.delivery>/bugs/<nnnn>-<slug>/`), under `outbox/`: **one item per change**, never two changes in one item.

1. **The items.** `omni item new` writes a PRD's items only, so write each by hand as
   `outbox/s1-<k>-<slug>.md`, in the shape every outbox item takes, `<k>` counting `01`, `02` … in
   the order the lines came:

   ```markdown
   ---
   id: s1-<k>-<slug>
   prd: <n>
   slice: s1
   rank: high
   bears-on: <law id>
   raised: <YYYY-MM-DD>
   wave: 1
   ---

   ## The question, in plain words

   <one or two sentences a business person reads: what the fix changes about the rule, and why>

   ## The decision, in plain words

   <what this fix did, in the same plain words>

   ## The intro, for fun

   <one sentence, at most 120 characters, about the question, never about a person>

   ## The punchline, for fun

   <one sentence, at most 120 characters, following the intro>

   ## The options, in plain words

   A. <what the fix did> (built).
   B. <keep the law as it was, and what the fix then does instead>

   ## What I had to decide

   <the law, its id, and the change the range makes to it>

   ## What I did meanwhile

   <what the branch holds now>

   ## What it costs to change later

   <what undoing it takes>

   ## What I could not know

   <what the knowledge, the issue and the code do not settle, each line marked (author)>
   ```

   The plain-words fields name no path, no code and no id. `<law id>` is the law's register id,
   the one `omni knowledge <id>` explains. Never invent a rationale: a gap goes in the last
   section, marked `(author)`.
2. **The account.** Write `outbox/accounts/s1.md` in the same folder, naming each change once per
   rule, as a line of `omni bug <n>` names it:

   ```markdown
   ---
   prd: <n>
   slice: s1
   graded: <YYYY-MM-DD>
   ---

   ## Risky changes

   - `<path>`
     <rule>
     item s1-<k>-<slug>
   ```

3. **Commit** the items and the account on the fix branch, signed (**Signing**), and rerun
   `omni bug <n>` until it prints `ok`: an open item is not a failure there.

On the pull request, the outbox check posts each item and stays red until a person answers it,
through the same replies as a feature PR's outbox: a person answers, never this skill. That red is
not an attempt at the fix. The PR's body and the hand-off name each item and the law it bears on.

## 12. Ship

The draft pull request `<pr>` holds the reproduction (step 7). It now gets the fix on top, its
proof and its body, and is marked ready only once `omni bug <n>` has checked that body. No `<pr>` yet:
open step 7's draft on the reproduction alone first, and only then commit the fix.

1. **Commit** on the fix branch as `fix(<scope>): <what the user gets back> (#<n>)`, with the
   session's co-author trailer, then the `omni sign trailer` line (**Signing**). The scope follows
   `omni kb show conventions`.
2. **Push** the fix branch, after **Open fixes** (step 3) once more on the production files the fix
   changed: `node .omni-loop/bin/omni.mjs bug open-fixes <n> <each file the fix changed> [--keys
   <KEY>,...]`, each new hit judged as there (stop rule 9, or a line of **Open pull requests**). Then
   `git push -u <remote> <fix branch>`. The pushed head is the fix commit,
   `<head>`. From here a red on the fix commit is one more attempt at the fix (stop rule 5); a red on
   the reproduction commit never is.
3. **Send the record to its page:** step 11's `bug.md` must exist first: when it does not, write it
   now (step 11), then follow `/omni:dossier-push <n> --kind bug`, and carry on whatever it prints.
   Keep the link it printed for the hand-off. Without the record the bug's page never exists, and
   every `proof push --kind bug` below answers `none`.
4. **The proof ladder.** Take the proof from the first level that works, in this order, and keep each
   level's reason when it does not. A pull request carries one proof, never two: level A's is the
   repository's own evidence, and levels B and C film the GIF. Levels B and C film two files with
   `node .omni-loop/bin/omni.mjs bug film <n> --before <red file> --after <green file> --out <folder>`,
   then sends them with `node .omni-loop/bin/omni.mjs dossier push <n> --kind bug` (a record that
   did not change adds nothing) followed by
   `node .omni-loop/bin/omni.mjs proof push --kind bug <n> <folder>`, which
   prints the bug page's link, then the GIF's stable link: keep that second line. The run folder is
   step 7's.

   **Level A, a preview environment.** Point `bug-fix.proof`: run
   `node .omni-loop/bin/omni.mjs flow show bug-fix.proof --path <p>` (as step 7 does) and follow it,
   every `before` hook, the kit's step (empty: only hooks run) or, when it prints `kitStep: replaced`,
   the `replace` hook, then every `after` hook, filled by you: `{issue}` `<n>`, `{base}`
   `<repo.remote>/<base>`, `{head}` `<head>`, `{pr}` `<pr>`, `{targets}`
   `<repo.slug>#<pr>`, `{reproduction}` the reproduction's path, `{out}` `<run folder>/preview/`. End
   each with `node .omni-loop/bin/omni.mjs flow verdict bug-fix.proof --from <file>`. Level A is
   reached when a hook ran, every verdict is `ok`, `{out}` holds a readable `before.*` and a readable
   `after.*` (two `.webm`, or two `.txt`) and a hook printed `env: <url> · <lifetime>`. The proof is
   then the repository's own: never run `omni.mjs bug film` or `omni proof push` at level A, and
   embed no GIF. Keep the `env:` line for the `Preview` line, and the hook's
   `evidence: <link>` line, when it printed one, for the `Evidence` line: the link is where the
   repository's evidence lives (an `https://` link, or `#<anchor>` into the pull request's body).
   With no `evidence:` line, the `Evidence` line reads `the repository's evidence in this pull request`.
   Read the Before and After lines from `before.*` and `after.*`. The hook builds the environment and
   says how long it lives; the repository's own CI removes it on `pull_request: closed`. The skill
   never creates or deletes an environment. Anything else is level A's reason, and the ladder goes on
   to B, whose GIF is then the only proof.

   **A hook is run whole.** Read every line `flow show` prints, never through `head`, `tail` or a line
   range: its last steps are the ones that publish. A sub-agent may run it: hand it the file's path and
   add no ban of your own (never "do not push", never "do not edit the pull request"), because what the
   hook pushes, publishes or edits on the pull request is part of it. An environment the hook built
   comes down only once it has published.

   **A failed hook still owes its evidence.** `omni bug <n>` refuses the pull request of a hook that
   ended `fail` until its body has an Evidence section with an `https://` link. Run it a second time,
   whole and from its first step, before level B, whatever it said the first time. When it fails again,
   go on to B and C as written, so the pull request still shows the test's red and green, then end at
   stop rule 10. Level A's reasons:

   | at level A | reason |
   |---|---|
   | `flow show` prints `hooks none` | `no bug-fix.proof hook` |
   | `flow verdict` prints `not ok` (a `fail`, or no verdict), or `flow show` fails | `hook failed: <why>`, `<why>` the line it printed, word for word |
   | `{out}` lacks a readable `before.*` or `after.*` | `no before.* or after.* in out` |
   | no hook printed the `env:` line | `no env: line` |

   **Level B, CI.** Run
   `node .omni-loop/bin/omni.mjs bug ci <n> --pr <pr> --reproduction <reproduction sha> --fix <head> --test <the reproduction's test name> --out <run folder>/ci/`.
   It waits for both commits' runs (`--wait`, 30 minutes by default); a run a CI cancelled (a
   `cancel-in-progress` CI cancels the reproduction's run when the fix is pushed) is rerun once with
   `gh run rerun`, the same commit, and waited for within that budget. On exit 0 it prints the
   folder holding `red.txt` and `green.txt`, the log lines around the test and each run's link: film
   them with `omni.mjs bug film`, push them. Exit 1 prints level B's reason on one line:
   `job <name> skipped` (a CI condition skipped the reproduction's job on the draft: the reason names
   the job, so a person can change that condition), `no failed log names <test>`,
   `the named test failed before its assertion on <commit>: <class>`, `no known test runner in the failed log
   of <job>`, `the named test did not run on <commit>`,
   `every check passed on <commit>: the logs do not list the tests that passed`, `the reproduction run was cancelled` (a CI with `cancel-in-progress`
   cancelled it when the fix was pushed, and `gh run rerun` could not bring it back, or its rerun was
   cancelled again),
   `the runs did not finish within <wait> minutes` or `gh failed: <its last line>`. The skill never
   edits CI and never marks the pull request ready to get a run.

   **Park `green`, on a runner.** Only when `OMNI_UNATTENDED` is set (**Parking for CI**), level B runs
   once instead of waiting: the same command with `--once` and no `--wait`. Exit 3 (`waiting: <sha>…`):
   the job proves at level C first (**Level C before a park**, below), then ends on the hand-off of
   **Parking for CI** with `wait green` and the fix's sha, and the ladder stops there for this job.
   Exit 0 or 1: the ladder goes on as above. `gh failed: <its last line>` is no park: it is level B's
   reason and the ladder goes on to C and D. With `OMNI_UNATTENDED` unset, level B waits as written
   (`--wait`, 30 minutes), unchanged.

   **Level C before a park.** A fix with a red and a green never parks without a proof (bug #3635): its
   continuation is a new job, often on another runner, that holds neither file, and it may never run.
   So when level A produced no proof and `red.txt` and `green.txt` (or a component bug's two clips) are
   in the run folder (a continuation that parks again makes them first: **The files again**), the job
   films and pushes them as level C does, below: `node .omni-loop/bin/omni.mjs bug film <n>`, then
   `node .omni-loop/bin/omni.mjs dossier push <n> --kind bug` and
   `node .omni-loop/bin/omni.mjs proof push --kind bug <n> <folder>`. It writes the body (steps 5 and 6)
   with level C's proof (the GIF, its `Proved on` line, the Before and After lines) and, under them,
   the one line `- **CI (level B):** being read on <short fix sha>; its GIF replaces this proof once it proves both commits`.
   The status comment's proof line becomes `- proof: A: <its reason>; B: waiting; C: reached`, and
   `omni bug <n>` checks the body (step 7 below): a proof line it refuses is mended in the body file,
   and what it refuses on the branch is the continuation's to commit. Only then does the job park.
   When level C cannot be produced (a reason of the table below), `## Proof` holds the one line
   `Pending: CI (level B) is being read on <short fix sha>`, the status comment says `C: <its reason>`,
   and the job parks. Either way the pull request stays a **draft** while parked: no `gh pr ready`,
   and `/omni:pr`'s watch waits for the continuation. A body edit, the status comment and a proof push
   are no push to the branch (**A park pushes nothing**).

   **Level C, the machine that made the fix.** Level C is reached whenever `red.txt` and `green.txt`
   exist from steps 7 and 8, whatever the kind of bug, or a continuation made them again
   (**The files again**, under **Resuming after a park**): a back-end, a command-line or a library bug
   is filmed from its two outputs as surely as a component bug. Film `red.txt` and `green.txt`, or, for a
   component bug, the two clips, `before.webm` and `after.webm`. A component bug's push prints
   two more lines, the `before.webm` link then the `after.webm` link: keep both for the `Clips:` line
   (a pinned omni that prints none leaves that line out). Red not seen in this session
   (`Red not proven here`) is level C's only reason of its own, and a continuation gives it only once
   **The files again** could not make the red; beside it, only the table's
   `the pinned omni is too old: run omni update` (`omni bug film` exits 2) and the line `omni bug film`
   or `omni proof push` exits 1 with. `reproduction test only, the screen was not filmed` is the
   wording of level C's `Proved on` line, what a produced level C says of itself: never a reason for
   level C to fail, and never a way to level D.

   **Clips that fail make the GIF of the two outputs.** A story that could not be filmed (step 7 kept
   the reason), or two clips that `omni bug film` exits 1 on (`ffmpeg not found`, or
   `ffmpeg failed: <its last line>`), are no reason for level D: the GIF of the two outputs needs no
   ffmpeg. Film `red.txt` and `green.txt` instead, push that run as above, leave out the `Clips:` line,
   and write `Storybook not filmed - <reason>` under the GIF, the reason being the story's or the
   clips' own line (`ffmpeg not found` included).

   **Level D, nowhere.** `## Proof` holds the one line
   `GIF not produced - A: <why>; B: <why>; C: <why>`, each level's reason, and the pull request stays a
   **draft**. When B's reason is `job <name> skipped`, the line names the job. Level D never stops the
   skill. B's reason is the line `omni bug ci` printed, and C's one of the table's below: `omni bug <n>`
   refuses any other, so a level D line with `red.txt` and `green.txt` on the machine is refused. A
   reason at any level, beside the ones above:

   | cause | reason |
   |---|---|
   | `omni bug film`, `omni bug ci` or `omni proof push --kind` exits 2 (the pinned omni does not know them) | `the pinned omni is too old: run omni update` |
   | `omni bug film` exits 1 otherwise | its line |
   | `omni proof push` exits 1 (`off`, `no sign-in (omni signin)`, `unreachable`, `none`, `refused (…)`) | `proof push: <its line>` |
   | at level C, red was not seen in this session (`Red not proven here`) | `red not proven here — <why>`, the why step 7 or **The files again** wrote |

   **The Proved on line.** A produced proof says where it comes from, on one line under the GIF:

   - A: `- **Evidence:** <the hook's evidence: link>`, `- **Proved on:** a preview environment`,
     then `- **Preview:** <url> · <lifetime>` from the hook's `env:` line, and no GIF: `omni bug <n>`
     refuses a GIF beside an `Evidence` line;
   - B: `- **Proved on:** CI · reproduction test only, the screen was not filmed`, each of the two
     lines ending with its run's link;
   - C: `- **Proved on:** the machine that made the fix · reproduction test only, the screen was not filmed`;
   - C, a component bug whose clips were filmed:
     `- **Proved on:** the machine that made the fix · the component filmed in Storybook`, beside its
     `Clips:` line;
   - C, left by a park `green`: level C's line, and under the After line the `CI (level B)` line of
     **Level C before a park**, which the continuation drops.

   **A skipped level A says why.** When `flow show bug-fix.proof` lists a hook for the fix's paths and
   the proof is level B or C, `## Proof` also holds the line `Level A not reached - <why>`, level A's
   reason from the table above. `omni bug <n>` refuses a level B or C proof without it: level A is
   never skipped in silence. It refuses a reason the table does not give too (#3648): a hook that never
   ran has not failed, so `hook failed:` is followed by the line `flow verdict` printed on the hook's
   output (`not ok bug-fix.proof <why>`) or the line `flow show` failed with, never by words of your
   own. A stack the hook could not bring up is the hook's own `fail` line, once the hook was run.

   **The proof in the status comment.** The `- proof:` line of the status comment `/omni:pr` keeps
   (**The status comment**, found by its marker, never `gh pr comment --edit-last`) is rewritten after
   each level of the ladder, as soon as it is known, with every level's outcome so far: reached, or its
   reason, `A: reached` or `A: <its reason>`, then `B:` and `C:` the same way, `D` when none produced a
   proof, and `not read` for a level the ladder has not come to:
   `- proof: A: hook failed: <why>; B: reached; C: not read`. A level's reason is the text the body's
   `GIF not produced` line carries, written whether a later level produced the proof or not, and a park
   (**Parking for CI**) writes `B: waiting`, with `C: reached` when it proved at level C before parking
   (**Level C before a park**). It is rewritten again whenever the head changes the proof.
   The status comment is not the body: a body rewritten later, by hand or by another tool, drops its
   `## Proof` lines and leaves the pull request looking as if it never tried to prove the fix, so the
   body's `## Proof` is never the only place a level's outcome is written.
5. **Write the body** of the pull request, shaped as below, to a file outside the repository
   (`mktemp`), ending with the `omni sign footer` line (**Signing**). At level A, read the body first
   (`gh pr view <pr> --json body`) and copy every block a hook added, from its `<!-- <name>:start -->`
   line to its `<!-- <name>:end -->` line, unchanged, after `## Risk and rollback`: rewriting the body
   never drops the repository's evidence.
6. **Put it on the pull request:** `gh pr edit <pr> --body-file <file>`, with
   `--title "<the commit's subject>"` when the draft's title differs.
7. **Check it before ready:** `node .omni-loop/bin/omni.mjs bug <n>`, in the fix's worktree. It reads
   the open pull request's body (`gh pr view`), so it runs once the body is on the pull request, and
   never before the pull request opens. Run it until it prints `ok`:

   | exit | what you do |
   |---|---|
   | `0` | `ok`: carry on. |
   | `1` | `not ok`, one line per failed check. A proof line (`no ## Proof section`, `## Proof has no image and no "GIF not produced - <reason>" line`, `## Proof's image has no "Before the fix" or "After the fix" line`, `## Proof has no "Proved on" line`, a `Proved on` line missing its `Preview` line, its mention or its `Clips:` line, a `GIF not produced` line missing a level's reason, or giving level B a reason `omni bug ci` does not print, or level C a reason it does not have (film `red.txt` and `green.txt` at level C instead), `the proof was not produced but #<pr> is not a draft: gh pr ready <pr> --undo`) is mended in the body file and put on the pull request again: no commit. `no pull request body to check` means `gh` could not read it: sign in and rerun. Any other (a second folder, a missing or empty section, a risk outside the four levels, a reproduction the branch does not change, an empty red line, an unsigned commit) is fixed on the branch: commit, push again, and send the record again when it changed. A line naming a reproduction commit that changes a file that is not a test, a **Path** or **Handed cause** the merge-base does not hold, or an **Open pull requests** line that misses an open pull request or was not judged is mended from what the code or that pull request shows: the first on the branch, the others in the body file. A line naming `law-proof`, `law-text`, `test-removed`, `law-demoted` or `briefing-text` follows **A change to a law**. Then rerun. |
   | `2` | The kit is not installed here, its config does not read, or `--base` does not resolve: say so and stop. |

8. **Watch it through `/omni:pr`** as a standalone PR: its watch starts now, once the fix is pushed,
   until it is green or stuck. Its Done row runs `gh pr ready <pr>` only once `omni bug <n>` printed
   `ok` on a produced proof (levels A, B and C). At level D the pull request stays a draft: skip that
   `gh pr ready`, and the status comment says the proof was not produced. The skill never marks the
   pull request ready to get a CI run. A red CI run on the fix commit is one more attempt at the fix:
   back to step 8, and once its fix is pushed, the ladder and steps 5 to 7 run again on the new head.

   **The After line cites the head.** At the moment the body is checked, the `After the fix` line
   cites the head commit of the pull request (the open pull request's head, or `git rev-parse HEAD`
   with `--body-file` and no pull request yet), and `omni bug` refuses any other commit. A commit
   pushed after the proof makes the proof stale: run the reproduction again at the new head and add a
   `- **Re-proved** (green, `<short sha>`): `<the passing line>`` line under the proof, changing no line
   already there.

   The body's shape:

   ```markdown
   Closes #<n>

   ## What was wrong

   <what the user saw, and why, in plain words; the files touched>

   ## Proof

   ![Before and after the fix](<the GIF's stable link>)

   Clips: [before](<the before.webm link>) · [after](<the after.webm link>)

   - **Proved on:** <the level's line>
   - **Preview:** <url> · <lifetime>
   - **Before the fix** (red): `<the failing line>`
   - **After the fix** (green, `<short sha>`): `<the passing line>`

   ## Bug

   - **Issue:** #<n>
   - **Triage:** <domain> · <risk> · <regression — <evidence> | new bug — no evidence it ever worked>
   - **Handed cause:** <the triage's **Handed cause** line | none offered>
   - **Path:** the reproduction enters at `<symbol>` (`<file>`), on `<base>` before the fix[; reverses `<assertion>` written by <commit>]
   - **Red proven:** <the failing line | Red not proven here — <why>; CI is the proof>
   - **Guard:** <what it is and what it catches | none — <reason>>
   - **Mutation:** <the last line | not set here | not run — <why>>
   - **Record:** `<paths.delivery>/bugs/<nnnn>-<slug>/bug.md`
   - **Laws:** <none | each item of **A change to a law**, its id and the law it bears on, for a
     person to answer on this PR>

   ## Verified

   - Preflight on the reproduction: <the command run> — <clean on its files | the failure, and why it is not the reproduction's | none set here>
   - <commands.preflight>: <green, or "none set here">
   - `omni bug <n>` on the open pull request's body: ok
   - <what was run and seen green, and what was not>

   ## Risk and rollback

   - **Callers and writers:** one line per search, `<the search run>` — <count>: <each `<file>:<line>`: the bug's path | kept | tested by `<test>` | why its new result is right | follow-up | named by the issue, not changed — <why>>
   - **Open pull requests:** <none | #<m> — why it is not the same defect>

   Roll back by reverting this PR.

   <the line `omni sign footer` prints>
   ```

   The `Clips:` line is for a component bug whose clips were filmed: any other body leaves it out.
   The `Preview` and `Evidence` lines are level A's alone, and at level A `## Proof` holds no image
   and no `Clips:` line:

   ```markdown
   ## Proof

   - **Evidence:** <the hook's evidence: link | the repository's evidence in this pull request>
   - **Proved on:** a preview environment
   - **Preview:** <url> · <lifetime>
   - **Before the fix** (red): `<the failing line>`
   - **After the fix** (green, `<short sha>`): `<the passing line>`
   ```
 When the clips were not filmed, `## Proof` gains
   `Storybook not filmed - <reason>` under the GIF instead. At level D, `## Proof` is the one line
   `GIF not produced - A: <why>; B: <why>; C: <why>`. The record line is a repository path, never a
   URL.

## 13. Hand off

Print, in a few lines: the issue, the PR, the fix's page beside it, what was proven and what was
not (the red line, the preflight, the level the proof reached and its `Proved on` line, or level D's
reasons, the `omni bug` line, the guard, the mutation line), each item a
change to a law raised and the law it bears on, then the line `Outcome: pr-opened` (**The outcome
line**), then one `Follow-up:` line for each problem the run saw and did not fix (**The follow-up
line**), then:

> Review the PR and merge it if it is right.

The fix's page is the link step 12's push printed. When the push was skipped, run
`node .omni-loop/bin/omni.mjs dossier link <n> --kind bug`; when it prints `none` or cannot reach the
app, say the fix has no page yet and give its issue, `https://github.com/<repo.slug>/issues/<n>`.

**A person merges.** After a stop, the hand-off is the issue, the comment the stop posted (and the
`/omni:brainstorm` line, after **The stop**), the worktree left behind, when there is one, and the
`Outcome:` line the stop rule names (**The outcome line**), then its `Follow-up:` lines, if the run
saw any (**The follow-up line**).

## Asking on a runner

At **The stop** of step 4, at stop rule 3 with missing steps and at stop rule 8, and only there (PRD 2255,
issues 3558 and 3523): when `OMNI_UNATTENDED` is set (a runner job, with nobody to read a comment) and
there is an issue, ask the person on the job before the stop comment goes up. Run by a person in a
terminal, `OMNI_UNATTENDED` is not set, and **The stop** is exactly as step 4 says. Stop rule 3 asks
its own question: **Missing steps on a runner (stop rule 3)**, below; stop rule 8 its own: **A hook
this machine cannot run**, below.

**The questions.** Write them to a scratch file, never in the repository: 1 to 4 questions in the shape
`omni ask question --file` reads, each with a `header`, a `question`, a `multiSelect` and 2 to 4 options.
An option is one way to fix it that you found: its `label` names the fix, its `description` says in one
line what it changes. **The last option of every question is `Design it first`**, described `Stop here and
brainstorm the behaviour`. The Omni page adds the free answer itself. Write the **lead** to a second
scratch file: one paragraph saying why the fix stopped, in the words of the stop comment.

**Ask.** Run
`node .omni-loop/bin/omni.mjs runner ask --file <questions file> --issue <n> --lead <lead file>`, where
`--issue <n>` is the issue the fix stopped on. It reads `OMNI_JOB`, which the runner gives each job,
checks the questions against that shape, stores them on the job and, on exit 0, prints the line the
comment ends on. Only exit 0 asked.

**The stop comment.** On exit 0, post the comment of **The stop**, found by its first line and edited in
place on a rerun (it always points at the question that waits now), with its last line the line
`omni runner ask` printed, word for word, in place of the `/omni:brainstorm` line:

```markdown
<!-- omni-bug:need-human -->

This is more than a bug fix: <what crossed the line, in one or two sentences>.

Waiting for an answer on Omni: <the Runners page link, with ?answer=<job>>
```

Then end with exit 0: open no pull request and push nothing, as for any stop. The hand-off carries
`Outcome: need-human` (stop rule 4 on a runner). The job reads Done on the runner and **Need human** on
the Omni page.

**When it does not go through.** On any other exit (an Omni app without the route, a refusal, no
sign-in, a questions file it rejects), post today's stop comment, with the `/omni:brainstorm` line, and
end as **The stop** says, with `Outcome: needs-brainstorm`. The hand-off says the one line
`omni runner ask` printed.

**Missing steps on a runner (stop rule 3).** The behaviour is settled here: only the steps that show
the bug are missing (**Missing steps**, step 7), so the questions are not about a fix. Write one
question per thing the issue does not say, 1 to 3 of them: the first with the `header` `Steps`, the
others headed by what they ask (`Where`, `Browser`), each with its `question` naming what the reproduction
tried and what it lacks, `multiSelect` false, and 2 to 4 options with no `Design it first`: the likely
values the run found in the code (the elements, the inputs, the browsers it handles), each `label` one
value and its `description` what the reproduction would then do, then the last option
`It no longer happens`, described `The bug is gone for you too; a person closes the issue`. The Omni
page adds the free answer, where the person writes the steps. The lead says, in the words of the
comment, that the reproduction passed, what it tried and what is missing. Ask as above. On exit 0, the
comment is step 7's missing-steps comment, its `Reply here` line replaced by the line `omni runner ask`
printed, word for word. On any other exit, post that comment as written: it asks on the issue. Either
way, push nothing more, end with exit 0, the hand-off carrying `Outcome: need-human` (stop rule 3 with
missing steps); after a failed ask it says the one line `omni runner ask` printed.

**A hook this machine cannot run (stop rule 8).** The behaviour is settled here: only the machine falls
short, so the question is not about the fix. Write one question, its `header` `Check on the runner`, its
`question` naming the hook, what it refused (the commit or the push) and why, from the hook's own output,
`multiSelect` false, and two options, with no `Design it first`:

- `Push without this check`, described `Push once with the escape hatch the hook names; CI runs the check
  and the pull request says why`;
- `Runner fixed, run the check`, described `Answer once this runner can run the check; the fix runs it
  again`.

The lead names the hook, why this machine cannot run its check, and the escape hatch the hook names
(its own words: a flag, a variable). Ask as above. On exit 0, the stop comment is this one, found by its
first line and edited in place on a rerun, on the issue and, when step 7's draft is open, on the pull
request too. Push nothing more, and end with exit 0, the hand-off carrying `Outcome: need-human` (stop
rule 8 on a runner). On any other exit, post the same comment with no waiting line, its last line
`A person decides: make this machine able to run the check, or push once with the escape hatch and say
why on the pull request.`, and end with `Outcome: blocked`. The hand-off says the one line
`omni runner ask` printed.

```markdown
<!-- omni-bug:need-human -->

<the hook> refused the <commit | push> on this runner: <why, from its output>. Its escape hatch,
`<the escape hatch the hook names>`, is never passed without an answer. The fix is on
`<fix branch>` as far as it was pushed.

Waiting for an answer on Omni: <the Runners page link, with ?answer=<job>>
```

## Resuming with answers

Only with `--answers <job>` (PRD 2255): the run resumes one that stopped at step 4, at stop rule 3 with missing steps or at stop rule 8, and asked on its job
`<job>`, and a person answered on the Omni page. Run step 0, then:

**Read the answers.** Run `node .omni-loop/bin/omni.mjs runner answers <job>`. It prints the job's row as
one line of JSON: its `questions`, its `answers` (each question's text to its answer: an option's label,
the labels of a multi-select, or the person's own words) and `byLogin`, the login of whoever answered.
When it exits 1, or the row holds no answers, stop with the line it printed and touch nothing: no
comment, no branch, no push (stop rule 6, `Outcome: blocked`).

**Say what was decided.** Post on the issue one comment, found by its first line and the line
`Job <job>`, and edited in place on a rerun. A decision of another job is a comment of its own:

```markdown
<!-- omni-bug:decision -->

Decided in Omni by @<login>

Job <job>

**<the question's header>** — <the question>
<the answer>
```

One `**<the question's header>**` block per question, in the order they were asked.

**Carry on.** After step 4's stop, go on from step 3, the triage, with the answers as the behaviour wanted: they settle the
decision the stop named, and that one only, so step 4 does not stop on it again. A line crossed for any
other reason, at step 4 or after, is a new stop. The reproduction, the fix, the guard and the pull
request run as written, and a person merges the pull request.

**After missing steps.** When the questions were stop rule 3's (`Steps`), the answers are the steps: go
on from step 7 on the fix branch, which holds the reproduction the stop pushed, and write the
reproduction again to follow them, at a level that has what they need. Red: steps 8 onward run as
written. Still passing with the steps followed: stop rule 3 with **Who fixed it** again, its comment the
`Maybe:` one, and the steps are never asked twice: `Outcome: already-fixed`. Every answer
`It no longer happens`: comment on the issue that the person says the bug is gone, never close it, and
end on `Outcome: already-fixed`. Answers that give no step and do not say it is gone post step 7's
missing-steps comment again, asking nothing on the job: `Outcome: need-human`.

**After stop rule 8.** When the question was `Check on the runner`, the behaviour is already settled: go
on from the step that stopped, on what `<remote>` holds (the fix branch and its draft pull request,
fetched and checked out in a worktree as step 5 does). What the stopped job had not pushed (the fix, its
guard, its record) stayed on the stopped job's runner and is not restored: steps 8 to 11 write it again,
test-first, on the reproduction already on the branch. Then, at the commit or push the hook refused:

- `Push without this check`: it passes the escape hatch the hook names, once, for that commit or push
  only, and every other hook runs as written: the pull request body says so, one line under
  **Verified**: `Skipped on the runner: <the hook> — <why this machine could not run it>; decided in
  <the decision comment's link>; CI runs it`.
- `Runner fixed, run the check`: it runs as written, with no escape hatch. When the hook still cannot
  run its check, stop as stop rule 8 says without asking again, since it is never asked twice, and end
  with `Outcome: blocked`.
- The person's own words are read for which of the two they mean. Words that mean neither stop as the
  line above does.

**Design it first.** When an answer is `Design it first`, stop as step 4 does: post the stop comment with
the `/omni:brainstorm` line, open no pull request, push nothing, and end with exit 0, the hand-off
carrying `Outcome: needs-brainstorm`.

**Another decision.** When the fix meets another decision, it asks again, as **Asking on a runner**: this
resume is a job of its own, and gets its own **Need human**. It asks nothing it was already told.

## Parking for CI

Only when `OMNI_UNATTENDED` is set (PRD 3480: a runner job, which keeps its slot while it waits). A
person in a terminal has it unset and nothing here applies: level B keeps `--wait 30`, unchanged.

A job **parks** where it would wait for CI: it ends, its slot is freed, and Omni starts its
continuation (**Resuming after a park**) when the awaited runs finish, or after two hours. There are
two parks and no other: **Park `red`** at step 7, once the draft is open and `omni bug ci --once
--fix none` exits 3, and **Park `green`** at step 12 level B, once the fix is pushed, level A produced no
proof and `omni bug ci --once` exits 3. It proves at level C before it ends (**Level C before a park**,
step 12). **No park** on `gh failed: <its last line>` (a 403 on the runs
when the installation lacks Actions: read): that line is level B's reason and the ladder goes on to C
and D. A park never marks the pull request ready and never merges.

**A park pushes nothing.** From the push of the commit a park waits on until its continuation starts, no
commit goes to the fix branch: not the record, not its `Parked for CI` line, not a follow-up file. A CI with
`cancel-in-progress` cancels the awaited commit's runs on the next push, and a cancelled run hides the red
or the green the park waits for. The continuation writes the record from the parked head. A body edit,
the status comment and a proof push are not pushes: the level C proof a park `green` leaves goes up
before it ends.

**The hand-off lines.** A parked job writes, once, before the hand-off's closing line, two plain lines
that each start their line and stand alone on it (no bullet, no quote, no bold, no code span), in this
order:

```text
Outcome: waiting-ci
Waiting for CI: <owner/repo>#<pr> · wait <red|green> · reproduction <sha> · fix <sha|none> · test <name> · attempt <k>
```

`wait red` parks before any fix is written, so its `fix` is `none`; `wait green` names the pushed fix
commit. `<repo>` is `repo.slug`, `<test>` the reproduction's test name, and `attempt` counts the red
runs on fix commits seen so far: `0` at the first park. The record's `## Still open` (step 11) says
that the job parked and on what. Nothing else in the record changes. A line that is missing a part is
read by the runner as `Outcome: blocked`, so write every part.

## Parking on an outage

Only when `OMNI_UNATTENDED` is set (#3641). An outage of the Omni app or of GitHub is never a reason to
end `blocked`: the job parks and Omni continues it once the service is back.

**The calls that depend on a service** run through the guard, never bare:
`node .omni-loop/bin/omni.mjs outage guard --service <omni|github> --step "<what this call does>" -- <the call>`.
They are: every `git push` and `git fetch` (`github`), every `gh` call that writes (`gh pr create`,
`gh pr edit`, `gh pr ready`, `gh issue comment`, `gh issue edit`; `github`), and `omni runner ci`,
`omni runner answers`, `omni runner ask`, `omni proof push` and `omni dossier push` (`omni`). The guard
prints what the call printed and exits as it did, tried again for 5 minutes while its failure reads as
an outage. A failure of the call's own (a 404, a 422, a rejected push, a refusal) passes through at once
and is handled as this skill says for it.

**Exit 75 parks.** Its last line is `outage: <service> · step <step>`. Stop where you are: keep what is
done (a commit already pushed stays; nothing more is pushed; a proof not yet sent stays in the run folder,
the continuation sends it), comment nothing more, and write, once, before the hand-off's closing line:

```text
Outcome: waiting-ci
Waiting for outage: <owner/repo>[#<pr>] · service <omni|github> · step <step> · since <ISO 8601, UTC> · attempt <k>
```

`#<pr>` only once the draft is open. `since` is when this chain of outages began: now, at the first park;
the park's own `since`, kept as it is, when a continuation parks again. `attempt` is 1 at the first park,
and the park's `attempt` + 1 when a continuation parks again. Omni continues it 15 minutes later, then
30, then every hour.

**After 24 hours, the job gives up.** A continuation whose park's `since` is 24 hours old or more, and that
meets the outage again, does not park: it ends `Outcome: blocked` with
`Blocked: outage: <service> since <since>, at <step>`, a line Buddies and the Omni page read as an outage.

## Resuming after a park

Only with `--ci <job>` (PRD 3480): Omni started this run because the CI runs job `<job>` parked on have
finished, or two hours passed, or because the outage it parked on had its pause (#3641). Run step 0, then
`node .omni-loop/bin/omni.mjs outage guard --service omni --step "read the park" -- node .omni-loop/bin/omni.mjs runner ci <job>`.
It prints the park (`repo`, `pr`, `wait`, and `reproduction`, `fix`, `test`, `attempt` for a CI park, or
`service`, `step`, `since`, `attempt` for an outage park) and the minutes since it parked, as one line of
JSON, read from the Omni app. Exit 75: the Omni app is still out of reach and the park cannot be read, so park again as **Parking on
an outage** says, with `since` now and `attempt` 1. When
it exits 1 (the job did not park), stop with the line it printed and touch nothing (stop rule 6). Check out the
fix branch at the parked head (`git fetch <remote>`, then the branch of pull request `<pr>`), and go on
from the park:

- **After `wait outage`.** Go back to the step the park names and do it again, through the guard, from
  the parked state (the fix branch at its pushed head when `pr` is set; the branch as the job left it,
  read from the remote, when it is not). It passes: go on as the skill says from there. It meets the
  outage again: park again, or give up after 24 hours (**Parking on an outage**).
- **After `wait red`.** Read the reproduction again:
  `omni bug ci <n> --once --pr <pr> --reproduction <reproduction> --fix none --test <test> --out <run folder>/ci/`.
  Exit 0, red proven: go on to step 8, as written, once `red.txt` passes step 7's **A red only CI
  sees**; `the named test passed on <commit>` is **It passes**, as there.
  Any other reason (`job <name> skipped`, `the named test failed before its assertion on <commit>: <class>`,
  `no known test runner in the failed log of <job>`, `the named test did not run on <commit>`,
  `every check passed on <commit>: the logs do not list the tests that passed`, `no failed log names <test>`, `the reproduction run was cancelled`, or `exit 3` after the two hours, whose
  reason is `the runs did not finish within 120 minutes`): keep it as level B's reason, run the
  reproduction here before any fix (**The files again**), write the fix (steps 8 to 11), and at step 12
  go **straight to level C**. **Never park a second time on a red CI
  cannot see**: level B is not read again and the job ends at level C or D, never on a second
  `waiting-ci`.
- **After `wait green`.** Read level B once, with `--once` and both commits. Green with the red proven:
  film and push the proof as written, `omni dossier push <n> --kind bug` first (step 11's `bug.md`
  written first when it is missing), so the bug's page exists before the proof reaches it, and B's GIF
  replaces the level C proof the park left, its `CI (level B)` line with it: one proof per pull request.
  A red on the fix commit is one more attempt (stop rule 5), `attempt` + 1: under `limits.attempts`, fix, push and park again, `wait green` with `attempt` + 1; at
  `limits.attempts`, stop as stop rule 5 says. A red on the reproduction commit is never an attempt.
  Not finished after two hours: level B's reason is `the runs did not finish within 120 minutes`.
  **Keep or upgrade, never degrade.** On any reason of level B, that one included, a level C proof the
  park left on the pull request (**Level C before a park**) is kept: it stays as it is, its
  `CI (level B)` line dropped, the status comment's proof line becomes
  `- proof: A: <its reason>; B: <its reason>; C: reached`, and steps 12.7 and 12.8 run on that body.
  Otherwise the ladder goes on to C, with the files made again (**The files again**).

**The files again.** Level C films the `red.txt` and `green.txt` of steps 7 and 8, and they stay on the
machine that parked: a continuation is a new job, often on another runner or in a fresh folder. Before
it concludes `red not proven here`, a continuation makes them as steps 7 and 8 do, in a run folder of
its own (step 7's **Film it**):

- **red:** the reproduction's test at the reproduction commit, before any fix: after `wait red`, at the
  parked head, which is that commit; after `wait green`, in a detached worktree
  (`git worktree add --detach <worktrees>/<n>-red <reproduction>`, `commands.setup` run there when the
  repository needs it, removed once the test has run). Its failing output goes to `red.txt`, and it
  counts only as **On the user's path** says.
- **green:** the same test at the head, in the fix's worktree, its passing output to `green.txt`.

Level C then films them as written, with level C's `Proved on` line. Only when the test cannot run here
(step 7's **It cannot run in this session**) or does not fail on its own assertion at the reproduction
commit is level C's reason `red not proven here — <why>`, `<why>` naming the command run and what it
printed.

A continuation does everything else as the skill says: the same comment, branch, signing and body. It
pushes only to a fix pull request that is still a draft, never to one a person approved.

## The outcome line

Every end of the skill, the pull request or any stop, writes one line to the hand-off that says how the
run ended (PRD 2425), `Outcome: <word>`. A runner reads it from the job's log and the Omni page shows
it. The line is plain text that starts its line and stands alone on it: no bullet, no quote, no bold, no
code span. It is written once, before the hand-off's closing line, and its word is the end the run took,
never another.

| The word | The run ended |
|---|---|
| `pr-opened` | at step 12 with the pull request open: step 13's hand-off |
| `already-fixed` | at stop rule 3: the reproduction passes before the fix, with a merged pull request proven to have fixed it or the exact steps followed |
| `need-human` | at stop rule 2, at stop rule 3 when the steps are missing (**Missing steps**), or at stop rule 4 or 8 on a runner whose `omni runner ask` exited 0 |
| `needs-brainstorm` | at stop rule 4 anywhere else, or on an answer `Design it first` |
| `not-a-bug` | at stop rule 1 |
| `stuck` | at stop rule 5 |
| `blocked` | at stop rule 6 or 7, or at stop rule 8 when no one was asked |
| `blocked` | at stop rule 9: another open pull request is already on this defect |
| `blocked` | at stop rule 10: a proof hook's evidence is not on the pull request |
| `waiting-ci` | at a park of **Parking for CI** or **Parking on an outage**, on a runner only: it writes the `Waiting for CI:` or the `Waiting for outage:` line after it |

A run that ends on the word `blocked` adds one line after its `Outcome:` line, `Blocked: <the reason>`: the stop's reason in the words its comment
or hand-off gives it, on one line of at most 500 characters, plain text as the `Outcome:` line is. The runner
sends it as the job's reason, which the Omni page and the apps that read the job show; a blocked end with no
`Blocked:` line ends with no reason.

Stop rule 3 adds one line after it, `Fixed by: <PR URL>`, and only for a pull request **Who fixed it**
has proven: its full link, whichever repository it is in, on a line of its own. A `Maybe:` candidate
never gets one, nor does any other end, and a run that proved none writes none.

**The follow-up line** (PRD 2508). At any end, a run that saw a problem and did not fix it writes one
`Follow-up:` line for it, after the `Outcome:` line and before the hand-off's closing line. A fix stays
one cause and one pull request, so the problem is left for an app to offer a fix on, and the line is
for the program that reads it:

```text
Follow-up: demo-org/nimbus-backend-php · The kernel's Peppol check sends company data the e-invoicing service rejects (4,110 times).
```

- One line per problem, plain text that starts its line and stands alone on it: no bullet, no quote,
  no bold, no code span. The paragraph a person reads may say the same in prose.
- **The repositories:** one or more `owner/name`, comma-separated with no space, the ones the problem
  lives in as far as the run saw. At most ten. Then ` · `, then the summary.
- **The summary:** one sentence of what the run saw (a count, a file, a log line, a check), at most
  300 characters. Never a guess: a `Maybe:` never becomes a follow-up.
- **Never** the bug this job fixed, never a customer's, a tenant's or a person's name, and never a
  secret: an app outside the workspace reads it.
- **Also a file:** each line is a `## Still open` bullet of the record and a `follow-up add` file (step 11).
- **At most five** lines, at any outcome: a `stuck` or `already-fixed` run may have seen one too. A run
  that saw none writes none.

## Stop rules

Written verbatim, so they are never argued away. Each ends on the word its hand-off's `Outcome:` line
carries (**The outcome line**):

1. Not a behaviour bug: triage comment `Kind: tooling`, stop: `Outcome: not-a-bug`.
2. A term cannot be defined without inventing behaviour: stop and ask: `Outcome: need-human`.
3. The reproduction passes before the fix (a unit-level pass alone never reaches this rule while the third reading applies): stop, comment on the issue, with `Fixed by #<n>` (or `Fixed by <PR URL>`) only for a pull request proven red at its merge's first parent and green at its merge (**Who fixed it**), else `Maybe:` lines. Never close the issue. With no proven pull request and the exact steps missing (**Missing steps**), the comment asks for them instead (on a runner, ask first: **Asking on a runner**): `Outcome: need-human`, never already-fixed. Otherwise the hand-off: `Outcome: already-fixed`, then `Fixed by: <PR URL>` for that proven pull request only.
4. The boundary is crossed: stop, comment with the `/omni:brainstorm` line (on a runner, ask first: **Asking on a runner**): `Outcome: needs-brainstorm`, or `Outcome: need-human` on a runner whose `omni runner ask` exited 0.
5. `limits.attempts` red attempts at the fix, or at CI on the fix commit (a check failing on the reproduction commit is never one), or mends of a reproduction whose red is not yet the issue's (step 7, **On the user's path**): the PR stays draft, labelled
   `labels.needsFix`, with a comment saying what is stuck, and the issue gets a comment linking it:
   `Outcome: stuck`.
6. `--answers <job>` whose answers `omni runner answers` cannot read, or reads empty, or `--ci <job>` whose park `omni runner ci` cannot read: stop with its
   line and touch nothing: `Outcome: blocked`. An Omni app out of reach is no reason of this rule: the guard's exit 75 parks (**Parking on an outage**).
7. The bug lives in the build and the repository commits no `commands.smoke` it can run: stop, keep the reproduction, comment on the issue with the suspect, the production evidence and the line to commit. Never fix without red. The same when no test the repository runs reaches the bug's path (step 7, **On the user's path**) and no `commands.smoke` can run. `Outcome: blocked`.
8. A git hook refuses a commit or a push because this machine cannot run its check (a tool it lacks or has at another version, a registry that refuses it), not because of the change: never pass its escape hatch on your own. A hook that refuses the change itself (a finding, a red test) is no stop: fix the cause (the briefing's **Hooks**). Keep the work on the fix branch, and comment on the issue, and on the draft pull request when it is open, with the hook, why it refused and the escape hatch it names (on a runner, ask first: **Asking on a runner**; in a terminal, ask in the chat, and carry on from the answer as **Resuming with answers** does after stop rule 8): `Outcome: blocked`, or `Outcome: need-human` on a runner whose `omni runner ask` exited 0.
9. Another open pull request names this issue or its ticket and changes production code, or changes the suspect function for the same behaviour (**Open fixes**, step 3, before the branch or before the fix is pushed): stop, post **The open-fix comment** (step 3) on the issue, open nothing new (a draft already open stays a draft): `Outcome: blocked`, then `Blocked: open pull request <full pull request URL> already fixes this defect`.
10. A `bug-fix.proof` hook applies and its evidence is not on the pull request after its second run (step 12, **A failed hook still owes its evidence**): the pull request stays a draft with the proof of level B or C, and a comment on it gives the hook's `fail` line and what a person can do: `Outcome: blocked`.

For rules 3, 4 and 7, the reproduction is committed alone on the fix branch and the branch is pushed
(step 7, **A stop keeps the reproduction**).

For rule 5 with a PR already open: `gh pr ready <pr> --undo`, add `labels.needsFix`
(`gh pr edit <pr> --add-label "<labels.needsFix>"`), comment on the PR with what is stuck, and
comment on the issue with the PR's link.

## Never

- **Search the product's knowledge before deciding.** Before deciding anything the spec does not settle, search it (`search_knowledge` from the `omni-knowledge` server when the session has it, else `node .omni-loop/bin/omni.mjs kb search <query>`), read each entry it relies on whole (`get_knowledge`, else `node .omni-loop/bin/omni.mjs kb get <id>`), and cite the ids in the outbox item that records the decision.
- **Never merge.** A person merges the PR; the skill stops at the hand-off.
- **Never fix before red.** The reproduction runs, and fails, before any fix, or says it could not
  run.
- **Never edit the reproduction to make it pass.**
- **Never reproduce through code the fix adds**, nor commit production code with the reproduction, nor
  count a setup error or a symbol the test names that `<base>` lacks as its red.
- **Never delete the reproduction, its branch or its worktree on a stop.**
- **Never edit a repository's CI workflows**, and never run a build script or a probe of your own:
  the build level is reached only through `commands.smoke`.
- **Never mark the PR ready before `omni bug <n>` printed `ok` on its open body**, and never mark it ready to get a CI run: a proof that was not produced keeps it a draft.
- **Never write a `Fixed by` line for a pull request that is not proven**, and never close the issue.
- **Never report a bug already fixed on a pass that did not follow its exact steps**, with no merged
  pull request proven to have fixed it: ask for the steps (**Missing steps**, step 7).
- **Never write two `Outcome:` lines**, nor one for an end the run did not take, nor a hand-off
  `Fixed by` line for a pull request that is not proven.
- **Never cross the boundary** to finish a fix: stop, and hand over the `/omni:brainstorm` line.
- **Never park unless `OMNI_UNATTENDED` is set**, never on `gh failed: …`, never twice on a red CI cannot see, never write a fix while parked on `wait red`, never park `green` before it tried level C on the `red.txt` and `green.txt` the machine holds, and never let a continuation drop a level C proof the park left for a lesser one: a person in a terminal keeps `--wait 30`.
- **Never pass a hook's escape hatch on your own**: only a person's answer `Push without this check`
  passes it, once, for the commit or push the hook refused (stop rule 8).
- **Never ask on a job unless `OMNI_UNATTENDED` is set**: a person in a terminal gets the stop as it is.
  Never carry on from answers that could not be read, and never read the answers as a leave to merge.
- Never commit on `repo.defaultBranch`.
- Never report anything as proven that was not run.
- Never open a PRD, an inbox folder, a plan or an outbox item for a bug fix, save the items
  **A change to a law** asks for, and never batch several bugs into one PR.
- Never answer an item of the fix's outbox: a person does.

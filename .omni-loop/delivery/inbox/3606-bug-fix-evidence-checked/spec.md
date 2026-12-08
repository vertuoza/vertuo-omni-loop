---
prd: 3606
title: omni bug and omni bug ci check the evidence a bug fix claims
blocked-by: none
spec: file
phase0: server
---

## Problem

#3603 (a draft, not merged) changes the text of `/omni:bug-fix`. It asks the agent for four things
before a fix is marked ready: a reproduction that enters by code the user's request runs, a read of
the other callers and writers of what the fix changes, a search for an open pull request already on
the defect, and a comparison with the cause the issue hands over. The agent reports each one as a
line of the pull request's body: **Path**, **Callers and writers**, **Open pull requests**,
**Handed cause**.

Nothing reads those lines. `omni bug <n>` grades the record, the commits and the `## Proof` section,
and `omni bug ci` reads CI, and neither looks at them:

- `omni bug` never opens the reproduction commit. A commit that also holds a stub, or the fix
  itself, passes.
- `omni bug` never reads the **Path** line. A reproduction that calls a function the fix adds
  passes.
- The searches behind **Callers and writers** and **Open pull requests** are run by the agent and
  counted by the agent. A search never run, or run before the last push, passes.
- `omni bug ci` takes any failed job whose log holds the test's name as the red
  (`kit/lib/bug/ci.ts`, `redJob`). A test file that fails to import, a setup that throws or a fatal
  error before the first assertion counts as the bug reproduced.
- On a commit where every check passed, `omni bug ci` prints `every check passed on <sha>` and
  reads no log. Whether the named test ran and passed (the bug is not reproduced) or never ran (CI
  cannot see it) is left to the agent, who reads the log by hand.
- When another open pull request is already on the defect (#3603's stop rule 9), the run ends on
  `Outcome: blocked`, the word stop rules 6, 7 and 8 also end on. Whoever reads the outcome cannot
  tell "a fix is already open" from "this machine could not go on".

A rule only its author checks is a rule kept when it is cheap. The four rules of #3603 are the
expensive ones.

**This PRD depends on #3603.** Every check below reads a line #3603 makes the skill write. No slice
starts before #3603 is merged, and a change to its lines before it merges changes this spec first.
**The effect of #3603 is not measured yet:** no run of the skill has used its text, so nobody knows
how often an agent skips one of the four rules. This PRD is not justified by a count of failures. It
is justified by the rule the kit already keeps for the proof (PRD 2100, PRD 2741): what a bug fix
claims, the pinned CLI reads.

## Solution

`omni bug <n>` and `omni bug ci` do the checking, from the lines the body already carries. There is
no new command: a command the agent must remember is a command the agent can skip, and step 12 of
the skill already runs both.

**1. A test path** (`kit/lib/bug/test-paths.ts`, new, pure). One rule says whether a path is a test
file, shared by the checks below:

- a folder named `test`, `tests`, `__tests__`, `e2e`, `fixtures`, `__fixtures__`, `stories` or
  `__snapshots__` anywhere in the path;
- a file named `*.test.*`, `*.spec.*`, `*.e2e.*`, `*.stories.*`, `*Test.php` or `*.feature`;
- the glossary (`paths.glossary`) and anything under `acceptance.dir`, when they are set;
- any glob of the new config key `bug.testPaths` (a list, empty by default), for a repository whose
  tests live elsewhere.

Every other path is production code.

**2. The reproduction commit holds tests only** (`kit/lib/bug/verdict.ts`). The reproduction commit
is the oldest commit of the range that adds or changes the record's reproduction file. Each path it
changes is a test path, or the verdict is `not ok`:

```text
- the reproduction commit <short sha> changes <path>, which is not a test file: commit the reproduction alone, then the fix
```

A range whose reproduction file was never committed is already a fault today; nothing changes there.

**3. The Path line** (`kit/lib/bug/evidence.ts`, new, pure: it reads the body's lines; the command
gives it what git and GitHub answered). The body holds one line
``**Path:** the reproduction enters at `<symbol>` (`<file>`), on `<base>` before the fix``, or
#3603's other form, which says no test reaches `<symbol>` (`<file>`) and the smoke does. In both:

- `<file>` is production code (rule 1) and exists on the merge-base with `<base>`;
- the last name of `<symbol>` (after its last `.`, `::`, `#` or `\`) is a whole word in that file as
  it stands on the merge-base.

A symbol found there is a symbol the fix did not add. Anything else is a fault:

```text
- **Path** names <symbol> in <file>, which <base> does not hold: the reproduction must enter by code the user's request already runs
- the body has no **Path** line
```

**4. The Handed cause line.** When it reads `agrees — <file>:<line>`, that file exists on the
merge-base and has that line. `differs`, `not checked` and `none offered` are read as written: they
are a judgement, and no command can redo a judgement.

**5. The Callers and writers searches are run again.** Each line under **Callers and writers**
starts with its search in backticks, then ` — <count>:`. `omni bug` runs the search again on the
head's tree and compares the number of matching lines with `<count>`.

- **Only one shape of search is run:** `git grep -n` with any of `-w`, `-i`, `-F`, `-E`, one
  pattern (bare, quoted, or after `-e`) and, optionally, `--` and pathspecs. `omni bug` cuts the
  line into arguments itself and calls `git grep` with them, with no shell. It never runs a command
  line read from a pull request.
- A search of another shape, or one that holds `$`, a backtick, `|`, `;`, `&`, `<`, `>` or a line
  break, is **not judged**, and not judged is a fault (BL-GATE-1), naming the shape to write.
- A count that differs is a fault that gives both numbers and what to do. A search that finds
  nothing is a fault too: it does not even find the definition.
- A fix whose range changes production code and whose body lists no search is a fault.

```text
- **Callers and writers**: `git grep -n applyDiscount` finds 14 lines at <short head>, the body says 12: read the new hits and write the line again
- **Callers and writers**: `<search>` was not judged: only `git grep -n [-w] [-i] [-F|-E] <pattern> [-- <path>…]` is run again
- **Callers and writers**: `git grep -n aplyDiscount` finds nothing at <short head>
```

**6. The open fixes are searched again.** `omni bug` runs #3603's three searches itself, through
`gh pr list --state open`: the pull requests that name this issue's number, those that name its
ticket key (a `<LETTERS>-<digits>` key in the issue's title or its `Ref` line; none, no search),
and those that change a production file this fix changes. The pull request being graded, and any
whose head is the current branch, never count. Every other hit must be named on the
**Open pull requests** line as `#<m>`:

```text
- **Open pull requests** does not name #<m> (<its title>), an open pull request that <names this issue | names <key> | changes <file>>: read it, then stop on stop rule 9 or say on the line why it is not the same defect
- **Open pull requests** was not judged: gh failed: <why>
```

`none` is right only when the three searches find nothing. More open pull requests than one read
returns (1000) is not judged, with that reason.

**7. `omni bug ci` accepts a red only on the named test's own failure** (`kit/lib/bug/ci.ts`, and
`kit/lib/bug/runners.ts`, new, pure). A failed job whose log names the test is no longer enough. The
log is read by the runner that wrote it, from a table of two entries, Vitest and Jest together, and
PHPUnit:

- **accepted:** the runner reports the named test as failed, on an assertion (an expectation that
  did not hold) or on an error thrown while the test's body ran;
- **refused**, each with its class in the reason: the file failed to load (`suite did not load`), a
  module, class, function or method was not found (`missing symbol`), a syntax or fatal error
  (`fatal error`), or the failure sits in a setup or teardown hook (`setup failed`);
- **refused**, a log no entry of the table reads (`no known test runner`).

```text
the named test failed before its assertion on <short sha>: <class>
no known test runner in the failed log of <job>
```

Both are level B reasons: `kit/lib/bug/proof-body.ts` (`LEVEL_B`) accepts them on a "GIF not
produced" line, and the proof ladder goes on to level C, where this machine runs the test. A third
runner is one more entry of the table, with its test.

**8. On an all-green commit, `omni bug ci` says whether the test ran.** When every check of the
reproduction commit passed, it reads the logs of the jobs that passed (it reads only failed jobs
today) and prints one of:

```text
the named test passed on <short sha>
the named test did not run on <short sha>
every check passed on <short sha>: the logs do not list the tests that passed
```

The first means the reproduction does not reproduce: the skill reads it as **It passes** (stop rule
3's readings), never as a level B reason, and `LEVEL_B` refuses it. The second and the third are
level B reasons. All three exit 1, as `every check passed on <sha>` does today; the bare line is no
longer printed. PHPUnit's default output lists no passing test, so a PHPUnit job without a listing
gives the third line: it is said, never guessed.

**9. The skill says what the checks read** (`kit/plugin/skills/bug-fix/SKILL.md`). Step 12's
**Check it before ready** names the new faults in one sentence, and three gaps of #3603 are closed
in its text:

- **A draft already open when stop rule 3 is reached.** After **A red only CI sees**, the draft is
  open before CI shows the named test passing. With `Outcome: already-fixed` the skill closes the
  draft with a comment naming the pull request that fixed the bug, and keeps the branch. With
  `Outcome: need-human` (the steps are missing) the draft stays open, labelled `labels.needsFix`,
  its body saying it stopped and why.
- **Step 5 resumes a fix branch that exists.** When `<fix branch>` already exists, on the remote
  or here, the worktree is added on it (`git worktree add -B <fix branch> … <remote>/<fix branch>`)
  in place of failing on `-b`, as `/omni:mega-bug-fix` already does. Its commits are read before
  anything is written: a reproduction already committed is not written twice.
- **A skill test pins the terminal wait** of **A red only CI sees**: in a terminal the command runs
  without `--once`, and no fix is written before its red is read.

**10. A word of its own for an open fix, last and removable.** Stop rule 9 ends on
`Outcome: open-fix` in place of `blocked`. The word is added where outcome words are listed: the
kit (`BUG_FIX_OUTCOMES` in `kit/lib/runner/log.ts`), the stored outcomes
(`apps/galaxy/src/runners/runners.contract.ts`, and a migration that widens
`runner_jobs_outcome_check`), the public API as `open_fix`
(`apps/galaxy/src/public-api/public-api.contract.ts`, its OpenAPI text and `docs/guide/api.md`), and
the bug team of the Omni App (`apps/omni-app/src/missions/bug-team.ts`), which reads it as it reads
`blocked` today. The Runners page shows such a job as it shows a blocked one: no screen changes.
This slice ships last. Dropping it leaves `blocked`, and every check above still stands.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuoza/vertuo-omni-loop | cli | `kit/lib/bug/test-paths.ts`, `kit/lib/bug/evidence.ts`, `kit/lib/bug/runners.ts` | no written convention: follows `kit/lib/bug/ci.ts:1` (one pure rule per file under `kit/lib/bug/`) |
| vertuoza/vertuo-omni-loop | cli | `bug.testPaths` (config key) | no written convention: follows `kit/lib/config.ts` (`design.paths`, a camelCase list of globs under the area's key) |
| vertuoza/vertuo-omni-loop | cli | `the named test failed before its assertion on <sha>: <class>` (reason line) | no written convention: follows `kit/lib/bug/proof-body.ts:68` (`LEVEL_B`, plain lower-case lines ending on the commit) |
| vertuoza/vertuo-omni-loop | cli | `open-fix` (outcome word) | no written convention: follows `kit/lib/runner/log.ts:96` (`BUG_FIX_OUTCOMES`, kebab-case words) |
| vertuoza/vertuo-omni-loop | api | `open_fix` (public API outcome) | no written convention: follows `apps/galaxy/src/public-api/public-api.contract.ts:177` (`API_OUTCOMES`, snake_case words) |
| vertuoza/vertuo-omni-loop | db | the migration widening `runner_jobs_outcome_check` | follows `supabase/migrations/20270130090000_runner_jobs_ci_wait.sql` (the constraint dropped and added again with one more word), dated after the newest on `main` |

## Decisions

- **The checks live in `omni bug` and `omni bug ci`**, not in a command of their own and not in the
  product repositories' CI. Asked: a new command can be skipped, and the product repositories are
  out of scope.
- **A search that does not give the same count, or that cannot be run again, refuses the fix.**
  Asked: the person picked a refusal over a warning. Not judged is never a pass (BL-GATE-1).
- **Two runners are read: Vitest and Jest, and PHPUnit.** Asked. Any other runner's red is refused
  with `no known test runner`, and the proof moves to level C.
- **In scope, asked:** the draft after stop rule 3, the resume of a fix branch, the skill test, and
  the outcome word as the last, removable slice. **Out, asked:** `/omni:mega-bug-fix`.
- **The objection.** `persona:B-E DEv` said a count that changes because the default branch moved
  would refuse a fix for nothing. Settled as accepted: the search runs on the pull request's head,
  not on the default branch, and the fault gives both counts and the line to write again.
- **"The proof's green sha is the head" needs no work.** PRD 2741 already refuses a produced proof
  whose green is not the head's, and a proof that was not produced is refused on a pull request that
  is not a draft. The item was shown in the design as one more check; reading
  `kit/lib/bug/proof-body.ts` showed it is already kept, so this PRD adds nothing there.
- **`omni bug` runs no command line it read.** It rebuilds a `git grep` from the parts it accepts
  and calls it without a shell. A pull request's body is text an agent wrote from an issue anyone
  can open.
- **The Runners page keeps one word for `blocked` and `open-fix`.** The distinct word is for whoever
  reads the outcome through the API. A label of its own on the page is a screen change, left for
  later.
- **Signing.** Asked: commits carry the session's co-author line and the kit's trailer, and bodies
  the kit's footer, as the other PRDs of this repository do.

## User stories

- As a person who reviews a bug fix an agent opened, I want its body's lines to have been run again
  by the CLI, so that I read the fix and not the agent's account of it.
- As a person who sends a bug to a runner, I want a red that is only a broken import to be refused,
  so that no fix is written for a bug nobody reproduced.
- As a person with two bug fixes open on one defect, I want the second one stopped by a search the
  agent did not run itself, so that I do not review the same fix twice.
- As a person who reads a job's outcome through the API, I want "a fix is already open" to have its
  own word, so that I do not send the bug again.
- As a person whose repository uses another test runner, I want to be told the red was not read, so
  that I know the proof comes from this machine and why.

## Scope

In:

- The test-path rule and `bug.testPaths`.
- In `omni bug`: the reproduction commit, the **Path** line, the **Handed cause** line's file and
  line, the **Callers and writers** searches, the **Open pull requests** searches.
- In `omni bug ci`: the red read by runner (Vitest and Jest, PHPUnit), and the three lines of an
  all-green commit; the new reason lines in `LEVEL_B`.
- In `kit/plugin/skills/bug-fix/SKILL.md`: the sentence naming the new faults, the draft after stop
  rule 3, the resume of a fix branch, and the skill tests that pin them.
- The outcome word `open-fix`, last: the kit, the stored outcomes and their migration, the public
  API, the bug team.
- The rebuilt `kit/dist/` and `apps/omni-app/api/`, once, after the last slice merges.

Out:

- **#3603 itself.** It merges first, by a person.
- **`/omni:mega-bug-fix`.** It keeps today's text; the same checks there are a PRD of their own.
- **Whatever shows a job's outcome outside this repository,** and a second job on an issue that
  already has one: another product's ground.
- **The runner machines and their queue.**
- **Any change in a repository this kit is installed in.** A repository whose tests live elsewhere
  sets `bug.testPaths` itself.
- **The link of the open fix as a field of its own** in the API: the word only, here.
- **A label of its own on the Runners page** for `open-fix`.
- **Measuring #3603.** Counting how often each rule was skipped before and after is not built here.

## Test seams

Per `omni kb show testing`: pure functions first, each rule failing alone; no test calls GitHub or
needs the network. Every fixture is fictional: an invented repository, invented symbols, invented
log lines.

- `kit/lib/bug/test-paths.ts`: each default alone, `bug.testPaths` adding one, a production path
  refused.
- `kit/lib/bug/verdict.ts`: a reproduction commit with a production file is `not ok` and names it;
  with tests only it passes.
- `kit/lib/bug/evidence.ts`: each form of the **Path** line; a symbol absent on the base; a test
  file given as the entry; the search cut into arguments, each refused character alone; a count
  that differs, a search that finds nothing, a body with no search; an open pull request not named,
  one named, the graded pull request left out.
- `kit/bin/commands/bug.ts`, through `main()` on `makeRepo()` (`kit/test/fixture.ts`) with `gh`
  stubbed: the searches run on the head's tree with no shell; a `gh` failure reads not judged and
  exits 1.
- `kit/lib/bug/runners.ts`: for each runner, a log excerpt per class (assertion, thrown in the body,
  suite did not load, missing symbol, fatal error, setup failed), and a log no entry reads.
- `kit/lib/bug/ci.ts`: the red accepted only on an accepted class; the three all-green lines.
- `kit/lib/bug/proof-body.ts`: `LEVEL_B` accepts the new reasons and refuses
  `the named test passed on <sha>`.
- `kit/test/bug-fix-*.test.ts`: the skill's text holds the draft's two ends after stop rule 3, the
  `-B` resume, the terminal wait, and `Outcome: open-fix` on stop rule 9 with its row of the
  outcome table.
- `kit/lib/runner/log.ts`, the public API's contract test and `supabase/checks/`: `open-fix` read,
  stored and given as `open_fix`; an unknown word still refused.

## Risks

Merging publishes a new kit release (the `omni` CLI and the bug-fix skill every runner pulls), and,
with the last slice, a database migration and a deploy of the arcade and of the Omni App. Rollback:
revert the feature PR; a follow-up migration narrows `runner_jobs_outcome_check` again once no row
holds `open-fix` (such rows are set back to `blocked` by that migration).

- **A stricter gate refuses fixes that passed yesterday.** That is the change. Each fault names the
  line to write again, and a repository whose tests live elsewhere has `bug.testPaths`.
- **A runner format the table reads wrongly.** A red wrongly refused costs one move to level C,
  where the test runs on this machine. A red wrongly accepted is today's behaviour. The excerpts in
  the tests are the contract; a new version of a runner is one more excerpt.
- **The logs of passing jobs are large.** They are read only when every check passed, one
  reproduction commit at a time, and nothing of them is stored.
- **Ordering.** The kit prints `Outcome: open-fix` only once the database and the API accept it: in
  the last slice, the migration and galaxy merge before the skill's line. A runner on an older kit
  keeps printing `blocked`.
- **`gh pr list --search` is a text search.** A pull request that only mentions the number is a
  hit, and the line must say why it is not the same defect. That is what #3603 already asks.
- **#3603 changes before it merges.** The four lines' wording is read from the merged skill when
  the first slice starts, and this spec is corrected first if it moved.

The Legal entries: L-GDPR-2 (credentials are never stored or logged in clear): the excerpts
`omni bug ci` writes stay masked as today, and the logs of passing jobs are read in memory and never
written. L-AIACT-1 (content an agent makes says so): the comment that closes a draft after stop rule
3 is the skill's own, signed as its other comments are. L-GDPR-1 (only a workspace's members read
its personal data): `open-fix` is read through the same job row and the same key as `blocked`.

The locked laws:

- N-PRODUCT-14: the terminal checks always compare with the base branch. If broken, a rule quietly
  loses its test and the team learns it when the server refuses the pull request. The **Path** and
  **Handed cause** checks read the merge-base with `<base>`, as `omni bug` already does for the
  laws. Changing it needs @pierrederval or @dervalp to approve the pull request on GitHub.
- N-PRODUCT-15: only a person merges into the main branch. If broken, unreviewed work reaches every
  user. No check marks a pull request ready or merges it; closing a draft after stop rule 3 is not a
  merge. Changing it needs @pierrederval or @dervalp to approve the pull request on GitHub.
- BR-PRODUCT-63: an agent link reads only repositories in its own workspace. If broken, an agent
  could read another team's private work. The open pull requests and the CI logs are read with the
  session's own `gh`, in the repository the fix is in. Changing it needs @pierrederval or @dervalp
  to approve the pull request on GitHub.
- BR-PRODUCT-12, BR-PRODUCT-28, BR-PRODUCT-29, BR-PRODUCT-39, BR-PRODUCT-59, BR-PRODUCT-64,
  N-PRODUCT-16: if broken, an answer could change after it was given, a stranger could join or read
  a workspace, a session could leak, the AI key could be copied, a departed maker's agent could
  still read, or the ledger could be rewritten. No answer, membership, ask session, AI key, agent
  link or ledger row is read or written. Changing any of them needs @pierrederval or @dervalp to
  approve the pull request on GitHub.

The business laws: none touched.

## Acceptance criteria

### AC-1 · test

```gherkin
Scenario: a reproduction commit that holds production code is refused
  Given a fix branch whose reproduction commit changes a test file and a production file
  When omni bug runs on it
  Then it prints "not ok" and a line naming the reproduction commit and the production file
```

### AC-2 · test

```gherkin
Scenario: a repository names its own test paths
  Given bug.testPaths lists "checks/**" and the reproduction commit changes only "checks/quote.sql"
  When omni bug runs on it
  Then the reproduction commit raises no fault
```

### AC-3 · test

```gherkin
Scenario: a reproduction that enters by a symbol the fix adds is refused
  Given a body whose Path line names a symbol the base branch does not hold in the named file
  When omni bug runs on it
  Then it prints "not ok" and a line saying the base does not hold that symbol
```

### AC-4 · test

```gherkin
Scenario: a body without a Path line is refused
  Given a body with no Path line
  When omni bug runs on it
  Then it prints "not ok" and "the body has no **Path** line"
```

### AC-5 · test

```gherkin
Scenario: a search whose count moved is refused with both counts
  Given a Callers and writers line giving 12 for a git grep that finds 14 lines on the head
  When omni bug runs on it
  Then it prints "not ok" and a line holding "finds 14 lines" and "the body says 12"
```

### AC-6 · test

```gherkin
Scenario: a search that is not a plain git grep is not judged, and refused
  Given a Callers and writers line whose search holds a pipe
  When omni bug runs on it
  Then it prints "not ok" and a line saying the search was not judged, and no process other than git grep was started
```

### AC-7 · test

```gherkin
Scenario: the searches that match pass
  Given a body whose Path, Callers and writers and Open pull requests lines all hold on the head
  When omni bug runs on it
  Then none of those lines raises a fault
```

### AC-8 · test

```gherkin
Scenario: an open pull request nobody named is found
  Given an open pull request that changes a production file this fix changes, and a body saying "Open pull requests: none"
  When omni bug runs on it
  Then it prints "not ok" and a line naming that pull request's number and the file
```

### AC-9 · test

```gherkin
Scenario: the open fixes that could not be read are not judged
  Given gh fails when the open pull requests are listed
  When omni bug runs on it
  Then it prints "not ok" and "**Open pull requests** was not judged: gh failed" with the reason
```

### AC-10 · test

```gherkin
Scenario: a red that is a failed import is refused
  Given the reproduction commit's failed job log shows the named test's file failing to load
  When omni bug ci runs on it
  Then it exits 1 with "the named test failed before its assertion on <short sha>: suite did not load" and writes no red.txt
```

### AC-11 · test

```gherkin
Scenario: a red on the named test's assertion is accepted, for each runner
  Given a failed job log, written by Vitest or by PHPUnit, that reports the named test failing on an assertion
  When omni bug ci runs on it
  Then it writes red.txt with the masked excerpt, as it does today
```

### AC-12 · test

```gherkin
Scenario: a runner nobody reads is said
  Given a failed job log that names the test and matches no runner of the table
  When omni bug ci runs on it
  Then it exits 1 with "no known test runner in the failed log of <job>"
```

### AC-13 · test

```gherkin
Scenario: an all-green commit says whether the test ran
  Given every check of the reproduction commit passed and a passing job's log lists the named test as passed
  When omni bug ci runs on it
  Then it exits 1 with "the named test passed on <short sha>"
```

### AC-14 · test

```gherkin
Scenario: an all-green commit that never ran the test says so
  Given every check of the reproduction commit passed and the logs list the tests that passed, the named one not among them
  When omni bug ci runs on it
  Then it exits 1 with "the named test did not run on <short sha>"
```

### AC-15 · test

```gherkin
Scenario: the proof accepts the new level B reasons and no other
  Given a "GIF not produced" line whose level B reason is "the named test did not run on abc1234"
  When omni bug grades the body
  Then that reason raises no fault, and "the named test passed on abc1234" in its place raises one
```

### AC-16 · test

```gherkin
Scenario: the skill resumes a fix branch and settles the draft after stop rule 3
  Given the bug-fix skill's text
  When its step 5 and its stop rule 3 are read
  Then step 5 adds the worktree on an existing fix branch with -B, and stop rule 3 closes an open draft on already-fixed and keeps it open, labelled, on need-human
```

### AC-17 · test

```gherkin
Scenario: an open fix has its own outcome word
  Given a bug fix job whose hand-off ends on "Outcome: open-fix"
  When the runner reports it and the public API is read
  Then the job's stored outcome is "open-fix", the API gives "open_fix", and the database refuses a word it does not list
```

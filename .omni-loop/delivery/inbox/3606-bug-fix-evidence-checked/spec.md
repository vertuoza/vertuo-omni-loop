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
- The search behind **Open pull requests** is run by the agent and reported by the agent. A search
  never run, or run before another fix was opened, passes.
- `omni bug ci` takes any failed job whose log holds the test's name as the red
  (`kit/lib/bug/ci.ts`, `redJob`). A test file that fails to import, a setup that throws or a fatal
  error before the first assertion counts as the bug reproduced.
- On a commit where every check passed, `omni bug ci` prints `every check passed on <sha>` and
  reads no log. Whether the named test ran and passed (the bug is not reproduced) or never ran (CI
  cannot see it) is left to the agent, who reads the log by hand.

A rule only its author checks is a rule kept when it is cheap. The four rules of #3603 are the
expensive ones.

**This PRD depends on #3603.** Every check below reads a line #3603 makes the skill write. No slice
starts before #3603 is merged, and a change to its lines before it merges changes this spec first.
**The effect of #3603 is not measured yet:** no run of the skill has used its text. What is known
comes from before it: in ten bug-fix pull requests agents opened, read by hand, the reproduction was
off the user's path in five to seven. The checks below are the ones a command can make on those
ten; their shapes, rewritten as fictional cases, are this PRD's acceptance fixtures (9). The rule
is the one the kit already keeps for the proof (PRD 2100, PRD 2741): what a bug fix claims, the
pinned CLI reads.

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

**5. The open fixes are searched again.** `omni bug` runs #3603's three searches itself, through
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

**6. `omni bug ci` accepts a red only on the named test's own failure** (`kit/lib/bug/ci.ts`, and
`kit/lib/bug/runners.ts`, new, pure). A failed job whose log names the test is no longer enough. The
log is read by the runner that wrote it, from a table of three entries: Vitest (Jest's report has
the same shape and is read by the same entry), PHPUnit, and Pest:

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
produced" line, and the proof ladder goes on to level C, where this machine runs the test. Any other
runner's red is never read as a red: it gives `no known test runner`, and one more runner is one
more entry of the table, with its test.

**7. On an all-green commit, `omni bug ci` says whether the test ran.** When every check of the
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
longer printed. PHPUnit's default output lists no passing test, so a PHPUnit or Pest job without a listing
gives the third line: it is said, never guessed.

**8. The skill says what the checks read** (`kit/plugin/skills/bug-fix/SKILL.md`). Step 12's
**Check it before ready** names the new faults in one sentence, **A red only CI sees** reads the
two refused reds and the three all-green lines, and a skill test pins its terminal wait: in a
terminal the command runs without `--once`, and no fix is written before its red is read. Nothing
else of the skill's text changes.

**9. Ten cases, each with its verdict** (`kit/test/fixtures/bug-evidence/`, new). The ten pull
requests read by hand become ten fictional cases: an invented repository, invented symbols and
invented log lines, each keeping only the shape the checks read. Each case names the verdict the
checks must give:

| cases | shape | verdict |
|---|---|---|
| 2 | the reproduction commit also changes production code | `omni bug`: not ok, check 2 |
| 3 | the reproduction enters by a symbol the fix adds; in one of them the CI log is a class not found | `omni bug`: not ok, check 3; `omni bug ci` on that one: `missing symbol` |
| 1 | the red is an error thrown in a setup hook | `omni bug ci`: `setup failed` |
| 1 | every check passed on the reproduction commit, and the log lists the named test as passed | `omni bug ci`: `the named test passed on <short sha>` |
| 3 | the reproduction enters by code the request runs, alone in its commit, red on its assertion | no fault, and the red is accepted |

Six cases are refused, one is told as passing, and three raise nothing: the three are there so a
check that refuses an honest fix fails a test.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuoza/vertuo-omni-loop | cli | `kit/lib/bug/test-paths.ts`, `kit/lib/bug/evidence.ts`, `kit/lib/bug/runners.ts` | no written convention: follows `kit/lib/bug/ci.ts:1` (one pure rule per file under `kit/lib/bug/`) |
| vertuoza/vertuo-omni-loop | cli | `bug.testPaths` (config key) | no written convention: follows `kit/lib/config.ts` (`design.paths`, a camelCase list of globs under the area's key) |
| vertuoza/vertuo-omni-loop | cli | `the named test failed before its assertion on <sha>: <class>` (reason line) | no written convention: follows `kit/lib/bug/proof-body.ts:68` (`LEVEL_B`, plain lower-case lines ending on the commit) |
| vertuoza/vertuo-omni-loop | test | `kit/test/fixtures/bug-evidence/<case>/` | no written convention: follows `kit/test/fixture.ts` (fictional repositories built for a test) |

## Decisions

- **The checks live in `omni bug` and `omni bug ci`**, not in a command of their own and not in the
  product repositories' CI. Asked: a new command can be skipped, and the product repositories are
  out of scope.
- **Only the open pull requests are searched again.** The design also ran each **Callers and
  writers** search again and compared its count. Dropped after review: a count tells only that a
  search was skipped, and whether each hit matters stays a judgement no command can redo. The line
  stays in the body for the reviewer.
- **Three runners are read: Vitest (and Jest), PHPUnit and Pest.** Asked. Any other runner's red is
  refused with `no known test runner`, and the proof moves to level C.
- **In scope:** the sentence naming the new faults and the skill test of the terminal wait.
  **Out, each an item of its own:** a word of its own for "a fix is already open", what happens to a
  draft already open when a stop arrives, and resuming a fix branch that exists.
- **`/omni:mega-bug-fix` is not changed.** It runs steps 6 to 9 of `/omni:bug-fix`, so its
  reproduction follows the same text. What it lacks is step 3's **Handed cause** and
  **Open pull requests** blocks: an item of its own.
- **The ten cases are fictional.** The pull requests they come from are not in this repository and
  are not named in it: a case keeps a shape, never a name, a path or a line of theirs.
- **The objection.** `persona:B-E DEv` said a count that changes because the default branch moved
  would refuse a fix for nothing. Settled as accepted: the count is not compared at all.
- **"The proof's green sha is the head" needs no work.** PRD 2741 already refuses a produced proof
  whose green is not the head's, and a proof that was not produced is refused on a pull request that
  is not a draft. The item was shown in the design as one more check; reading
  `kit/lib/bug/proof-body.ts` showed it is already kept, so this PRD adds nothing there.
- **`omni bug` runs no command line it read.** The searches it makes are its own, built from the
  issue's number, its ticket key and the files of the range. A pull request's body is text an agent
  wrote from an issue anyone can open.
- **Signing.** Asked: commits carry the session's co-author line and the kit's trailer, and bodies
  the kit's footer, as the other PRDs of this repository do.

## User stories

- As a person who reviews a bug fix an agent opened, I want its body's lines to have been run again
  by the CLI, so that I read the fix and not the agent's account of it.
- As a person who sends a bug to a runner, I want a red that is only a broken import to be refused,
  so that no fix is written for a bug nobody reproduced.
- As a person with two bug fixes open on one defect, I want the second one stopped by a search the
  agent did not run itself, so that I do not review the same fix twice.
- As a person whose repository uses another test runner, I want to be told the red was not read, so
  that I know the proof comes from this machine and why.

## Scope

In:

- The test-path rule and `bug.testPaths`.
- In `omni bug`: the reproduction commit, the **Path** line, the **Handed cause** line's file and
  line, the **Open pull requests** searches.
- In `omni bug ci`: the red read by runner (Vitest and Jest, PHPUnit, Pest), and the three lines of an
  all-green commit; the new reason lines in `LEVEL_B`.
- In `kit/plugin/skills/bug-fix/SKILL.md`: the sentence naming the new faults, the lines
  **A red only CI sees** reads, and the skill test of the terminal wait.
- The ten fictional cases and the test that gives each its verdict.
- The rebuilt `kit/dist/`, once, after the last slice merges.

Out:

- **#3603 itself.** It merges first, by a person.
- **`/omni:mega-bug-fix`.** Not changed here (Decisions).
- **The count of the Callers and writers searches.** Not compared (Decisions).
- **A word of its own for "a fix is already open".** It touches the kit's outcome words
  (`kit/lib/runner/log.ts`), the Omni page and whatever reads a job's outcome outside this
  repository: an item of its own.
- **The draft already open when a stop arrives,** and **resuming a fix branch that exists** (it
  needs its case first): each an item of its own.
- **A second job on an issue that already has one:** another product's ground.
- **The runner machines and their queue.**
- **Any change in a repository this kit is installed in.** A repository whose tests live elsewhere
  sets `bug.testPaths` itself.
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
  file given as the entry; an open pull request not named, one named, the graded pull request left
  out.
- `kit/bin/commands/bug.ts`, through `main()` on `makeRepo()` (`kit/test/fixture.ts`) with `gh`
  stubbed: the three searches of the open pull requests; a `gh` failure reads not judged and exits 1.
- `kit/lib/bug/runners.ts`: for each runner, a log excerpt per class (assertion, thrown in the body,
  suite did not load, missing symbol, fatal error, setup failed), and a log no entry reads.
- `kit/lib/bug/ci.ts`: the red accepted only on an accepted class; the three all-green lines.
- `kit/lib/bug/proof-body.ts`: `LEVEL_B` accepts the new reasons and refuses
  `the named test passed on <sha>`.
- `kit/test/bug-fix-*.test.ts`: the skill's text names the new faults at step 12, the two refused
  reds and the three all-green lines, and the terminal wait.
- `kit/test/fixtures/bug-evidence/`: the ten cases, one test that runs `omni bug` and `omni bug ci`
  on each and compares with the verdict the case names.

## Risks

Merging publishes a new kit release (the `omni` CLI and the bug-fix skill every runner pulls). No
migration, no deploy of the arcade or of the Omni App. Rollback: revert the feature PR.

- **A stricter gate refuses fixes that passed yesterday.** That is the change. Each fault names the
  line to write again, and a repository whose tests live elsewhere has `bug.testPaths`.
- **A runner format the table reads wrongly.** A red wrongly refused costs one move to level C,
  where the test runs on this machine. A red wrongly accepted is today's behaviour. The excerpts in
  the tests are the contract; a new version of a runner is one more excerpt.
- **The logs of passing jobs are large.** They are read only when every check passed, one
  reproduction commit at a time, and nothing of them is stored.
- **`gh pr list --search` is a text search.** A pull request that only mentions the number is a
  hit, and the line must say why it is not the same defect. That is what #3603 already asks.
- **#3603 changes before it merges.** The lines' wording is read from the merged skill when
  the first slice starts, and this spec is corrected first if it moved.

The Legal entries: L-GDPR-2 (credentials are never stored or logged in clear): the excerpts
`omni bug ci` writes stay masked as today, and the logs of passing jobs are read in memory and never
written. L-AIACT-1 (content an agent makes says so): no
new comment or body is written by these checks. L-GDPR-1 (only a workspace's members read its
personal data): the open pull requests and the logs are read with the session's own `gh`.

The locked laws:

- N-PRODUCT-14: the terminal checks always compare with the base branch. If broken, a rule quietly
  loses its test and the team learns it when the server refuses the pull request. The **Path** and
  **Handed cause** checks read the merge-base with `<base>`, as `omni bug` already does for the
  laws. Changing it needs @pierrederval or @dervalp to approve the pull request on GitHub.
- N-PRODUCT-15: only a person merges into the main branch. If broken, unreviewed work reaches every
  user. No check marks a pull request ready or merges it. Changing it needs @pierrederval or @dervalp to approve the pull request on GitHub.
- BR-PRODUCT-63: an agent link reads only repositories in its own workspace. If broken, an agent
  could read another team's private work. The open pull requests and the CI logs are read with the
  session's own `gh`, in the repository the fix is in. Changing it needs @pierrederval or @dervalp
  to approve the pull request on GitHub.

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
Scenario: the lines that hold pass
  Given a body whose Path, Handed cause and Open pull requests lines all hold on the head
  When omni bug runs on it
  Then none of those lines raises a fault
```

### AC-6 · test

```gherkin
Scenario: an open pull request nobody named is found
  Given an open pull request that changes a production file this fix changes, and a body saying "Open pull requests: none"
  When omni bug runs on it
  Then it prints "not ok" and a line naming that pull request's number and the file
```

### AC-7 · test

```gherkin
Scenario: the open fixes that could not be read are not judged
  Given gh fails when the open pull requests are listed
  When omni bug runs on it
  Then it prints "not ok" and "**Open pull requests** was not judged: gh failed" with the reason
```

### AC-8 · test

```gherkin
Scenario: a red that is a failed import is refused
  Given the reproduction commit's failed job log shows the named test's file failing to load
  When omni bug ci runs on it
  Then it exits 1 with "the named test failed before its assertion on <short sha>: suite did not load" and writes no red.txt
```

### AC-9 · test

```gherkin
Scenario: a red on the named test's assertion is accepted, for each runner
  Given a failed job log, written by Vitest, by PHPUnit or by Pest, that reports the named test failing on an assertion
  When omni bug ci runs on it
  Then it writes red.txt with the masked excerpt, as it does today
```

### AC-10 · test

```gherkin
Scenario: a runner nobody reads is said
  Given a failed job log that names the test and matches no runner of the table
  When omni bug ci runs on it
  Then it exits 1 with "no known test runner in the failed log of <job>"
```

### AC-11 · test

```gherkin
Scenario: an all-green commit says whether the test ran
  Given every check of the reproduction commit passed and a passing job's log lists the named test as passed
  When omni bug ci runs on it
  Then it exits 1 with "the named test passed on <short sha>"
```

### AC-12 · test

```gherkin
Scenario: an all-green commit that never ran the test says so
  Given every check of the reproduction commit passed and the logs list the tests that passed, the named one not among them
  When omni bug ci runs on it
  Then it exits 1 with "the named test did not run on <short sha>"
```

### AC-13 · test

```gherkin
Scenario: the proof accepts the new level B reasons and no other
  Given a "GIF not produced" line whose level B reason is "the named test did not run on abc1234"
  When omni bug grades the body
  Then that reason raises no fault, and "the named test passed on abc1234" in its place raises one
```

### AC-14 · test

```gherkin
Scenario: each of the ten cases gets the verdict it names
  Given the ten fictional cases, each naming the verdict the checks must give
  When omni bug and omni bug ci run on each
  Then six are refused, each by the check its case names, one is told as passing, and three raise no fault
```

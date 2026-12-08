# Plan: omni bug and omni bug ci check the evidence a bug fix claims

PRD #3606, spec in `spec.md` beside this plan. The feature branch `feat/bug-fix-evidence-checked`
goes into `main` through the feature PR (`Closes #3606`). Each slice is a sub-PR from
`feat/bug-fix-evidence-checked--<slice>` into the feature branch (`Part of #3606`).

No slice starts before #3603 is merged into `main` and the feature branch holds it: the lines the
checks read (**Path**, **Callers and writers**, **Open pull requests**, **Handed cause**) and stop
rule 9 are written by its skill text.

## Slices

| id | slice | territory | blocked by | wave | tier |
| --- | --- | --- | --- | --- | --- |
| s1 | one rule says whether a path is a test file, with the config key `bug.testPaths`, and `omni bug` refuses a reproduction commit that changes a path that is not one | `kit/lib/bug/test-paths` `kit/lib/bug/verdict` `kit/lib/config` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | — | 1 | build |
| s2 | `omni bug` reads the **Path** line and the **Handed cause** line of the body: the file is production code on the merge-base, the symbol's last name is a whole word there, and an `agrees` cause points at a line that exists | `kit/lib/bug/evidence` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | s1 | 2 | build |
| s3 | `omni bug` runs each **Callers and writers** search again on the head, as a `git grep` rebuilt from the arguments it accepts and called without a shell, and refuses a count that differs, a search that finds nothing, a search of another shape and a fix with no search | `kit/lib/bug/searches` `kit/lib/bug/evidence` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | s2 | 3 | deep |
| s4 | `omni bug` searches the open pull requests again (the issue's number, its ticket key, the production files the fix changes) and refuses one the **Open pull requests** line does not name | `kit/lib/bug/open-fixes` `kit/lib/bug/evidence` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | s3 | 4 | build |
| s5 | `omni bug ci` accepts a red only when the runner that wrote the log (Vitest and Jest, or PHPUnit) reports the named test failed while it ran, and gives the two new level B reasons otherwise | `kit/lib/bug/runners` `kit/lib/bug/ci` `kit/lib/bug/proof-body` `kit/bin/commands/bug-ci` | — | 1 | deep |
| s6 | on a commit where every check passed, `omni bug ci` reads the logs of the jobs that passed and says the named test passed, did not run, or that the logs do not list tests | `kit/lib/bug/runners` `kit/lib/bug/ci` `kit/lib/bug/proof-body` `kit/bin/commands/bug-ci` | s5 | 2 | build |
| s7 | `/omni:bug-fix` names the new faults at step 12, reads the three all-green lines, settles a draft already open when stop rule 3 is reached, resumes a fix branch that exists at step 5, and a skill test pins the terminal wait of **A red only CI sees** | `kit/plugin/skills/bug-fix/` `kit/test/bug-fix-` `kit/test/skill-steps` | s4, s6 | 5 | build |
| s8 | stop rule 9 ends on `Outcome: open-fix`: the kit, the stored outcomes, the public API (`open_fix`), the Runners page's reading and the bug team know the word | `kit/lib/runner/log` `kit/plugin/skills/bug-fix/` `kit/test/bug-fix-` `supabase/migrations/` `supabase/checks/runner_jobs_open_fix.sql` `apps/galaxy/src/runners/runners.` `apps/galaxy/src/runners/page/` `apps/galaxy/src/public-api/` `docs/guide/api.md` `apps/omni-app/src/missions/bug-team` | s7 | 6 | build |

**Shared ground.** `kit/bin/commands/bug.ts` and `kit/bin/bug.test.ts` are declared by s1, s2, s3
and s4: each adds its check to the one command and its tests to the one file, so they run one after
the other, waves 1 to 4. `kit/lib/bug/evidence` is declared by s2, s3 and s4, in the same order.
`kit/lib/bug/ci`, `kit/lib/bug/runners`, `kit/lib/bug/proof-body` and `kit/bin/commands/bug-ci` are
declared by s5 and s6, waves 1 and 2. `kit/plugin/skills/bug-fix/` and `kit/test/bug-fix-` are
declared by s7 and s8, waves 5 and 6. s1 and s5 share nothing and build together in wave 1, as s2
and s6 do in wave 2. `kit/dist/` and `apps/omni-app/api/` are generated and listed by no slice:
each slice rebuilds them only to test, and the wave rebuilds them once after merging. The migration
of s8 is re-dated before the feature PR is marked ready if `main` gained a newer one. s8 is the
last slice and can be dropped: without it stop rule 9 keeps `blocked`, and every check of s1 to s7
stands.

## Per slice: done when

### s1

- `isTestPath` answers yes for a path under a folder named `test`, `tests`, `__tests__`, `e2e`,
  `fixtures`, `__fixtures__`, `stories` or `__snapshots__`, for a file named `*.test.*`,
  `*.spec.*`, `*.e2e.*`, `*.stories.*`, `*Test.php` or `*.feature`, for the glossary and
  `acceptance.dir` when they are set, and for any glob of `bug.testPaths`; no for every other path.
- `bug.testPaths` reads as a list of globs, empty by default; a value that is not a list is refused
  by the config's schema with the key's name.
- `omni bug <n>` on a range whose reproduction commit (the oldest commit that adds or changes the
  record's reproduction file) changes a production path prints `not ok` and
  `- the reproduction commit <short sha> changes <path>, which is not a test file: commit the reproduction alone, then the fix`.
  A reproduction commit of test paths only adds no fault.
- AC-1 and AC-2 of the spec are green.

### s2

- `evidence.ts` is pure: it takes the body's text and what git answered, and runs no command.
- A **Path** line, in either of #3603's two forms, whose file is a test path, is missing on the
  merge-base, or does not hold the symbol's last name (after its last `.`, `::`, `#` or `\`) as a
  whole word there, gives
  `- **Path** names <symbol> in <file>, which <base> does not hold: the reproduction must enter by code the user's request already runs`.
  A body without the line gives `- the body has no **Path** line`.
- A **Handed cause** line `agrees — <file>:<line>` whose file is missing on the merge-base, or
  shorter than `<line>`, is a fault naming the file and the line. `differs`, `not checked` and
  `none offered` add no fault.
- The faults are graded only when the body is read (the open pull request's, or `--body-file`).
- AC-3 and AC-4 of the spec are green.

### s3 (deep: text read from a pull request becomes the arguments of a command)

- A line under **Callers and writers** is read as its search in backticks, then ` — <count>:`.
- Only `git grep -n` with any of `-w`, `-i`, `-F`, `-E`, one pattern (bare, quoted, or after `-e`)
  and, optionally, `--` and pathspecs is run, through the command's `exec` with an argument list:
  a test proves no shell is ever given the line, with a search that holds `$(…)`, a backtick, `|`,
  `;`, `&`, `<`, `>` and a line break, each not judged.
- A search of another shape gives
  ``- **Callers and writers**: `<search>` was not judged: only `git grep -n [-w] [-i] [-F|-E] <pattern> [-- <path>…]` is run again``.
- The search runs on the head's tree. A count that differs gives both numbers and
  `read the new hits and write the line again`; a search that finds nothing gives
  `finds nothing at <short head>`; a range that changes production code with no search listed is a
  fault.
- AC-5, AC-6 and AC-7 of the spec are green.

### s4

- `omni bug` reads the open pull requests through `gh pr list --state open` and keeps those that
  name the issue's number, those that name its ticket key (a `<LETTERS>-<digits>` key in the
  issue's title or its `Ref` line; none, no search), and those that change a production file the
  fix changes. The pull request being graded and any whose head is the current branch never count.
- A hit the **Open pull requests** line does not name as `#<m>` gives
  `- **Open pull requests** does not name #<m> (<its title>), an open pull request that <names this issue | names <key> | changes <file>>: read it, then stop on stop rule 9 or say on the line why it is not the same defect`.
  `none` passes only when the three searches find nothing.
- A `gh` failure, or more open pull requests than one read returns, gives
  `- **Open pull requests** was not judged: <why>`, a fault.
- The tests never call GitHub: `exec` is injected, and every fixture is fictional.
- AC-8 and AC-9 of the spec are green.

### s5 (deep: reading two runners' logs, where a wrong reading accepts a false red)

- `runners.ts` is pure and holds a table of two entries, Vitest and Jest together, and PHPUnit;
  each entry has its own fixtures of real-shaped, fictional logs.
- A failed job is the red only when its entry reports the named test failed on an assertion or on
  an error thrown while the test's body ran.
- A file that failed to load, a missing module, class, function or method, a syntax or fatal error,
  and a failure in a setup or teardown hook each give
  `the named test failed before its assertion on <short sha>: <class>`, with `suite did not load`,
  `missing symbol`, `fatal error` or `setup failed`. A log no entry reads gives
  `no known test runner in the failed log of <job>`. Both exit 1.
- `LEVEL_B` accepts both lines on a "GIF not produced" line and nothing near them.
- A red accepted before this slice on a named test's assertion is still accepted: the existing
  tests of `kit/lib/bug/ci.test.ts` stay green with their logs made runner-shaped.
- AC-10, AC-11 and AC-12 of the spec are green, and the part of AC-15 on these two reasons.

### s6

- When every check of the reproduction commit passed, the command reads the logs of the jobs that
  passed and prints, exit 1, one of `the named test passed on <short sha>`,
  `the named test did not run on <short sha>` or
  `every check passed on <short sha>: the logs do not list the tests that passed`. The bare
  `every check passed on <sha>` is no longer printed.
- A PHPUnit log without a listing of tests gives the third line, never the second.
- `LEVEL_B` accepts the second and the third line, and refuses `the named test passed on <sha>`.
- AC-13 and AC-14 of the spec are green, and AC-15 whole.

### s7

- Step 12's **Check it before ready** names the faults of s1 to s4 in one sentence, and the proof
  ladder reads `the named test passed on <sha>` as **It passes**, never as a level B reason.
- After **A red only CI sees**, a draft already open when stop rule 3 is reached is closed with a
  comment naming the pull request that fixed the bug on `Outcome: already-fixed`, the branch kept;
  on `Outcome: need-human` it stays open, labelled `labels.needsFix`, its body saying it stopped
  and why.
- Step 5 adds the worktree on a fix branch that already exists, on the remote or here, with `-B`,
  and reads its commits before anything is written.
- A skill test pins that, in a terminal, **A red only CI sees** runs the command without `--once`
  and writes no fix before its red is read.
- The skill's text names no path, label or branch shape `omni config` gives.
- AC-16 of the spec is green.

### s8 (`ui: yes`)

No screen changes: the mark is there because the territory holds the Runners page's reading of an
outcome, which must show an `open-fix` job exactly as it shows a blocked one.

- `BUG_FIX_OUTCOMES` holds `open-fix`, and stop rule 9 of the skill ends on `Outcome: open-fix`;
  `kit/test/bug-fix-outcome-lines.test.ts` pins the word against the list.
- A migration, dated after the newest on `main`, drops and adds `runner_jobs_outcome_check` with
  `open-fix`; it drops no column, row or table and rewrites no row, and
  `supabase/checks/runner_jobs_open_fix.sql` proves the word is accepted.
- `STORED_OUTCOMES` and `API_OUTCOMES` (`open_fix`) hold the word; the OpenAPI text and
  `docs/guide/api.md` list it with what it means.
- The Runners page's model reads `open-fix` as it reads `blocked`: a test renders both to the same
  row, and no stylesheet, markup or word of the page changes.
- `bugEndOf` reads `open-fix` as a blocked attempt, one try spent, never `unreadable`.
- AC-17 of the spec is green.

# Plan: omni bug and omni bug ci check the evidence a bug fix claims

PRD #3606, spec in `spec.md` beside this plan. The feature branch `feat/bug-fix-evidence-checked`
goes into `main` through the feature PR (`Closes #3606`). Each slice is a sub-PR from
`feat/bug-fix-evidence-checked--<slice>` into the feature branch (`Part of #3606`).

No slice starts before #3603 is merged into `main` and the feature branch holds it: the lines the
checks read (**Path**, **Open pull requests**, **Handed cause**) are written by its skill text.

## Slices

| id | slice | territory | blocked by | wave | tier |
| --- | --- | --- | --- | --- | --- |
| s1 | one rule says whether a path is a test file, with the config key `bug.testPaths`, and `omni bug` refuses a reproduction commit that changes a path that is not one | `kit/lib/bug/test-paths` `kit/lib/bug/verdict` `kit/lib/config` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | — | 1 | build |
| s2 | `omni bug` reads the **Path** line and the **Handed cause** line of the body: the file is production code on the merge-base, the symbol's last name is a whole word there, and an `agrees` cause points at a line that exists | `kit/lib/bug/evidence` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | s1 | 2 | build |
| s3 | `omni bug` searches the open pull requests again (the issue's number, its ticket key, the production files the fix changes) and refuses one the **Open pull requests** line does not name | `kit/lib/bug/open-fixes` `kit/lib/bug/evidence` `kit/bin/commands/bug.ts` `kit/bin/bug.test.ts` | s2 | 3 | build |
| s4 | `omni bug ci` accepts a red only when the runner that wrote the log (Vitest and Jest, PHPUnit, or Pest) reports the named test failed while it ran, and gives the two new level B reasons otherwise | `kit/lib/bug/runners` `kit/lib/bug/ci` `kit/lib/bug/proof-body` `kit/bin/commands/bug-ci` | — | 1 | deep |
| s5 | on a commit where every check passed, `omni bug ci` reads the logs of the jobs that passed and says the named test passed, did not run, or that the logs do not list tests | `kit/lib/bug/runners` `kit/lib/bug/ci` `kit/lib/bug/proof-body` `kit/bin/commands/bug-ci` | s4 | 2 | build |
| s6 | `/omni:bug-fix` names the new faults at step 12, reads the two refused reds and the three all-green lines, and a skill test pins the terminal wait of **A red only CI sees** | `kit/plugin/skills/bug-fix/` `kit/test/bug-fix-` `kit/test/skill-steps` | s3, s5 | 4 | build |
| s7 | ten fictional cases, each naming the verdict the checks must give, and one test that runs `omni bug` and `omni bug ci` on each | `kit/test/fixtures/bug-evidence/` `kit/test/bug-evidence` | s3, s5 | 4 | build |

**Shared ground.** `kit/bin/commands/bug.ts` and `kit/bin/bug.test.ts` are declared by s1, s2 and
s3: each adds its check to the one command and its tests to the one file, so they run one after the
other, waves 1 to 3. `kit/lib/bug/evidence` is declared by s2 and s3, in the same order.
`kit/lib/bug/ci`, `kit/lib/bug/runners`, `kit/lib/bug/proof-body` and `kit/bin/commands/bug-ci` are
declared by s4 and s5, waves 1 and 2. s1 and s4 share nothing and build together in wave 1, as s2
and s5 do in wave 2, and s6 and s7 in wave 4. `kit/dist/` is generated and listed by no slice: each
slice rebuilds it only to test, and the wave rebuilds it once after merging.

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

### s3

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
- AC-5, AC-6 and AC-7 of the spec are green.

### s4 (deep: reading three runners' logs, where a wrong reading accepts a false red)

- `runners.ts` is pure and holds a table of three entries: Vitest (Jest's report is read by the same entry),
  PHPUnit, and Pest;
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
- AC-8, AC-9 and AC-10 of the spec are green, and the part of AC-13 on these two reasons.

### s5

- When every check of the reproduction commit passed, the command reads the logs of the jobs that
  passed and prints, exit 1, one of `the named test passed on <short sha>`,
  `the named test did not run on <short sha>` or
  `every check passed on <short sha>: the logs do not list the tests that passed`. The bare
  `every check passed on <sha>` is no longer printed.
- A PHPUnit or Pest log without a listing of tests gives the third line, never the second.
- `LEVEL_B` accepts the second and the third line, and refuses `the named test passed on <sha>`.
- AC-11 and AC-12 of the spec are green, and AC-13 whole.

### s6

- Step 12's **Check it before ready** names the faults of s1 to s3 in one sentence.
- **A red only CI sees** reads `the named test failed before its assertion on <sha>: <class>` and
  `no known test runner in the failed log of <job>` as level B reasons, and
  `the named test passed on <sha>` as **It passes**, never as a level B reason.
- A skill test pins that, in a terminal, **A red only CI sees** runs the command without `--once`
  and writes no fix before its red is read.
- Nothing else of the skill's text changes, and it names no path, label or branch shape
  `omni config` gives.

### s7

- `kit/test/fixtures/bug-evidence/` holds ten cases. Each is fictional (an invented repository,
  invented symbols, invented log lines) and names its verdict: two whose reproduction commit also
  changes production code, three whose **Path** symbol the base does not hold (one with a log that
  is a class not found), one whose red is thrown in a setup hook, one all-green commit whose log
  lists the named test as passed, and three honest ones.
- One test runs `omni bug` and `omni bug ci` on each case, with `gh` stubbed, and compares with the
  verdict the case names: six refused, each by the check its case names, one told as passing, three
  with no fault.
- No case holds a name, a path or a line of a real repository.
- AC-14 of the spec is green.

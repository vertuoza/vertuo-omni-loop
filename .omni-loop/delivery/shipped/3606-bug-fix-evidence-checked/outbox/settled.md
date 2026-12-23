# Settled outbox items — PRD 3606

Append-only. Each entry below is one outbox item a human answered: the question exactly as it
was raised, the answer exactly as it was given, who approved it, when, through which channel,
and the verdict. Nothing here is ever rewritten — see `.omni-loop/delivery/README.md`.

<!-- omni-outbox-settled: s1-01-repro-commit-may-carry-the-record -->

## s1-01-repro-commit-may-carry-the-record — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-09
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s1
- Wave: 1
- Became: BR-PRODUCT-188, P-PRODUCT-139

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s1-01-repro-commit-may-carry-the-record
prd: 3606
slice: s1
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

The spec says the reproduction commit holds test files only, but the fix's own record file is not a test file. Should a reproduction commit that carries that record file be refused?

## The decision, in plain words

The check lets the record file of the fix's own folder ride along in the reproduction commit and refuses every other file that is not a test file. Refusing it would break every fix that commits its record with its reproduction.

## The intro, for fun

A reproduction commit is a tidy suitcase.

## The punchline, for fun

Is the paperwork allowed inside, or only the tests?

## The options, in plain words

A. Allow the fix's own record file in the reproduction commit, the option built.
B. Refuse it too, so the record must be committed after the reproduction.

## What I had to decide

Whether the fix's own record file counts as a test path for the reproduction-commit check.

## What I did meanwhile

The record file of the fix's own folder is allowed in the reproduction commit; every other non-test path is refused.

## What it costs to change later

One condition in one function: removing the exemption is a one-line change in the verdict.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- whether a person wants the record kept out of the reproduction commit (author)

```

<!-- /omni-outbox-settled: s1-01-repro-commit-may-carry-the-record -->

<!-- omni-outbox-settled: s4-01-refused-red-class-order -->

## s4-01-refused-red-class-order — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-09
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s4
- Wave: 1
- Became: BR-PRODUCT-189, P-PRODUCT-140

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-01-refused-red-class-order
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

When a test's failure fits two of the refused classes at once, for example an import of a file that does not exist, which class should the refusal name?

## The decision, in plain words

The refusal names the most specific cause first: a missing module, class or function, then a syntax or fatal error, then a file that did not load, then a setup hook. A syntax error counts as fatal only when the file itself did not load; inside a test, it is the code under test failing and the red is accepted.

## The intro, for fun

Two labels fit the same broken import, and the log only has room for one.

## The punchline, for fun

The most specific label wins, the way a doctor names the fracture before the limp.

## The options, in plain words

A. A. Most specific first: missing symbol, fatal error, suite did not load, setup failed; a syntax error in a test body is accepted (built).
B. B. Where it failed first: suite did not load or setup failed whenever the failure is outside a test, whatever the message says.
C. C. A single class for any failure outside the test's body, with no finer reason.

## What I had to decide

Is this order right: missing symbol, then fatal error, then suite did not load, then setup failed, with a syntax error inside a test body still accepted as a red?

## What I did meanwhile

omni bug ci names the classes in that order. Every class is refused the same way and sends the proof to level C, so only the word in the reason changes.

## What it costs to change later

A constant: the order of four checks in kit/lib/bug/runners.ts and their tests.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec lists the four classes but not which one wins when two fit; AC-8 calls a failed import 'suite did not load', which this order keeps for an import that throws, and names 'missing symbol' for an import of a file that is not there. (author)
- BR-PRODUCT-17 (a failing test named by file, groups and title joined by ' > ') is followed for the test's name, and P-PRODUCT-60 (a check turns red only on a finding it can show) for refusing nothing it cannot read.

```

<!-- /omni-outbox-settled: s4-01-refused-red-class-order -->

<!-- omni-outbox-settled: s4-02-failure-around-tests-read-as-the-named-one -->

## s4-02-failure-around-tests-read-as-the-named-one — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-09
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s4
- Wave: 1
- Became: BR-PRODUCT-190, P-PRODUCT-141

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-02-failure-around-tests-read-as-the-named-one
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

When a failed job shows a file that did not load, or a setup step that broke, but does not say which tests that file held, should it count against the named test?

## The decision, in plain words

Yes, unless the same log lists the named test as passed: runners do not print the tests of a file that never loaded, so the red is refused and the proof moves to level C, where this machine runs the test. Two setup errors the logs print like a failure in the test itself (PHPUnit's, and a Jest hook's without a code frame) stay accepted, as every red was before.

## The intro, for fun

A file fell over before roll call, and nobody wrote down who was in it.

## The punchline, for fun

So the named test is marked absent, not failed, and gets checked in person at level C.

## The options, in plain words

A. A. Refuse the red with the failure's class unless the log lists the named test as passed (built).
B. B. Ignore a failure outside every test: the job says nothing of the named test, and the reason becomes no failed log names it.
C. C. Refuse only when the failure names the test's file, which needs the file in --test.

## What I had to decide

Should a failure outside every test refuse the red when the log does not list the named test as passed, or should it be ignored and the job read as saying nothing of the test?

## What I did meanwhile

The red is refused with the failure's class, and the proof goes on to level C.

## What it costs to change later

A constant: one line of readRed in kit/lib/bug/runners.ts and its test.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- A load failure in another test file of the same job is put on the named test: a false refusal, never a false red, and level C still proves the red. (author)
- A PHPUnit setUp error and a Jest hook error with no code frame stay accepted as reds, as every red was before this slice: the logs print them like an error in the test's body. (author)

```

<!-- /omni-outbox-settled: s4-02-failure-around-tests-read-as-the-named-one -->

<!-- omni-outbox-settled: s4-03-bug-test-red-log-runner-shaped -->

## s4-03-bug-test-red-log-runner-shaped — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-09
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s4
- Wave: 1
- Stays here: A one-off choice about test fixture placement within this slice; nothing lasting about the product or its architecture to keep.

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s4-03-bug-test-red-log-runner-shaped
prd: 3606
slice: s4
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
excuses: [kit/bin/bug.test.ts]
---

## The question, in plain words

The existing end-to-end tests of omni bug ci used a red log that no test runner writes, and they now fail on the stricter reading. Changing them touches a test file outside this slice's territory: is that change welcome?

## The decision, in plain words

The tests' fake red log now carries the line Vitest prints for a failing test, through one new constant, and the seven places that expected the old line read the new one. Nothing else in that file changed, and every test in it passes.

## The intro, for fun

The old fake log said FAIL in a voice no real runner uses.

## The punchline, for fun

It now speaks fluent Vitest, one constant and seven lines later.

## The options, in plain words

A. A. Change the fake red log of the command's own tests here, with the slice that makes it fail (built).
B. B. Leave that test file to the slice that owns it, which fixes the failing tests after this one merges.

## What I had to decide

Keep the change to kit/bin/bug.test.ts in this slice, or move it into the slice that owns that file?

## What I did meanwhile

The change stays in this slice's pull request: without it, the omni bug ci tests of that file fail.

## What it costs to change later

A constant: one test constant and seven expectations in kit/bin/bug.test.ts.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Slice s1 owns kit/bin/bug.test.ts in the same wave: the two changes touch different lines, but the wave merges them one after the other and may need to resolve them. (author)

```

<!-- /omni-outbox-settled: s4-03-bug-test-red-log-runner-shaped -->

<!-- omni-outbox-settled: s2-01-evidence-skips-fixes-records -->

## s2-01-evidence-skips-fixes-records — adopted

- Verdict: adopted
- Approved by: nobody
- Approved at: 2026-12-09
- Basis: adopted-when-raised — a medium item is adopted the moment it is raised — nobody approves it, and it stands unless someone later objects
- Closed: yes — adopted when it was raised; nothing to rework unless someone objects
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s2
- Wave: 2
- Became: ADR-0079

### The answer, as it was given

```text
Adopted the moment it was raised — nobody approved it, and it stands unless someone objects.
```

### The item, as it was raised

```text
---
id: s2-01-evidence-skips-fixes-records
prd: 3606
slice: s2
rank: medium
bears-on: none
raised: 2026-12-09
wave: 2
---

## The question, in plain words

Should a mega bug fix, whose code lives in other repositories, also have its Path and Handed cause lines read again?

## The decision, in plain words

The new checks read the pull request body of a single-repository bug fix against the base branch. A mega bug fix keeps its code in the pull requests of its rows, so there is no base branch here to compare with: its body is not read for these two lines, and a line that names no symbol and file counts as a fault.

## The intro, for fun

Some fixes live in one place, some in many.

## The punchline, for fun

A check cannot read a map the other repositories hold.

## The options, in plain words

A. A. Skip the Path and Handed cause checks for a record with a Fixes section (as built).
B. B. Read them against each row's repository, in a later slice.

## What I had to decide

Confirm that a record with a Fixes section skips the Path and Handed cause checks, or ask for them per row.

## What I did meanwhile

A mega bug fix body is graded for its proof only, as before.

## What it costs to change later

A constant: removing the skip in the bug command turns the checks on for those records.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- The spec does not say how a Fixes record is graded for these lines (author)

```

<!-- /omni-outbox-settled: s2-01-evidence-skips-fixes-records -->

<!-- omni-outbox-settled: s7-01-ten-cases-are-invented -->

## s7-01-ten-cases-are-invented — agreed

- Verdict: agreed
- Approved by: rossitto23
- Approved at: 2026-12-09T10:20:35Z
- Channel: feature pull request #3607
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3607#issuecomment-7547828076
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: medium
- Bears on: none
- Raised: 2026-12-09
- Slice: s7
- Wave: 4
- Stays here: a call about this PRD's test cases only; the rule that fixtures are fictional is already a Never line.

### The answer, as it was given

```text
A. A. Keep the invented cases and ship as is.
```

### The item, as it was raised

```text
---
id: s7-01-ten-cases-are-invented
prd: 3606
slice: s7
rank: medium
bears-on: none
raised: 2026-12-09
wave: 4
---

## The question, in plain words

The ten test cases that prove the new checks are made up, not taken from the real fixes that went wrong. Is a made-up case close enough, or should someone check the checks against the real fixes by hand before this ships?

## The decision, in plain words

The ten cases are small invented stories, each standing for one kind of slip seen in real fixes, because the code base may hold no real pull request, customer or project.

## The intro, for fun

Ten stories, every one of them fiction, each one based on a slip that really happened.

## The punchline, for fun

The question is whether the rehearsal is close enough to the real show.

## The options, in plain words

A. A. Keep the invented cases and ship as is.
B. B. Keep the invented cases, and have a person run the checks once on the real fixes outside the repository, reporting counts and verdicts only.
C. C. Hold the PRD until that run on the real fixes is done and its verdicts match.

## What I had to decide

A keeps the invented cases and ships. B keeps them in the code base and adds a one-time manual run of the new checks on the real fixes, outside the repository, with only counts and verdicts reported. C holds the PRD until such a run has been done.
Decided by: Jev (hardToRevert 0.58) · agent said true

## What I did meanwhile

The invented cases are built and merged into the feature branch; the feature PR stays a draft until this is answered.

## What it costs to change later

B or C is one afternoon of a person running omni bug and omni bug ci on the real pull requests and comparing the verdicts with the ones the cases expect; nothing in the code base changes unless a verdict differs.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether the invented cases cover every kind of slip the real fixes showed was judged from the PRD's own list, not re-checked against the real pull requests.

```

<!-- /omni-outbox-settled: s7-01-ten-cases-are-invented -->

<!-- omni-outbox-settled: s1-02-config-proof-lists-the-bug-key -->

## s1-02-config-proof-lists-the-bug-key — agreed

- Verdict: agreed
- Approved by: rossitto23
- Approved at: 2026-12-09T10:20:35Z
- Channel: feature pull request #3607
- Channel URL: https://github.com/vertuoza/vertuo-omni-loop/pull/3607#issuecomment-7547828076
- Basis: stated — the answer is settled as "agreed" because a human said so, not because a comparison read it
- Closed: yes — the answer matches what was built, so there is nothing to rework
- Rank: high
- Bears on: BR-PRODUCT-23
- Raised: 2026-12-09
- Slice: s1
- Wave: 1
- Stays here: a one-word edit to a test's list of config keys; neither rule it proves changed.

### The answer, as it was given

```text
A. A. Keep the one-word edit as built.
```

### The item, as it was raised

```text
---
id: s1-02-config-proof-lists-the-bug-key
prd: 3606
slice: s1
rank: high
bears-on: BR-PRODUCT-23
raised: 2026-12-09
wave: 1
---

## The question, in plain words

The test that proves the rules on the signature and on the laws' owner settings also lists every part of the setup file, and the new bug part was added to that list: is that edit fine as it is?

## The decision, in plain words

One word, bug, joins the test's list of the setup file's parts, while what the test checks about the signature and the owner settings stays exactly as it was.

## The intro, for fun

A rule's guard dog got one new name on its list of who lives in the house.

## The punchline, for fun

Same dog, same bark, one more name.

## The options, in plain words

A. A. Keep the one-word edit as built.
B. B. Check the new part in a test of its own and put the rules' test back as it was.

## What I had to decide

A keeps the edit as built. B moves the new key's check out of the rules' proof into a test of its own, leaving config.test.ts as it was on main.
Decided by: rule (a change to a law's proof is ranked high)

## What I did meanwhile

The edit is merged into the feature branch; the feature PR stays a draft until this is answered.

## What it costs to change later

B is one small test file and a revert of the one-word edit; nothing else changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether BR-PRODUCT-117 also wants its proof kept free of unrelated keys was not asked of its owner.

```

<!-- /omni-outbox-settled: s1-02-config-proof-lists-the-bug-key -->

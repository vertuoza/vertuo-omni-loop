# Bug 3524: a plan approval record wrapped in a code span reads as no record

## Triage

- **Domain:** missions: the record lines a runner job prints and the Omni app reads back (`kit/lib/virtual-fleet/pm.ts`, `kit/lib/runner/steps.ts`)
- **Risk:** medium — a mission whose PM approved a plan sends that approval to a person instead, so the mission waits; a retry of the job or a person approving works around it.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/virtual-fleet/plan-record.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected null to deeply equal { v: 1, prd: 'omni-loop-31', …(2) }

## Fix

The PM's plan job ended on its `omni plan:` record wrapped in one code span, and every record reader only took a line that starts with its prefix, so the App read no record and sent the approval to a person. A new `recordText` (`kit/lib/record-line.ts`) trims a log line, drops its time stamp and takes off one pair of backticks around the whole line; the six record readers and the runner's record-line cut read through it. The `mega-brainstorm` skill now says the line is plain, never in a code span.

## Guard

`kit/lib/record-line.test.ts` pins what is unwrapped and what is kept (a mention mid-sentence, a span followed by words, a doubled pair); `kit/lib/runner/steps.test.ts` proves a long committee record in a code span is kept whole by the runner and read, and fails on main's readers.

## Mutation

mutation: no changed core file against origin/main (cd185403): nothing to mutate

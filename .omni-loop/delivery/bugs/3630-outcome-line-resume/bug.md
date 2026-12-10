# Bug 3630: a bug-fix job that ends without its Outcome: line is reported with no outcome, its pull request already open

## Triage

- **Domain:** the runner — how a bug-fix job ends and what it reports (`kit/lib/runner/job.ts`, `kit/lib/runner/log.ts`)
- **Risk:** medium — a bug-fix job that opened and readied its pull request but dropped its `Outcome:` line is reported done with no outcome, so the Omni page and any app following the job read a stop; the pull request is still open on GitHub, where a person can find it (Jev, 0.62)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/runner/job.outcome.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ [ …(5) ] ] to have a length of 2 but got 1`

## Fix

The runner learns how a bug fix ended only from its hand-off's `Outcome:` line, and a session that wrote its
hand-off in its own words, the line left out, was reported with no outcome. Now, when a bug fix or a mega bug
fix exits 0 and the job's readable log holds no `Outcome:` line the runner reads, `kit/lib/runner/job.ts`
resumes the same session once, with a line in the log, asking for that line; the job's end stays the run's,
whatever the resume does.

## Guard

The reproduction, `kit/lib/runner/job.outcome.test.ts`: a runner that ends a bug fix with no `Outcome:` line
without asking for it, asks a job that wrote one, asks a skill that writes none, or lets the resume change the
job's end, fails it.

## Mutation

Not set here: `kit/lib/runner/` is outside the delivery core `pnpm mutation:changed` mutates.

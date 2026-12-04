# Bug 3546: the runner reads a job's exit file while it is empty and reports exit code 1

## Triage

- **Domain:** runners: a job's end and the status the runner reports for it (`kit/lib/runner/job.ts`, `kit/lib/runner/runner.ts`)
- **Risk:** medium — a runner job can be shown failed with exit code 1 on the Omni page, and its claims released as failed, though it ended 0 or with another code; rare, and the job log still shows the real end, so a person can read it or send the job again.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/commands/runner.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected { status: 'failed', logTail: '', …(4) } to match object { status: 'failed', exitCode: 3 }

## Fix

A job writes its exit code last, and writing it creates the exit file empty before the code goes in; the runner, looking every tick from another process, read the file as soon as it existed, and an empty text became exit code 1. The runner's `watch()` now reads the exit file through `writtenExit`, which answers nothing while the file is missing or empty, so the next tick reads the code; and a session found ended has its exit file read once more before the job is called vanished, since it may have written its code between the two looks.

## Guard

The reproduction is the guard: `omni runner: the code a job wrote (bug 3546)` holds a job's exit file empty for 300 ms before its code goes in (exit 3 and exit 0), and ends a job between the runner's two looks; both fail on main's `watch()` with exit code 1.

## Mutation

mutation: not run on this file — `kit/lib/runner/` is outside the delivery core Stryker mutates

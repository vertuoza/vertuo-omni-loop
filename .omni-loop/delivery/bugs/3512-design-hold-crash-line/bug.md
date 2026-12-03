# Bug 3512: a runner's design hold hides the doctor's crash behind a stack location

## Triage

- **Domain:** runner: the design gate (`kit/lib/runner/design-ready.ts`, PRD omni-loop-38)
- **Risk:** medium — every job of a repository whose runner checkout is not installed waits with a hold that names neither the cause nor the fix; the workaround is running the doctor by hand on the runner.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/runner/design-ready.test.ts`
- **Level:** unit
- **Red:** `-   "check": "doctor: exited 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'yaml' imported from /home/runner/repos/widgets/kit/lib/config.ts",` / `+   "check": "doctor: exited 1: node:internal/modules/package_json_reader:331",`

## Fix

A doctor that crashed left a hold naming the first line of its error output, which for a Node crash is the stack's file location, with the fix "run it in the repository and read its error". The hold now names the first line that reads as an error (`Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'yaml' …`), and when that error is a module the checkout lacks, its fix says to install the runner's checkout of the repository.

## Guard

A unit test of `doctorHold`: the error line picked past a stack's location, the install fix only for a missing module, and the first line kept when no line reads as an error. It fails on the default branch's code and passes here.

## Mutation

mutation: no changed core file against origin/main (12fded92): nothing to mutate

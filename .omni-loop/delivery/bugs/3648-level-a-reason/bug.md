# Bug 3648: omni bug accepts a level A "hook failed" reason when no bug-fix.proof hook ran

## Triage

- **Domain:** kit — the bug fix proof check (`omni bug`, `kit/lib/bug/proof-body.ts`) and `/omni:bug-fix`'s proof ladder
- **Risk:** high — a reviewer reads a skipped repository proof as a machine failure and merges on the weaker level B or C proof; only the job log shows the hook never ran (Jev, 0.59)
- **Regression:** new bug — no evidence this ever worked: #3646 added the `Level A not reached - <why>` line without checking its reason

## Reproduction

- **File:** `kit/lib/bug/proof-body.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [] to deeply equal [ Array(1) ]

## Fix

`omni bug` took any text after `Level A not reached - `, so a runner job that read a repository's `bug-fix.proof` hook, never ran it, and wrote `hook failed: the verify-kernel stack was not brought up on this runner` (nimbus-backend-php#8579) passed. The reason must now be one the ladder gives: `hook failed:` followed by the line `omni flow verdict bug-fix.proof` printed (`not ok bug-fix.proof <why>`) or the line `omni flow show` failed with, `no before.* or after.* in out`, or `no env: line`; `no bug-fix.proof hook` is refused while a hook applies. The skill says a hook that never ran has not failed.

## Guard

The reproduction and its sibling cases in `kit/lib/bug/proof-body.test.ts` (each reason the ladder gives passes, any other is refused), and `kit/test/bug-fix-proof.test.ts`, which keeps the skill's rule that `hook failed:` carries the line `flow verdict` printed.

## Mutation

mutation: no delivery-core file changed (kit/lib/bug/ is outside Stryker's scope)

## Still open

- A level D proof's `GIF not produced - A: <why>` still takes any level A reason, even while a bug-fix.proof hook applies.

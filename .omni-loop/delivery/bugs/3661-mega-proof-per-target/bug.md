# Bug 3661: a mega bug fix's target pull requests carry no proof

## Triage

- **Domain:** kit — `/omni:mega-bug-fix` and the bug fix proof check (`omni bug check`)
- **Risk:** medium — each target's pull request stays a draft until a person readies it by hand, and its reviewer sees no proof of its change
- **Regression:** new bug — written that way since PRD 2578, « one proof, not one per target »

## Reproduction

- **File:** `kit/test/mega-bug-fix-proof.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [ …(2) ] to deeply equal []

## Fix

`/omni:mega-bug-fix` step 7b took the proof ladder once, in the target where the bug shows, and put it on the record's pull request. A back-end whose area declares a `bug-fix.proof` hook never ran it when the bug showed in the front-end (vertuoza/vertuo-backend-php#8843). The ladder now runs once per target, with that target's own hooks, and each pull request carries its own proof: the repository's evidence where a hook applies, the GIF otherwise. The record repeats the proof of the target where the bug shows. `omni bug check --body-file <body> --pr <owner/repo>#<n>`, with no `--product`, grades a target's body against its pull request's head.

## Guard

`kit/test/mega-bug-fix-proof.test.ts` keeps the skill's rule that no target goes without its proof, and `kit/bin/bug-product.test.ts` covers the check of a target's body: a pass, a missing proof, and the usage errors.

## Mutation

mutation: no delivery-core file changed (kit/bin/commands/bug.ts is outside Stryker's scope)

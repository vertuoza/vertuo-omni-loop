# Bug 3670: a target's proof check never sees that repository's own proof hooks

## Triage

- **Domain:** kit — the proof check of a bug fix (`omni bug check`, `omni bug <n>`)
- **Risk:** medium — a reviewer gets a target's pull request with no proof and a false reason for it; a person can still ask for the proof by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/bug-product.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected 'omni bug check — acme/api#41 carries …' to contain 'acme/api#41: ## Proof\'s level A reas…'

## Fix

A mega bug fix wrote `GIF not produced - A: no bug-fix.proof hook applies` on a back-end's pull request while that back-end declares one for the files it changed, and the check passed level A's reason unread. `omni bug check --pr` now reads the target's hooks, from its default branch's config and the files its pull request changes, and a `GIF not produced` line answers for level A as a produced proof already did. The line is also read when written as a list item, as the run had written it. Hooks that cannot be read are a fault, never none.

## Guard

The reproduction: a hook that applies, files outside its area, a target with no Omni config, and hooks that could not be read. `kit/lib/bug/proof-body.test.ts` covers the line itself, as a list item too.

## Mutation

mutation: no delivery-core file changed (kit/bin/commands/bug.ts and kit/lib/bug/ are outside Stryker's scope)

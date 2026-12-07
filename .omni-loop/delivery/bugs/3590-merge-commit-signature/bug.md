# Bug 3590: an Update branch merge commit fails the phase-0 signature check

## Triage

- **Domain:** commit signing in the phase-0 and bug verdicts (kit policy, the Omni App's inbox check)
- **Risk:** medium — anyone who updates a phase-0 or bug-fix branch with GitHub's "Update branch" button gets a red inbox check; the workaround is to amend the merge with the trailer or rebase
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/bin/phase0.test.ts`
- **Level:** unit (the same case for the Omni App in `apps/omni-app/src/inbox-check/inbox-check.test.ts`)
- **Red:** `AssertionError: expected 1 to be +0 // Object.is equality` (omni phase0 exits 1 on a range whose only unsigned commit is a merge of the base); `expected { id: 1000, name: 'inbox', …(5) } to match object { conclusion: 'success' }` (the inbox check fails on it)

## Fix

The signature grading read every commit of the range, merges included, so the merge commit GitHub's "Update branch" makes, which carries no trailer, was named unsigned. `rangeCommits` now reads `git log --no-merges`, and the Omni App's compare leaves out commits with two parents or more, so `omni phase0`, `omni bug` and the inbox check grade only the branch's own commits.

## Guard

The two reproduction tests: an unsigned merge of the base into a phase-0 branch must stay ok, in the terminal and in the App.

## Mutation

mutation: no changed core file against origin/main (bb7fb755): nothing to mutate

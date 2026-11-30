# Bug 3401: a runner job's token never asks actions: read, so omni bug ci gets a 403

## Triage

- **Domain:** runners · an API key's GitHub App (minting a job's token, `apps/galaxy/src/public-api/keys/github-app.ts`)
- **Risk:** medium — a runner bug fix in a repository with no `bug-fix.proof` hook can never be proven by CI and stays a draft at level D; the workaround is a person running `omni bug ci` from their own machine (Jev, 0.79)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/galaxy/src/public-api/keys/github-app.permissions.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected { contents: 'write', …(3) } to deeply equal { contents: 'write', …(4) } (2 failed, 1 passed)

## Fix

A job's token was minted with exactly contents, pull requests and issues write and metadata read, so `omni bug ci` on a runner could not list the fix's CI runs (403) even when the App's installation held Actions. The mint now adds `actions: read` when the installation holds Actions at read or above, never more than read, and asks the four permissions alone otherwise, since GitHub refuses a token that asks a permission the installation lacks. The API guide names the optional Actions permission.

## Guard

The reproduction: three unit cases on the permissions the mint asks GitHub for, with Actions at read, at write and absent; the last one fails if Actions is ever asked of an installation that lacks it.

## Mutation

mutation: no changed core file against origin/main (e9e89976): nothing to mutate

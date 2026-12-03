# Bug 3509: a bug fix parked for CI keeps its fix branch in its kept job folder, so its continuation cannot check it out

## Triage

- **Domain:** kit runner: the save that keeps a job's folder (`kit/lib/runner/checkpoint.ts`, PRD 2809) and the CI park's continuation (PRD 3480)
- **Risk:** medium — every parked runner bug fix whose folder is kept ends blocked without its pull request; the workaround is to detach or remove the kept folder on the runner by hand and run the fix again
- **Regression:** yes — 779bae1f4 (#3483, PRD 3480) added the park and its `--ci` continuation, which checks out the fix branch a kept job folder still holds

## Reproduction

- **File:** `kit/lib/runner/checkpoint.test.ts`
- **Level:** unit
- **Red:** `fatal: 'fix/12-x' is already used by worktree at '…/home/wt/widgets-job-7/.claude/worktrees/12-x'`

## Fix

A job that parks for CI leaves its proof run folder untracked, so the runner's save keeps the job's folder, and the
fix's nested worktree in it stayed on the fix branch. The continuation job then could not check that branch out (a
recent git refuses, an older one moves it from under the kept folder) and ended blocked with no pull request. Now,
when the save keeps a folder, it detaches every worktree in it whose branch is not the job's own and holds nothing
origin lacks, each at its own commit: no file, index or ref moves, and the branch is free for the next job to take
back from origin. A branch with work origin lacks stays named, so a later save of the same folder still names it.

## Guard

Three tests in `saveJob`: a kept folder frees each branch origin holds and keeps its files, index and heads, while a
branch with a commit origin lacks or an uncommitted edit stays named; nothing is freed when there was nothing to
save; and a folder kept for a save that failed is freed too, a worktree git cannot detach keeping its branch without
failing the save. `restoreSaves`' test of a branch two saves hold guards that a second save still names it.

## Mutation

mutation: no changed core file against origin/main (1f8b185f): nothing to mutate

## Still open

- A runner bug fix that ends blocked or stuck shows as Done on the Runners page, so nobody sees that it needs a person.
- pnpm install --frozen-lockfile fails with 401 on the @vertuoza registry (npm.pkg.github.com) since the design system landed (#3507), and the setup notes do not say how to sign in to it.

# Bug 3559: a runner bug fix that ends blocked or stuck reads Done on the Runners page

## Triage

- **Domain:** Runners page — a job's status and the Needs you band (apps/galaxy/src/runners)
- **Risk:** medium — a person who sent a bug fix to a runner reads Done and thinks the work finished, though the job stopped blocked or stuck with no pull request and waits on them; the workaround is opening the job's terminal and reading its last line. (Jev, 0.98)
- **Regression:** new bug — no evidence this ever worked: PRD 2425 made a bug fix's own ends read Done on purpose, showing them left for a later change.

## Reproduction

- **File:** `apps/galaxy/src/runners/page/bug-fix-ends.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected '<div class="dash runners" data-screen…' to match /runners-status is-wait[^>]*>Blocked</`

## Fix

The board carried only the page's outcomes and `waiting-ci`, so a bug fix that stopped `blocked` or `stuck` reached the page with no outcome and read Done. The board now carries both; the page reads them Blocked and Stuck, in the waiting tone of Need human, under Needs you. The terminal and the continuation rules still read them as none.

## Guard

The reproduction, run by `pnpm test`: it renders the Runners page from a runner's real report and fails as soon as a bug fix that ended blocked or stuck reads Done or leaves Needs you. The page model's tests pin the words and the tone of each bug fix end.

## Mutation

mutation: no changed core file against origin/main (588088af): nothing to mutate

## Still open

- A runner bug fix that ends needs-brainstorm still reads Done on the Runners page, though a person must run /omni:brainstorm next.
- A runner bug fix that ends need-human with no question stored reads Done on the Runners page: the server keeps human only while questions are open.
- pnpm lint <path> whose paths match no tracked file (a new test not yet git added) runs out of the 8 GB heap instead of saying it found no file.

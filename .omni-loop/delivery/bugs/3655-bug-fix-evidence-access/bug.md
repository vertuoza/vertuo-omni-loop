# Bug 3655: a runner's bug fix cannot publish its evidence: its token reaches only the fixed repository

## Triage

- **Domain:** access — the token a runner's job gets (`reachOf`, `apps/galaxy/src/runners/runners.service.ts`)
- **Risk:** medium — every bug fix whose repository publishes its evidence elsewhere falls to a weaker proof; the workaround is a person publishing it by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/galaxy/src/runners/runners.github-repositories.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ [ 'demo-org/api' ] ] to deeply equal [ [ 'demo-org/api', …(1) ] ]`

## Fix

A bug fix's token was minted for the job's repository alone, so its proof hook got a 404 from the repository where the team keeps its evidence. It now also covers the repositories that the job's product links with the role `tool`, at the claim and at a refresh, each within the key's allow-list and the App's installation. The product's other code stays out of reach.

## Guard

The `a bug fix's token` cases in `apps/galaxy/src/runners/runners.github-repositories.test.ts`: the tool is reached, and nothing more is when the product has no tool, is archived or does not name the repository, when the allow-list or the installation leaves the tool out, or for another skill.

## Mutation

not run: no delivery-core file changed

## Still open

- A pull request opened by another skill of one repository (`/omni:yolo`, `/omni:do-work`) still cannot publish evidence to a tool repository.

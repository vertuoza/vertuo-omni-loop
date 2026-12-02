# Bug 3473: a product-PRD mission never reaches delivered once its mission pull request is merged

## Triage

- **Domain:** missions: the supervisor's landing step (`apps/omni-app/src/missions/job.ts` › `productAll`)
- **Risk:** high — a person running a product-PRD mission sees it waiting forever after they merged its mission pull request; its delivery, retros and milestones never follow, with no workaround short of editing the database (Jev, 0.61)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/job.product-landing.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [] to deeply equal [ { prd: 'demo-15', …(2) }, …(1) ]`

## Fix

The landing read (`landAll`, PRD 2896 s6) only ever looked at repository PRDs, and a mission whose product PRDs were all on the mission branch returned "a person lands it" without reading anything, so no product PRD ever recorded `prd-merged` and `conclude`, which delivers only once every PRD is merged, never could. Now, once every product PRD is on the branch or landed, the run reads the mission pull requests of each repository the PRDs' plans name: a PRD whose every target pull request a merged one carried records its `prd-merged` once ("landed on the default branch with #<n>: shipped"), and once none is left on the branch and every repository PRD is merged, the mission is delivered.

## Guard

The reproduction is the guard: a job-level test drives a two-repository product mission through joining and a person merging its mission pull requests, and checks each PRD's `prd-merged`, recorded once, a PRD with a repository not landed yet left waiting, and `delivered`. Unit tests cover `productLandedBy` and `withProducts`' delivered case.

## Mutation

mutation: no changed core file against origin/main (2f851efd): nothing to mutate

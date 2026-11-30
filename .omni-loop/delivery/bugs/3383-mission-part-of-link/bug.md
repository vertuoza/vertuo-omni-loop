# Bug 3383: a mission never finds a product PRD's target pull request

## Triage

- **Domain:** missions — the mission join (`apps/omni-app/src/missions/join.ts`)
- **Risk:** medium — every built product PRD of a mission stops on a person, who must join it to the mission branch by hand; that manual join is the workaround (Jev, 0.87)
- **Regression:** new bug — no evidence this ever worked: the reader was written exact-line in #3142, while /omni:ultra-yolo has written `Part of <key>-<n> · <page link>` since #1553

## Reproduction

- **File:** `apps/omni-app/src/missions/join.targets.test.ts`
- **Level:** unit
- **Red:** AssertionError: expected [] to deeply equal [ { repo: 'demo-org/widgets', …(1) } ]

## Fix

The mission's `targets` reader matched only a body line that is exactly `Part of <prd>`, so the line /omni:ultra-yolo writes, `Part of <prd> · <page link>`, never matched and the mission knew no target pull request. It now reads the line with the kit's `saysPartOf`, the matcher the landed check already used (the line alone or followed by a space and the link, never a longer id), and its exact-line copy is gone. `approved-check/subject.ts` reads the plan-repository form `Part of <owner/repo>#<n>` with a word boundary, which already accepts a trailing link: it does not share the flaw and is unchanged.

## Guard

`join.targets.test.ts`: the reader on #3303's line shape, plus the line alone and longer and shorter ids (`demo-2` never takes `demo-28` or `demo-280`); it fails on the exact-line matcher.

## Mutation

mutation: no changed core file against origin/main (b313e1be): nothing to mutate

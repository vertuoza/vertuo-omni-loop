# Bug 3433: a mission's Architect leaves a PRD to a person when its open point only waits on a PRD it is blocked by

## Triage

- **Domain:** missions — the fleet's Architect review of a PM product PRD (`/omni:tech-review <key>-<n> --mission <m>`, `kit/plugin/skills/tech-review/SKILL.md`)
- **Risk:** medium — a mission at Works alone stops on a person for a question the mission's own build order already answers; workaround: a person approves the PRD on its page or sends it back
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/tech-review-mission.test.ts`
- **Level:** unit
- **Red:** `AssertionError: the Architect has a rule for a point that waits on another PRD: expected '' not to be '' // Object.is equality`

## Fix

Mission #3319's Architect reviewed PRD omni-loop-33 and left open two points that only waited on PRDs 29 to 32 landing, which its spec already names in `blocked-by`; its rounds spent, the mission waited on a person. The Architect's rules counted "a coding choice the code and the forms do not settle" as a person's, with no exception for code that is only not landed yet. They now say a point that waits on a PRD the spec's `blocked-by` names is settled with the most reversible answer, written into the slice's done-when as what it reads once that PRD landed (the mission holds the build until it joined), and a PRD the spec does not name yet is an open point for the PM to add to its `blocked-by`, never a question for a person.

## Guard

The reproduction is the guard: it reads the mission Architect's section of the skill and fails when the rule for a point that waits on another PRD, or its exception in the list of what only a person settles, is gone.

## Mutation

Mutation: not set here — the change is a skill's text, outside the delivery-core files `pnpm mutation:changed` mutates

# Bug 3596: omni before-after render hangs on an erDiagram comment holding ~

## Triage

- **Domain:** kit · the before/after page (`kit/lib/before-after/render.ts`) and `/omni:brainstorm` step 5 (Database section)
- **Risk:** medium — whoever brainstorms a PRD with a Database section: `omni before-after render` never ends and the page gets no diagrams; workaround: kill it and reword the comments
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/before-after/render.test.ts`
- **Level:** unit
- **Red:** `Error: Test timed out in 5000ms.`

## Fix

`draw()` waited on `mermaid.render` with no bound, and Mermaid 11.4.1 takes exponential time on an erDiagram comment holding a `~` followed by a long run of text (20 characters after it take 93 ms, 24 take 1.2 s, 30 never finish), keeping its page's main thread busy for good. Each diagram now gets 20 s: one that runs past it is refused, named by its place as an error is, and the next diagram draws on a fresh page. `/omni:brainstorm` step 5 marks the Database section's columns in plain words, `"added"`, `"dropped"`, `"altered, was <old>"`, never with a `~`.

## Guard

`kit/test/brainstorm-db-notation.test.ts`: the skill's Database markers are plain words and none starts with `+`, `-` or `~`; it fails on main's skill and passes here. The 20 s bound itself turns any other source Mermaid never finishes into a refused diagram.

## Mutation

mutation: no changed core file against origin/main (af9fca17): nothing to mutate

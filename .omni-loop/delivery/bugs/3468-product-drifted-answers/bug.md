# Bug 3468: a product PRD's drifted answers given on the page outside a run are never reworked

## Triage

- **Domain:** kit: a product PRD's outbox and its reworks (`/omni:ultra-yolo-fix` From a product, `omni rework plan`, `kit/lib/outbox/server-store.ts`)
- **Risk:** medium — a mission on a product PRD loops on a question a person already answered; the workaround is building the rework by hand (Jev, 0.54)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/product-dry-run.test.ts`
- **Level:** unit
- **Red:** `AssertionError: a skill spells out: node .omni-loop/bin/omni.mjs rework plan <key>-<n> --plan <plan file> --json: expected '## From a product … to contain 'node .omni-loop/bin/omni.mjs rework p…'`

## Fix

`/omni:ultra-yolo-fix` reworked only the answers its own run posted: one given on the Omni page between two runs was named held, and the `server` outbox store never read a settlement's answer back. `omni rework plan <key>-<n> --plan <file>` now derives a product PRD's reworks from every drifted settlement on the server (its answer read back), each in the repository and territory of its slice's plan row, and the skills say how an answer that drops a slice ends it: a merged rework sub-PR whose body says `Drops <slice> · <item>`, the slice's own sub-PR closed, and `/omni:ultra-wave` grading that slice `dropped`, never built again, without touching the approved plan.

## Guard

A unit test of the `server` store reads a drifted settlement's answer back as its entry's answer (it fails on the store before this fix), and the product dry run types `omni rework plan <key>-<n> --plan <plan file> --json` as the skill spells it.

## Mutation

mutation: 270 killed, 80 survived in kit/lib/outbox/server-store.ts, kit/lib/policy/rework.ts (in the changed lines, only the repository PRD's `#` of the report line survives)

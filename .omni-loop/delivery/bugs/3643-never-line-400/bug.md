# Bug 3643: a Never line over 200 characters is refused though the API accepts 400

## Triage

- **Domain:** constituents — a product's Statement and Never lines (Settings › Business, `POST /api/knowledge/changes`)
- **Risk:** medium — a workspace owner cannot save a Never line of 201 to 400 characters: the terminal's edit accepts it and the database refuses it with another message; workaround: shorten the line (Jev, 0.99)
- **Regression:** new bug — no evidence this ever worked; the mismatch dates from 71a3b46c2 (#2269)

## Reproduction

- **File:** `apps/galaxy/src/knowledge-api/knowledge-api.controller.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected { ok: false, …(1) } to match object { ok: true }` and `"error": "A knowledge change's \`fields.never\` is malformed: Too big: expected string to have <=200 characters."`

## Fix

The same red is proven by `apps/galaxy/src/constituents/store.test.ts` (the demo) and `supabase/checks/constituents.sql` (the database, run by CI).


The database capped a Never line at 200 characters (the table's check and `constituent_text()`), the terminal's add took 200 and its edit 400. The owner decided a Never line holds 400 characters, as the Statement does: a migration raises the check and `constituent_text()` to 400, `NEVER_MAX` is 400, and the API's add and edit read their limits from the model's constants.

## Guard

`apps/galaxy/src/constituents/constituent-limits.test.ts`: the model's limits, the newest migration's `constituent_text()` and table check, and the API's add and edit all take the same length; it fails on main's code.

## Mutation

mutation: no changed core file against origin/main (8795951f): nothing to mutate

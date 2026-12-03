# Bug 3477: the Product key card shows no Set key button

## Triage

- **Domain:** Product settings, the Product key and MCP server cards (`apps/galaxy/src/product-knowledge/settings/`, styled by `apps/galaxy/src/products/products.css`)
- **Risk:** medium — a workspace owner on a wide window sees no Set key under the key field, so cannot set the product's key nor turn its MCP server on; the button is drawn, but pushed to the far right edge of the card, which is the only workaround (Jev, 0.98)
- **Regression:** new bug — no evidence this ever worked: the card was born with it (#2785), on pages full width since #2515

## Reproduction

- **File:** `apps/galaxy/src/product-knowledge/settings/settings-actions.render.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected '' to match /margin-left:\s*0\s*(;|$)/`; in Chromium at 1440 px the Set key row started 1229 px right of the card's content edge (Copy row 859 px, Turn off row 1224 px), expected 0

## Fix

The Product key and MCP server cards put their buttons in a `links-actions` row, whose `margin-left: auto` right-aligns a form's actions in its flex row. As a direct item of a card's grid, that margin sent the row to the card's far right edge, leaving an empty gap under the key field. `.ask-card > .links-actions { margin-left: 0; }` in `products.css` starts a card's own row under what it acts on; rows inside forms and list rows keep their right alignment.

## Guard

The reproduction's CSS check runs in every CI test run: it fails when a card's own `links-actions` row loses its `margin-left: 0` rule while `.links-actions` keeps `margin-left: auto`. Its browser check (skipped where Chromium is not installed, as in CI's test job) measures each row's offset from the card's edge.

## Mutation

mutation: no changed core file against origin/main (53a9bd09): nothing to mutate

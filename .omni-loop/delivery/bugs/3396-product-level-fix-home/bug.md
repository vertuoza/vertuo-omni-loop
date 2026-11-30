# Bug 3396: a product holding a product-level fix shows "Couldn't load your products" on its home

## Triage

- **Domain:** products — the product home (`apps/galaxy/src/product-home`)
- **Risk:** high — every member of a product that holds a product-level bug or visual fix loses its home and its PRDs tab; the Knowledge tab still opens by its address, nothing else does (Jev, 0.72)
- **Regression:** yes — #2014 let a bug or visual fix belong to a product with no home repository, while the product home's read of fixes, written in #1367, still required one

## Reproduction

- **File:** `apps/galaxy/src/product-home/product-home.repository.test.ts`
- **Level:** unit
- **Red:** Error: product-home/product-home.repository: fix dossiers: the answer does not parse: [0].home_repo invalid_type (expected string)

## Fix

The product home read the product's bug and visual fixes with a schema that required a home repository, so one fix of the product itself (no repository, numbered by its product) made the whole read throw and the page show "Couldn't load your products". The schema now accepts no repository, a fix carries its repository or none, and its row on the page draws no repository chip when it has none, as a product roadmap already does.

## Guard

The reproduction: a unit test reading a product-level fix row, which fails on the default branch; and a render case that a fix with no repository draws no empty chip.

## Mutation

mutation: no changed core file against origin/main (ef7c6945): nothing to mutate

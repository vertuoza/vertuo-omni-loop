# Bug 3551: A question a mission's fleet waits on is invisible in the Inbox

## Triage

- **Domain:** Inbox — the waiting list's Outbox part (GET /api/waiting/outbox)
- **Risk:** high — every person of the workspace: the open outbox items of product PRDs (a mission's fleet's questions among them) never reach the Inbox, so a mission waits on a question nobody is shown; the only workaround is the PRD page's Outbox tab, which only someone who already knows the PRD can open.
- **Regression:** yes — #3152 (PRD omni-loop-22) turned `/ask/outbox`, which listed every open outbox item of the workspace's product PRDs, into a redirect to the Inbox's Outbox chip, which reads only the stored outboxes of repository PRDs the person opened.

## Reproduction

- **File:** `apps/galaxy/src/outbox-waiting/outbox.product-prds.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [] to deeply equal [ ObjectContaining{…}, …(1) ]`

## Fix

A product PRD keeps its outbox items on the server, has no repository PRD number, and in a mission is opened by the fleet's agent, so the waiting list's Outbox part never read them. The route now adds, after the repository PRDs' items, the open human-action and high items of every product PRD of the person's workspaces (read as the person, row-level security deciding which), each named by its product PRD id (`omni-loop-40`) in the Inbox row and the desktop alert.

## Guard

The reproduction, run by `pnpm test`: it fails as soon as a product PRD's open question stops reaching the waiting list. The three new reads are registered as boundaries, so `pnpm schemas:verify` checks their columns against the database.

## Mutation

Mutation: not set here — the changed files are outside the delivery core `pnpm mutation:changed` mutates.

## Still open

- A mission's fleet page has no Question tab listing the questions its missions wait on: a new tab with its own read, left to /omni:brainstorm.
- A product PRD's page is reachable only by its dossier's uuid: /prd/omni-loop-40 shows no PRD, and omni dossier link omni-loop-40 refuses a product PRD id.

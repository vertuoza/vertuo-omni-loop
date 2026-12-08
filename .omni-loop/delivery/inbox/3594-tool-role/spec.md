---
prd: 3594
title: A tool role for target repositories outside the product
blocked-by: none
spec: file
phase0: server
---

## Problem

A plan repository lists its targets in `plan.targets` (or, for a product, on the product's
Repositories tab), each with one of nine roles: `api`, `web`, `mobile`, `ui`, `library`, `infra`,
`plan`, `doc`, `monorepo` (PRD 2346). Every one of them names a part of the product.

Teams also keep repositories that are no part of the product but that its delivery depends on: a
pull-request review bot, a CI bot, a set of scripts the team builds or checks the product with. A
change in such a tool often asks for alignments in the product's repositories, so it belongs among the
targets. But no role fits it. Whoever runs `/omni:mega-invade` picks the nearest word (`library`,
`infra`), and every agent that later reads the target (`/omni:mega-brainstorm`, `/omni:ultra-yolo`,
the planning sub-sessions) takes the tool for a piece of the product: it writes its changes as product
features, and a product reader is told the tool is something the product ships.

The role is also the only thing a target says about itself. Nothing tells an agent what the repository
does, beyond its name.

## Solution

**A tenth role, `tool`.** `CANONICAL_ROLES` in `kit/lib/layers/layers.ts` gains
`tool: 'a tool the team builds or checks the product with (a review bot, a CI bot, scripts); outside the product: never shipped to its users'`,
`ROLE_LAYERS.tool` is `['cli', 'ci', 'job', 'event']`, and `ROLE_ALIASES` reads `tooling` as `tool`.
`isOutsideProduct(role)` answers `true` for `tool` alone: it is the one place the kit says which role
is not the product, and every reader asks it rather than comparing words.

**A description of every target.** `plan.targets[]` takes an optional `description`: one line, at most
200 characters, no line break. It is **required for a `tool` target**: the config refuses a `tool`
target without one, naming the target (`plan.targets[i].description: required for a tool target`).
`omni targets --json` carries `description` (`null` when unset) on every row; the printed table does
not change.

**The same on the Omni page.** A migration adds `product_repositories.description` (text, null, at most
200 characters, no line break, checked by the table), lets `product_repository_link()` accept `tool` and
take `p_description`, and refuses a `tool` link with no description (22023, hint `description`). The
function's old signature is dropped in the same migration, so there is never an overload. The
Repositories tab's link row lists `tool` in its Role select and gains a **Description** field; a member
who only reads sees the description after the repository's name. `GET /api/products/targets` returns
`description`, and `kit/lib/product/targets.ts` reads it into the target as the config would. The
import of a plan repository's `plan.targets` into a product carries `description` too.

**The skills say it.**

- `/omni:mega-invade`'s map asks, per target, its role among the ten canonical roles (in place of the
  `back-end`/`front-end` it still suggests) and a one-line description, proposed from the repository's
  GitHub description, else the first sentence of its README, so a person only says yes. For a `tool`
  target, the knowledge question proposes `none`, saying "a tool's knowledge stays out of the
  product's". Step 4 writes `description` with the target.
- `/omni:mega-brainstorm` prints the description in its survey table, writes it in each planning
  sub-session's brief beside the role, and adds one rule: a `tool` target is outside the product: a
  change there is written for the team that uses the tool, never as a product feature, and the
  alignments it asks for in the product's repositories are ordinary slices there.

**The guide.** The roles table of `docs/guide/knowledge.md` lists ten roles, `tool` with its line.
`docs/guide/several-repositories.md` documents `description` beside `readOnly` and `consumes`, and its
examples use canonical roles in place of `back-end`, `front-end` and `legacy`.

## Conventions

| repo | layer | name | source |
|---|---|---|---|
| vertuoza/vertuo-omni-loop | cli | `tool` (role word) | no written convention: follows `kit/lib/layers/layers.ts:20` (`CANONICAL_ROLES`, one lower-case word) |
| vertuoza/vertuo-omni-loop | cli | `tooling` (alias) | no written convention: follows `kit/lib/layers/layers.ts:54` (`ROLE_ALIASES`) |
| vertuoza/vertuo-omni-loop | cli | `isOutsideProduct` | no written convention: follows `kit/lib/layers/layers.ts:64` (`isRole`, `isLayer`) |
| vertuoza/vertuo-omni-loop | cli | `plan.targets[].description` | no written convention: follows `kit/lib/config.ts:163` (`readOnly`, `consumes`: camelCase keys of a target) |
| vertuoza/vertuo-omni-loop | db | `product_repositories.description`, `p_description` | no written convention: follows `supabase/migrations/20261224090000_canonical_roles.sql` (`p_read_only`, snake_case column and `p_` parameter) |
| vertuoza/vertuo-omni-loop | db | `<version>_target_tool_role.sql` | conventions › A new migration takes the next free version |
| vertuoza/vertuo-omni-loop | ui | `Description` (field label) | no written convention: follows `apps/galaxy/src/product-repositories/LinksSection.tsx:56` (`Role`, `Knowledge`) |

## Decisions

- **One role, not a flag.** A boolean "outside the product" beside the nine roles was weighed and set
  aside: a tool is a kind of repository, and one word keeps one place (the role) answering what a
  repository is for. Several new roles (`service`, `data`, `test`) were set aside too: nothing asks for
  them yet.
- **The description is required for `tool` only.** For the other roles it helps and stays optional, so
  no existing config or link breaks. A `tool` target is new, so requiring it breaks nothing.
- **The description lives in both homes** (`plan.targets` and the Repositories tab), so a plan
  repository and a product say the same thing.
- **A tool's knowledge** is proposed `none` by `/omni:mega-invade`; a person may still answer `import`.
- **The printed `omni targets` table keeps its columns**: a description is too long for a column, and
  the agents read `--json`.
- **The voice** (round `design`): B-E DEv objected that a hand-written field at every invade is fluff
  that stays empty (persona:B-E DEv). The design already proposes each description from the
  repository's own GitHub description and requires it only for a `tool`; the person approved without
  further change (settled: `none`).
- **No proof video** (the person said no).

## User stories

- As the person who runs a plan repository, I add our review bot as a target with the role `tool` and a
  line saying what it does, and `omni targets` reads it `ok`.
- As that person, `/omni:mega-invade` proposes the bot's description from its GitHub description, and
  proposes `none` for its knowledge, so I only confirm.
- As a product owner, I set a repository's role to `tool` and write its description on the Repositories
  tab, and the plan repository reading the product gets both.
- As an agent planning across targets, I read that a `tool` target is outside the product and write its
  change for the team that uses it, while the alignments it needs land as ordinary slices in the
  product's repositories.

## Scope

In:

- `kit/lib/layers/layers.ts`: the role, its layers, its alias, `isOutsideProduct`.
- `kit/lib/config.ts`: `description` on a target, required for `tool`.
- `kit/lib/plan-repo/targets.ts`, `kit/lib/plan-repo/target-list.ts`, `kit/bin/commands/targets.ts`:
  `description` on each row of `--json`.
- `kit/lib/product/targets.ts`: `description` read from the server and kept in the local copy.
- A new migration under `supabase/migrations/`, `supabase/checks/product_repositories.sql`,
  `supabase/database.types.ts` (generated).
- `apps/galaxy/src/product-repositories/`: the contracts, the repository, the service, the targets
  route's reply, `LinksSection.tsx`, and the SQL guard test (which now reads the new migration).
- `kit/plugin/skills/mega-invade/SKILL.md`, `kit/plugin/skills/mega-brainstorm/SKILL.md`.
- `docs/guide/knowledge.md`, `docs/guide/several-repositories.md`.
- `kit/dist/` rebuilt once, after the wave (generated files).

Out:

- Any behaviour other than words that differs by role: the role stays guidance, as today, save
  `isOutsideProduct` for the skills' rule.
- Other new roles, and a description for the plan repository itself.
- Rewriting any existing config or link: they gain `tool` and `description` only when a person sets
  them.

## Test seams

Following `omni kb show testing`: vitest, behaviour through the public seams, no network.

- `kit/lib/layers/layers.test.ts`: `tool` is a role, `tooling` reads `tool`, `isOutsideProduct` is true
  for `tool` alone, the role list says ten.
- `kit/lib/config.test.ts`: a target's `description` parses; a `tool` target without one, or one with a
  line break or over 200 characters, is refused naming the key.
- `kit/lib/plan-repo/targets.test.ts` and `kit/bin/commands/targets.test.ts`: `--json` rows carry
  `description`; the printed table is unchanged; a `tool` row is `ok`.
- `kit/lib/product/targets.test.ts`: a reply with `description` fills the target and the local copy; a
  reply without it reads `null`.
- `apps/galaxy/src/product-repositories/canonical-roles-sql.test.ts` (or its successor beside the new
  migration): the SQL lists the ten roles, the description check and the dropped old signature.
- `supabase/checks/product_repositories.sql`: a `tool` link with a description is saved, one without is
  refused with hint `description`, a description with a line break is refused.
- `apps/galaxy/src/product-repositories/repositories-tab.render.test.ts`: the Role select offers
  `tool`, the Description field saves, a reader sees the description.
- The skills are prose: `kit/test/` guards that already read them keep passing.

## Risks

Merging publishes a kit release (the `omni` CLI, the mega-invade and mega-brainstorm skills), a database migration and a galaxy deploy. Rollback: revert the feature PR, and a
follow-up migration that restores `product_repository_link()`'s nine-role body and drops the
`description` column. A link already saved as `tool` then reads flagged ("not a role") until an owner
picks another role, as a non-canonical role does today.

- **Older kits.** A kit before this release reads a `tool` target as `drifted (role tool is not a
  role)`, and refuses a config whose target has `description` (the target schema is strict). Update
  the plan repository's kit before writing either; `/omni:mega-invade` runs on the repository's own
  kit, which is the new one once updated.
- **Deploy order.** The migration ships before galaxy reads the column, and galaxy before the kit
  expects `description` in the reply; the kit reads a reply without it as `null`, so either order of
  kit and galaxy is safe.
- **The function's signature changes.** The old `product_repository_link` is dropped in the same
  migration; galaxy's call names its parameters, so a galaxy deploy behind the migration still works
  (`p_description` has a default).
- **Never#11.** No fixture, test or doc names a real tool or repository of the workspace: examples are
  fictional (`acme/review-bot`).

The Legal entries: L-GDPR-1 (only members read a workspace's personal data): a description is a line
about a repository, read through the same member-only function and route as the role. L-AIACT-1
(content an agent makes says so): a description `/omni:mega-invade` proposes lands in a signed
docs-only pull request a person merges. No other entry is touched.

The locked laws:

- BR-PRODUCT-63: an agent link reads only repositories in its own workspace. If broken, an agent could
  read another team's private work. The targets route still reads only the caller's product's links in
  its workspace. Changing it needs @pierrederval or @dervalp to approve the pull request on GitHub.
- N-PRODUCT-15: only a person merges into the main branch. If broken, unreviewed work reaches every
  user. `/omni:mega-invade` still ends with a pull request a person merges. Changing it needs
  @pierrederval or @dervalp to approve the pull request on GitHub.
- BR-PRODUCT-28, BR-PRODUCT-29, BR-PRODUCT-39, BR-PRODUCT-12, BR-PRODUCT-59, BR-PRODUCT-64,
  N-PRODUCT-16: if broken, a stranger could join or read a workspace, a session could leak, an answer
  could change, the AI key could be copied, a departed maker's agent could still read, or the ledger
  could be rewritten. No membership, ask session, answer, AI key, agent link or ledger row is read or
  written. Changing any of them needs @pierrederval or @dervalp to approve the pull request on GitHub.

The business laws: none touched.

## Acceptance criteria

### AC-1 · test

```gherkin
Scenario: tool is a role outside the product
  Given the kit's canonical roles
  When a reader asks whether tool is a role and whether it is outside the product
  Then tool is a role, tooling reads as tool, and isOutsideProduct is true for tool and false for the nine others
```

### AC-2 · test

```gherkin
Scenario: a tool target needs its description
  Given a config whose plan.targets holds acme/review-bot with role tool and no description
  When the config is read
  Then it is refused with "plan.targets[0].description: required for a tool target"
```

### AC-3 · test

```gherkin
Scenario: a description is one short line
  Given a target whose description holds a line break, or runs past 200 characters
  When the config is read
  Then it is refused, naming plan.targets[0].description
```

### AC-4 · test

```gherkin
Scenario: omni targets carries the description
  Given a plan repository whose targets are acme/shop-api (api, no description) and acme/review-bot (tool, "Reviews pull requests with AI")
  When omni targets --json runs
  Then each row carries its description, null for acme/shop-api, and acme/review-bot reads ok
  And the printed table has the same columns as before
```

### AC-5 · test

```gherkin
Scenario: a product's targets carry the description
  Given the targets route answers a link with role tool and a description
  When the kit reads the product's targets
  Then the target holds that role and description, and the local copy keeps them
  And a reply without description reads it as null
```

### AC-6 · test

```gherkin
Scenario: the database takes tool with its description
  Given a product an owner edits
  When the owner links a repository as tool with a description, then as tool with none
  Then the first is saved with its description, and the second is refused with hint description
```

### AC-7 · test

```gherkin
Scenario: the Repositories tab sets the role and the description
  Given an owner on a product's Repositories tab
  When they pick tool in a link's Role select, write its Description and save
  Then the link is sent with role tool and that description, and a reader sees the description beside the repository
```

### AC-8 · test

```gherkin
Scenario: the guide lists ten roles
  Given the guide's knowledge page
  When its roles table is read against the kit's canonical roles
  Then it lists the same ten words, tool among them, with the same definitions
```

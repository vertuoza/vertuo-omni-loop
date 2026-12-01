# Bug 3465: three small fleet snags seen on mission #3319

## Triage

- **Domain:** the kit's outbox (answers, items) and the sub-session lead (`omni session wave`)
- **Risk:** medium — a fleet on a runner loses rounds: a committee's stated verdict is refused, a rebuild asks again what was already answered, and no sub-session opens; a person can work around each by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/outbox/server-verbs.test.ts`
- **Level:** unit
- **Also:** `kit/lib/sub-session/lead-command.test.ts`, its test named "bug #3465" (the runner clone)
- **Red:** `× bug #3465: reads a "Verdict:" that ends a prose answer, and an undetermined one names no --verdict it does not take` · `× bug #3465: shows a rebuild what its slice already asked, open or settled, with the answer, so it does not ask again` · `× bug #3465: on a runner, opens each sub-session in the clone /omni:ultra-yolo made for the job, targets/job-<id>/<name>`

## Fix

A "Verdict: agreed|drifted" now counts when it ends a line, its own or the answer's last sentence, so the one-line prose `omni answers post` sends is read; the undetermined message names only what every door reads, and `omni settle` alone adds its `--verdict`. A new `omni item asked --prd <p> --slice <s>` lists what a slice already asked, open or settled, with the answer (the kit now reads a settlement's answer back from the Omni page), and `/omni:do-work` runs it before raising, so a rebuild follows the answer instead of asking again. `omni session wave` and `omni session plan` look for a target's clone at `targets/job-<id>/<name>` on a runner, where `/omni:ultra-yolo` puts it, and the wave writes its result even when no sub-session opened.

## Guard

The three reproduction tests stay in the suite: each fails on the code before this fix.

## Mutation

not run — stopped at 350/693 mutants of server-store.ts and settle.ts (4 survived, 43 timed out) after 70 minutes on a loaded machine, about two more hours to go; the nightly mutation workflow covers them

## Still open

- A drifted answer that drops a slice or changes the plan should send a mission to a rework or a plan change, not to another build of the same plan; deciding that flow is a design question.

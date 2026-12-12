# Bug 3635: a bug fix parked for CI can end with no proof at all

## Triage

- **Domain:** the kit's `/omni:bug-fix` skill: **Park `green`** (step 12, level B), level C and **Resuming after a park**
- **Risk:** medium — a bug fix a runner parks for CI can stay a draft with no proof at all, though the job saw its red and its green; a person can still read CI on the pull request or run the fix again in a terminal, and no data is harmed
- **Regression:** yes — #3483 (PRD 3480): before it, a runner's level B waited up to 30 minutes in the same job and then fell to level C on the machine that held `red.txt` and `green.txt`; **Park `green`** ends that job before level C

## Reproduction

- **File:** `kit/test/bug-fix-parks.test.ts`
- **Level:** unit
- **Red:** FAIL kit/test/bug-fix-parks.test.ts > a bug fix parked for CI always carries a proof (#3635) > proves at level C before the park green, and parks only then

## Fix

**Park `green`** ended its job as soon as `omni bug ci --once` exited 3, before level C, and its continuation, a new job, held neither `red.txt` nor `green.txt`: it fell to level D, or never ran, and the pull request stayed a draft with no proof. The job now proves at level C before it parks (**Level C before a park**), the pull request a draft and nothing pushed to the branch; after `wait green` the continuation upgrades to B's GIF or keeps the level C proof with B's reason in the status comment (**Keep or upgrade, never degrade**); and a continuation without the files runs the reproduction at the reproduction commit and at the head before it concludes `red not proven here` (**The files again**). `omni bug` already accepts the parked body, so no kit code changed beyond the rebuilt bundle, which carries the skills.

## Guard

The reproduction is the guard: the `#3635` block of `kit/test/bug-fix-parks.test.ts` fails on main's skill and passes on the fix branch whenever **Park `green`** parks before level C, the parked pull request may leave draft, the continuation loses **Keep or upgrade, never degrade** or **The files again**, or the parked body's `CI (level B)` line stops passing `omni bug`'s proof check (`proofFaults`, run on a body built from the skill's own line).

## Mutation

mutation: no changed core file against origin/main (930353cb): nothing to mutate

## Still open

- A park whose continuation ended blocked (its omni runner ci could not reach the Omni app) is never continued again: runner_jobs.continues is unique, and apps/galaxy/src/runners/continue-ci.ts never queues a second continuation for it.

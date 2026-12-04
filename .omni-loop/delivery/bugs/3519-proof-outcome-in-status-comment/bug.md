# Bug 3519: a failed proof level is recorded only in the PR body, and the bug-fix draft opens without its status comment and in-progress label

## Triage

- **Domain:** the kit's `/omni:bug-fix` and `/omni:pr` skills (the proof ladder, the draft's status comment and label)
- **Risk:** medium — a fix PR whose body is rewritten loses why its proof failed, and a draft with no status comment or label looks abandoned; a reviewer can still read CI, and no data is harmed (Jev, 0.99)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/bug-fix-proof.test.ts`
- **Level:** unit
- **Red:** FAIL kit/test/bug-fix-proof.test.ts > a bug fix's proof outcome and its ownership marks outlive a rewrite of the body (#3519) > step 7 opens the draft with labels.inProgress and the status comment, from the moment it is opened

## Fix

Step 12 wrote each proof level's outcome only into the body's `## Proof` section, which a later rewrite of the body drops, and step 7 opened the draft through `/omni:pr` without saying the label and the status comment come with it. Step 7 now opens the draft with `omni:in-progress` and the status comment (`- proof: pending`), and step 12 rewrites the status comment's new `- proof:` line after each level of the ladder (reached, or its reason). `/omni:pr`'s status comment template documents the line. No kit code changed beyond the rebuilt bundle, which carries the skills.

## Guard

The reproduction is the guard: the `#3519` block of `kit/test/bug-fix-proof.test.ts` fails on main's skills and passes on the fix branch, whenever step 7 loses the label and the status comment, step 12 loses the `- proof:` line, or `/omni:pr`'s template loses it. `omni bug` reads only the body, so it cannot check the comment: Guard on that side is none, the status comment is not part of the body it reads.

## Mutation

Mutation: no changed core file: nothing to mutate

## Still open

- none

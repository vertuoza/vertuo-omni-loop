# Bug 3449: /omni:bug-fix pushes a reproduction the preflight refuses, then reruns a two-minute lint to read its output

## Triage

- **Domain:** the kit's `/omni:bug-fix` skill (`kit/plugin/skills/bug-fix/SKILL.md`, steps 7 and 8)
- **Risk:** medium — a bug fix run on a runner commits and pushes a reproduction the preflight has not seen, then reruns a slow preflight to read its own output: the fix still ends right, at the cost of time and a reproduction commit the final pull request no longer holds, proven again by hand (Jev, 0.69)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/test/bug-fix-proof.test.ts`
- **Level:** unit
- **Red:** FAIL kit/test/bug-fix-proof.test.ts > the preflight sees the reproduction before its commit, and its output is read from a file (#3449) > step 7 runs the formatter and commands.preflight on the reproduction before its commit, and again after any amend

## Fix

Step 7 ran nothing of the preflight on the reproduction: it was committed, pushed and the draft opened on it, and `commands.preflight` first ran at step 8, after the fix, where it could refuse the test the draft's red was proven on. Step 7 now runs the formatter and `commands.preflight` on the reproduction before its commit and again after any amend; a failure that is not about the reproduction's files (a `.env` another app needs, a red test elsewhere) never blocks it, and the PR's **Verified** section names the command run instead. Every preflight run writes its whole output once to `preflight-<k>.txt` in the run folder and is read there, run again only after a change (steps 7, 8 and 9).

## Guard

The reproduction is the guard: the `#3449` block of `kit/test/bug-fix-proof.test.ts` fails on main's skill and passes on the fix branch, whenever step 7 loses the preflight on the reproduction, its exemption for failures elsewhere, the **Verified** line, or the preflight's output file.

## Mutation

mutation: no changed core file against origin/main (44fe34ec): nothing to mutate

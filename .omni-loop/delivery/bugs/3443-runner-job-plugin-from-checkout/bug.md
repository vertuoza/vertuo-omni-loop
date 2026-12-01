# Bug 3443: a runner job runs the installed omni plugin's skills, not the skills of the commit it checked out

## Triage

- **Domain:** runner: the job's Claude run (`kit/lib/runner/agents/claude.ts`) and the plugin check before a job (`kit/lib/runner/plugin.ts`)
- **Risk:** medium — runner jobs of this repository run skill text older than the commit they checked out, so a mission step only a newer skill knows stalls on a person; workaround: restart the runner by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/runner/agents/claude.plugin.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ 'stream-json', '--verbose' ] to deeply equal [ '--plugin-dir', …(1) ]` (a job whose checkout carries the omni plugin v0.0.752 ran with no `--plugin-dir`, so on the installed v0.0.745)

## Fix

The runner's Claude jobs loaded the Omni plugin installed for the runner's user, which on the box comes from the runner's own kit checkout and moves only when the runner restarts; for this repository's shim bin the check before a job compared that plugin with the runner's own omni, never with the job's checkout. A job whose worktree carries the Omni plugin itself (`kit/plugin`, the kit's own repository) now runs and resumes with it through `--plugin-dir`, which replaces the installed plugin of the same name for that session, and the check before the job skips the installed plugin and names the checkout's version on the log's first line. Every other repository keeps the installed plugin and its version check as before.

## Guard

The three cases in `kit/lib/runner/agents/claude.plugin.test.ts` (a run and a resume of a checkout carrying the plugin load it; a repository without it, or with another plugin there, does not) and the `before a job` case in `kit/lib/runner/plugin.test.ts` (no `claude plugin` call, the checkout's version named).

## Mutation

mutation: no changed core file against origin/main (1c5f9585): nothing to mutate

## Still open

- Other repositories' jobs still run the plugin installed from the runner's own kit checkout, which moves only when the runner restarts, so a repository that pins a newer omni fails its job ("already at the latest version") until someone pulls the box's kit checkout and restarts the runner.

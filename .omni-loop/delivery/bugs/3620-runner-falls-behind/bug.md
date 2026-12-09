# Bug 3620: a hosted runner fails jobs when its kit or plugin falls behind the repositories' omni

## Triage

- **Domain:** runner — the plugin check before a job (`kit/lib/runner/plugin.ts`), the claude adapter's `--plugin-dir` (`kit/lib/runner/agents/claude.ts`) and the runner's loop (`kit/lib/runner/runner.ts`)
- **Risk:** high — on a hosted runner every job of a repository bumped to a newer omni fails before Claude starts until a person updates the box by hand, and updating it mid-job ends that job `runner lost`; no workaround from the Omni page
- **Regression:** no — the plugin check (PRD 2100, s4) always relied on `claude plugin update`, which a marketplace added from a local checkout of the kit never moves; the box was set up that way from the start

## Reproduction

- **File:** `kit/lib/runner/runner.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected [ …, '--log', …, '--exit', … ] to deeply equal [ '--plugin-dir', … ]` (a job whose repository pins an omni the runner has the plugin of starts its session with no `--plugin-dir`, so it runs whatever plugin is installed)

## Fix

A runner started from a clone of the kit now runs each job on the plugin of the omni its repository pins: `kit/plugin` at the clone's tag `v<pinned>`, extracted once per version into `~/.cache/omni/plugins` (fetching the tags when one is missing) and passed to the job as `--plugin-dir`, for its start and every resume (`kit-checkout.ts`). A tag that cannot be had falls back on the installed plugin and today's check, the job's first log line saying why. The kit's own repository keeps the plugin its checkout carries (bug #3443). With `--exit-for-update`, the runner also fetches its clone's `origin/main` at start and every hour; once it carries a newer release, it takes no more jobs, lets the running ones end while its health reports go on (the page shows `updating to omni v<x>`), and exits 75 for the script that started it to pull, install and start it again. A clone with local changes or commits of its own holds the update back with one line. The Codex and OpenCode instances keep their skills as before: their skills folder is one per instance, shared by its concurrent jobs, so one version per job would need a home per job.

## Guard

`kit/lib/runner/kit-checkout.test.ts` runs the extraction and the release check on a real git clone (the tag of an older version, the reuse with no git call, a missing tag fetched once, a tag that does not exist, a held-back pull), and `kit/lib/runner/runner.test.ts` › the update drains a runner with a running job: the job ends done, no `next` opens after, health reports go on, and the exit code is 75.

## Mutation

mutation: no changed core file against origin/main (8e385c11): nothing to mutate

---
title: Runners
description: Send work from the Omni page to a machine that runs it with no one at a terminal — how to use a runner, set up a new one on a Unix server, and connect it.
---

A **runner** is a machine that runs the loop for your team while nobody sits at it. Anyone in the
workspace presses **Send to terminal** beside a line such as `/omni:yolo 42` on the Omni page; a
runner picks it up, runs it in Claude Code, and opens the pull request as it would on your laptop.
The page shows each job live, with its log and its pull request.

A runner opens no port. It asks the Omni page for work, so it runs behind any firewall: a server, a
spare machine in the office, or your own laptop while it is on.

This page has three parts: using a runner someone already set up, setting up a new one on a Unix
server, and connecting it to your workspace.

## Use a runner

### Send a job

1. On the Omni page, open the PRD, the pull request or the concept you want worked on.
2. Beside the button that copies a line (**Build it** on a PRD's page, the copy buttons of the PR
   care, User voice and Pitch panes, and of a concept's page), press **Send to terminal**. It shows
   only when the workspace has a runner you may send to.
3. Pick where it runs: **Any runner**, a fleet, or one runner by name with its state. Press
   **Send**.
4. The button reads `Queued for <target>`, with a link to the job on the Runners page.

A runner takes only these lines: `/omni:yolo`, `/omni:yolo-fix`, `/omni:pr-care`, `/omni:do-work`,
`/omni:wave`, `/omni:bug-fix`, `/omni:mega-bug-fix`, `/omni:visual-fix`, `/omni:plan`, `/omni:pitch`,
`/omni:prove`, `/omni:retro-apply`, `/omni:rewind`, `/omni:knowledge-add`, `/omni:rewind-apply`,
`/omni:ultra-yolo`, `/omni:ultra-wave`, `/omni:ultra-yolo-fix`, `/omni:review`, `/omni:committee`,
`/omni:brainstorm`, `/omni:roadmap`, `/omni:mega-brainstorm`, `/omni:mega-roadmap`, `/omni:repair`, `/omni:qa`, `/omni:mission-retro` and `/omni:mission`. The PM's four (`/omni:brainstorm`, `/omni:roadmap`,
`/omni:mega-brainstorm`, `/omni:mega-roadmap`) run only when a mission at Works alone sends them, and
`/omni:repair` only when a mission sends it to repair a failed step or a stuck mission, `/omni:mission-retro` only when a mission sends it at a milestone, `/omni:mission` only as `--request <id>` from the New mission box; you cannot send them from here. Run them in your own terminal, where they ask you their questions.

**Child jobs.** With sub-sessions on ([Several repositories](/docs/several-repositories)), an
`/omni:ultra-yolo` job is a lead: each wave it sends one child job per target repository, the line
`/omni:ultra-wave <prd> --only <owner/repo> --cap <k>` on that repository (`--only` and `--cap` are
taken on `/omni:ultra-wave` alone). A free slot takes a child job before any other queued job; one no
slot takes within 10 minutes is cancelled, and the lead builds that repository's part itself.
Stopping the lead stops its children, and a mission counts only the lead's job. From a terminal,
`omni runner send '<line>' --parent <job> --repo <owner/repo>` queues such a child.

A runner also takes `/omni:tech-review`, for a mission's Architect only, as `/omni:tech-review <key>-<n> --mission <m>`: the Architect's review of a product PRD's plan, sent by a mission at Works alone. You cannot send it from here either.

### Follow it on the Runners page

The Runners page, under Dashboard in the sidebar (`/app/runners`), lists:

- **Runners:** each one's state (Online, Busy, or Offline with when it was last seen), its fleet,
  its slots in use, its repositories and its kit version. A workspace owner gives a runner to a
  fleet here.
- **Jobs:** queued and running first, then the last 50 that ended. Each shows its line, who sent it,
  where it went and its status: Queued, Running, Done with its pull request, Failed with its reason
  (`runner lost`, `timeout` or an exit code), Cancelled, or **Need human** when it stopped to ask
  you something. A job keeps the tokens it spent, shown on its row as `· 41k tokens`, or
  `tokens unknown` when its agent reported none.

A mission hands a PRD's feature pull request to the Reviewer before it goes ready: it sends
`/omni:review <n>` to a runner as a job of its own. Two endings belong to the Reviewer, and both read
**Done** on the page: `review`, a build or a fix left the pull request a draft for the Reviewer, and
`changes`, the Reviewer asked for changes, which the next fix settles.

Press **Terminal** on a job, or on a busy runner, to read what the job is doing, line by line, as it
happens: each step Claude takes, each command and its result. It is read-only: you watch, you do
not type.

A job that stays **Queued** with the reason `Design system unreachable on <runner>` waits for a
repository whose design system the runner cannot reach: the runner checks it before it takes any job
of that repository, and the job goes by itself once the check is green. What the runner needs, and
the line that reproduces the check, are on [Plug in your design system](/docs/design-system).

**Cancel** stops a queued or running job within a few seconds. **Send again** queues a failed or
cancelled job once more: a job never runs again by itself.

### Answer a job that needs a human

A `/omni:bug-fix` job that reaches a decision only a person can take stops and asks. Its status
reads **Need human**, in the plasma colour and filled so it stands out, and its row has a **Need
human** button. The comment it leaves on the issue ends with a link that opens the same panel.

1. Press **Need human**, or follow the link from the issue. A panel opens over the right of the
   page (over the whole page on a phone). Its header reads `Need human · <repo> · #<issue>`, and the
   issue number links the issue on GitHub.
2. Read the short note on why the job stopped, then answer each question: pick one option, or
   several when the question says **Pick any that apply**, or write your own answer of up to 2,000
   characters.
3. Press **Send answers**. It stays off until every question has an answer. The panel closes, and a
   new job shows on the board, queued, to the same runner or fleet: it carries on from your answers
   instead of starting over. The first job reads **Done** from then on.

If nobody should answer, press **Dismiss**: the questions close, no job is queued, and the job reads
**Done**. Escape, the close button, or a click on the dimmed page closes the panel without doing
either, and the focus goes back to the button.

Anyone in the workspace may answer or dismiss, and the first to do so wins. Open a closed question
later and the panel reads **Already answered by @<login>** or **Dismissed by @<login>**, with
neither button, and nothing is queued. If Omni refuses the new job (for instance because the runner
it went to is no longer yours to send to), the panel says why in the service's own words and
nothing is stored: fix the cause, or answer again.

A job that asked and then failed or was cancelled shows no **Need human** button: there is nothing
left to resume.

### When a bug fix has no proof

A `/omni:bug-fix` job that says it opened its pull request is checked with `omni bug <n>` before it
ends. When the check refuses the pull request, because the agent stopped before it made the proof,
the runner resumes the same session once with the lines the check refused, and the job's log says so.
The agent then finishes the proof, or parks until CI has run. When the check still refuses the pull
request after that, the job reads **Blocked** with those lines, and the pull request stays a draft.

### When a bug fix stops mid-way

A `/omni:mega-bug-fix` job on an issue can stop before its fix is done: a target still red after
`limits.attempts` full preflights, its PR left a draft labelled `omni:needs-fix`, or a target it
could not reach. Its hand-off then ends on the line that resumes it, `/omni:mega-bug-fix #<n>`, and
the job reads **Stopped mid-way**, in red, with **Resume**. Resume sends the job's line again. The new
run never starts over: it keeps the triage and the fix plan, picks each stuck target up on its pushed
branch with a fresh `limits.attempts`, marks its PR ready once green, then opens the record PR.
A fix that ended, or stopped for a person to decide, reads **Done** as before.

### When a repair runs

A `/omni:repair` job is sent by a mission, never by hand, when one of its PRDs' steps fails. It
reads why the step failed, writes the cause down, and takes one way by its class: a bug fix into the
mission branch, a retry, a question for a person, or an Omni Loop bug report ([Missions › When a
step fails](/docs/missions#when-a-step-fails)). Its row on the Runners page reads like any other job.

An Omni Loop bug report is filed only for a failure caused by Omni Loop itself. It is one issue
labelled `bug` on the Omni Loop repository, signed as the Omni App, and one issue per cause: a repeat
of the same cause adds a `+1` comment with the kit version instead of a second issue. The report holds
the kit version, the command or skill, the error's class and its message, and the cause's fingerprint.
Every path, repository name, login, email, URL and token-shaped string is removed from the message
first. A report that still holds one of them after that is refused, and nothing is filed. A report
never holds a log, a line of code, a customer's record or a secret.

### When a job dies holding claims

A job that builds a PRD claims each slice with a draft sub-PR labelled `omni:in-progress`, whose
status comment names the job (`- job: <id> · runner <name>`). When the job ends, whatever the
reason (done, failed, timeout, cancelled, or its runner lost), the runner releases the claims it
still holds, a sub-PR already marked ready but not merged yet among them:

- each of those sub-PRs loses `omni:in-progress` and gains `omni:released`;
- each gets a comment naming the job, its runner and why it ended;
- the job's row on the Runners page says so under its status, in red: **Released #1908, #1909**,
  each number linking its sub-PR. A release that failed reads **Could not release this job's
  claims:** and why.

A sub-PR claimed by another job, or by no job, is never touched. The next run of the same line takes
a released claim over at once: send the line again and it carries on from those branches.

The pull requests a job opens say who sent it: `Sent from the Omni app by @<login> on runner <name>`.
Every job a runner runs signs as the Omni GitHub App's bot, `<slug>[bot]`, or, for a job of an API key
that holds a GitHub App, as that App's bot. A job never writes as the machine's GitHub login, so that person is
not shown as the author of work someone else sent. The Claude account stays the runner's user's.

### What a job writes as

A job sent by an [API key](/docs/api) opens pull requests that read
`Sent through the Omni API by API key <name> on runner <name>`, with no login in them. Its identity is
the bot of the key's own GitHub App when the key holds one ([Run as your own GitHub App](/docs/api#run-as-your-own-github-app)),
and the Omni App's bot when it holds none. A job sent from the Omni page is always the Omni App's. The
job never uses the runner's GitHub account:

- **Who writes:** the job's git author and committer are that app's bot, `<slug>[bot]`, and so is
  everything it writes on GitHub: the issue, its comments and labels, the branch, the pull request.
- **Git:** every remote operation goes over HTTPS with the app's token, even in a checkout cloned over
  SSH, so the machine's SSH key is never used.
- **`gh`:** the job's `gh` runs the machine's `gh` with the app's token, and the job has a `gh`
  sign-in of its own, as the app (`GH_CONFIG_DIR`). So even when the job's shell is a login shell that
  puts the machine's `gh` first again (on a Mac, `path_helper` and `brew shellenv` do), that `gh` opens
  the pull request as the app. The machine's `gh auth login` is never read for it, not even by the
  kit's own commands.
- **The token:** git reads it through `omni runner github-token`, which prints the current token
  inside a job of this runner and nowhere else, and `gh` from the job's own sign-in, kept beside the
  job's log (`~/logs/job-<id>.gh`, readable by the runner's user alone). The runner keeps it current,
  rewrites that sign-in with every fresh token, removes it when the job ends, and replaces the token
  with `***` in every line, log tail and report it sends to Omni.
- **The release:** when the job ends, the runner releases its claims, label and comments, as the app
  too. A job that had no token left to release with is released by no one, never as the machine's
  account: its claims become takeable after 240 quiet minutes.

The Claude account stays the runner's user's, and the machine needs no GitHub sign-in for any job.

**Which runner takes it.** A runner says when it registers whether it can run a job as a GitHub App,
and Omni hands a job only to one that can. A runner on an older kit never says so, so it never takes
a job and never runs one as its own account: the job waits in the queue, as a job with no free runner
does, and the Runners page says `Update the runner's kit` when only such runners could take it. Update
the runner to let it ([Look after it](#4-look-after-it)).

**When it cannot.** A job whose token cannot be made, or kept current until the job ends, ends Failed
with a reason that starts `github app:`. A runner never falls back to its own account.

## Set up a new runner

These steps assume a Linux or macOS machine you reach over SSH, set aside for this. Give it its own
user, and keep production credentials, production databases and customer data off it: a job runs
Claude Code with no one to approve its commands.

### 1. What the machine needs

- **Node 22.18 or later** and **pnpm** (any pnpm 10 or later: it hands off to the version each
  repository pins).
- **git**, **tmux** and the **GitHub CLI** (`gh`).
- **Claude Code** (`claude`), installed for the runner's user.

Check them:

```bash terminal
node --version && pnpm --version && git --version && tmux -V && gh --version && claude --version
```

### 2. Sign in to GitHub

As the runner's user, sign the GitHub CLI in, and answer yes when it offers to sign git in with the
same account:

```bash terminal
gh auth login
```

Jobs never push branches or open pull requests as this account: every job signs as a GitHub App's
bot ([above](#what-a-job-writes-as)). Sign in anyway if you use `gh` yourself on this machine.
Keep `GH_TOKEN` and `GITHUB_TOKEN` out of the runner user's shell profile (`~/.zprofile`,
`~/.bash_profile`): `gh` reads them before any sign-in, and a job's login shell would hand them to it.

### 3. Sign in to Claude

A server has no browser to keep Claude signed in, so make a long-lived token:

```bash terminal
claude setup-token
```

It prints a link to open on any computer, then a token starting with `sk-ant-oat01-`. Keep it in a
file only the runner's user reads:

```bash terminal
mkdir -p ~/.config && umask 077
printf '%s\n' '<the token>' > ~/.config/claude-oauth-token
```

The jobs use your Claude plan's limits. When the plan's weekly limit is reached, every job fails
with Claude's own message until it resets.

### 4. Clone the repositories

Clone each repository the runner may work on, side by side, under one folder:

```bash terminal
mkdir -p ~/runner-repos && cd ~/runner-repos
git clone https://github.com/<owner>/<repo>.git
```

Each one must run the loop (a `.omni-loop/` folder at its root) and belong to your workspace. The
runner knows each by its `origin`, and runs each job in a fresh worktree of it, so leave these
checkouts on their default branch and never work in them by hand.

### Accounts and turnover

A runner can hold more than one account. When the account a job runs on runs out of tokens, the job
turns over to the next ready account in the same worktree, with a handoff note, and carries on. A
runner with no accounts file runs one Claude account.

The accounts are listed in `~/.config/omni/accounts.yml`, on the runner's machine. The order of the
file is the order the runner tries them in. Each account has an `id`, and either an `instance`
(a T3 Code provider instance, signed in in T3) or an `agent: claude` with its `secret`. Read the
file on the machine only: never put it in a repository.

- **`takes`** limits an account to the skills it may run or take over (`pr-care`, `plan`,
  `bug-fix`, and the others the runner lists). No `takes` means any skill.
- **Codex and OpenCode** accounts are signed in inside their own instance, the way Claude is. The
  runner writes the Omni skills into the agent's own folder before a job, never into the worktree.
- **Chips and pause.** The Runners page shows one chip per account, in the file's order, each in its
  state. When every account is out, the runner pauses: it starts no new job, and the page reads
  `Paused: no tokens left until <time>`. It takes jobs again once one account is ready.
- **Seats and keys.** Give each account its own seat or API key. Two accounts that share one
  seat or key share its limit, so a turnover between them gains nothing.

## Connect it

### 1. Make a token for the Omni page

On your laptop, at the root of a repository that runs the loop, make a token for the runner, as for
[Cloud sessions](/docs/cloud):

```bash terminal
omni setup-token
```

Or make it on your profile page on the Omni page. It is shown once: on the runner, keep it in a file
only its user reads, `~/.config/omni/runner-token`. The runner shows on the page as yours, with your
rights in the workspace and nothing more.

### 2. Write a start script

On the runner, `~/start-runner.sh`:

```bash file=~/start-runner.sh
#!/usr/bin/env bash
set -euo pipefail
export OMNI_TOKEN="$(cat ~/.config/omni/runner-token)"
export CLAUDE_CODE_OAUTH_TOKEN="$(tr -d '\r\n' < ~/.config/claude-oauth-token)"
cd ~/runner-repos/<repo>
exec node .omni-loop/bin/omni.mjs runner --name <name> --repos ~/runner-repos --slots 2
```

- `--name` is how the runner shows on the Runners page.
- `--repos` is the folder of step 4 above.
- `--slots` is how many jobs run at once, 4 unless given, 8 at most. Each job installs and tests a
  whole repository, so count about 4 cores and 8 GB of memory per slot.
- `--timeout` stops a job that runs longer, `8h` unless given.
- `--keep-logs` is how many days the job logs are kept, 14 unless given.
- `--exit-for-update` lets the runner update itself, with a script that starts it again (see
  [Look after it](#4-look-after-it)). Leave it out when you start the runner by hand.

Make it executable with `chmod +x ~/start-runner.sh`.

### 3. Start it

Run it in a tmux session, so it keeps running after you log out:

```bash terminal
mkdir -p ~/logs
tmux new-session -d -s runner '~/start-runner.sh 2>&1 | tee -a ~/logs/runner.log'
tail -f ~/logs/runner.log
```

It checks that `claude` is installed and signed in, then prints:

```text terminal
runner <name> registered · 2 slots · <owner>/<repo>
```

The runner now shows Online on the Runners page, and **Send to terminal** appears for everyone in
the workspace. A workspace owner can give it to a fleet there, so only that fleet's members send to
it.

### 4. Look after it

- **Watch a job from the machine:** each job runs in its own tmux session, `job-<id>`.
  `tmux attach -t job-<id>` shows it; Ctrl-b then d leaves it running.
- **Stop the runner:** `tmux attach -t runner`, then Ctrl-C. It takes no new job and waits for the
  running ones to end.
- **Update it by itself:** start it with `--exit-for-update`, from a script that runs it in a loop.
  At start and once an hour, the runner fetches its checkout's `origin/main`. Once it carries a newer
  release, the runner prints that the new version is out and takes no more jobs, lets its running jobs end, and
  keeps reporting to the Omni page meanwhile (the Runners page shows it updating to the new version). With
  no job left, it exits with code 75. The script then runs `git pull --ff-only` and
  `pnpm install --frozen-lockfile` in the checkout and starts the runner again; a pull that fails
  starts the runner on the version it had. The runner never pulls its own code, and a checkout with
  local changes or commits of its own is left alone: the runner prints once that the update is
  held back, with why, and carries on.
- **Update it by hand:** stop it, `git pull` in the checkout the script starts from, and start it
  again. Never restart it while a job runs: that job is marked `runner lost`.
- **The Omni plugin:** a runner started from a clone of the kit runs each job on the Omni plugin of
  the omni the job's repository pins. It takes `kit/plugin` from the clone's tag `v<that version>`
  (fetching the tags when the tag is missing), once per version, into `~/.cache/omni/plugins`, and
  starts Claude with it, whatever plugin is installed on the machine. The job's log starts by
  naming that plugin's version and the repository that pins it. A repository bumped to a new omni needs nothing on the
  runner. When that plugin cannot be had, the job falls back on the plugin installed for the
  runner's user, below, and its log's first line says why.
- **The installed plugin:** a runner started from no clone of the kit, and any fallback, use the
  Omni plugin installed for the runner's user, so the runner keeps it current. Once a job's worktree is made, and before Claude starts, it compares
  the plugin's version with the omni the job's repository pins. An older plugin is updated
  (`claude plugin update omni@omni-loop`), once, however many slots start together. A plugin as new
  as the repository's omni, or newer, is left alone. At start and once an hour, the runner also
  updates the plugin, so it follows the latest release even when no repository needs it. It prints a
  line only when the plugin's version changed (from the old one to the new one) or the update
  failed (with the last line the update said). A running job keeps the skills it loaded: Claude Code
  keeps each version of the plugin in its own folder.
- **The `omni:released` label:** create it once in every repository a runner works in (GitHub ›
  Issues › Labels › New label). Without it, the runner still takes `omni:in-progress` off a dead
  job's sub-PRs and says the label is missing, and those claims are taken over after 240 quiet
  minutes instead of at once.
- **Disk:** the runner cleans up after itself. When a job ends, it removes the job's worktree and
  its unpushed branch; once at start and every hour, it removes what older jobs left and job logs
  older than `--keep-logs` days, and prints one line saying what it freed.
- **Reach it without opening a port:** the runner itself needs none. For SSH, a mesh VPN such as
  Tailscale lets you and your team reach the machine with every inbound port closed.

### When something goes wrong

| What you see | Why | What to do |
|---|---|---|
| `no sign-in (omni setup-token)` | the Omni token expired or was revoked | make a new one (step 1 of Connect it), save it, restart the runner |
| the runner refuses to start: `claude` is missing or signed out | Claude Code is not installed for this user, or the token file is wrong | check `claude --version`, and that the token file holds the `sk-ant-oat01-` token |
| `the app is unreachable (…): trying again in 5 s` | the Omni page did not answer | nothing: it tries again, up to every 60 s, and running jobs carry on |
| a job Failed with `runner lost` | the runner stopped or lost its network for over 90 s while the job ran | start the runner again, then **Send again** |
| a job Failed with `timeout` | it ran past `--timeout` | send it again, or start the runner with a longer `--timeout` |
| a job Failed with an exit code | Claude Code ended in error | press **Terminal** on the job, or read `~/logs/job-<id>.log` on the runner |
| a job Failed with a reason that says the Omni plugin is older than the omni its repository pins | the plugin on the runner is older than the omni the repository pins, and the update could not bring it up; the end of the reason says why | as the runner's user, run `claude plugin update omni@omni-loop` and read what it says, then **Send again**. Claude was never started, so the job did nothing |
| a job Failed with a reason that says the Omni plugin is not installed | Claude Code has no Omni plugin for the runner's user | install it as the runner's user, the way the [Install](/docs/install) page shows, then **Send again** |
| a job Failed with a reason that starts `github app:` | Omni could not give the job its GitHub App token (the Omni App's, or its key's own App's: [the reasons](/docs/api#when-the-app-cannot-make-the-token)), or the runner refused a job that came without one; the rest of the reason says which | read the reason, then follow [Failed with `github app:`](/docs/troubleshooting#a-job-failed-with-github-app) and send the job again. It never runs as the runner's account |
| a job stays Queued, and the Runners page says `Update the runner's kit` | no runner of the workspace is free that registered as able to run a job as a GitHub App: a runner on an older kit never is | update the runners ([Look after it](#4-look-after-it)) and restart them while no job runs |
| a job's pull request was opened by the runner's user, though its commits are the app's bot | the runner's kit predates the job's own `gh` sign-in, so a login shell that put the machine's `gh` first ran it as the runner's user; or the runner user's shell profile sets `GH_TOKEN` or `GITHUB_TOKEN` | update the runner ([Look after it](#4-look-after-it)) and restart it while no job runs; remove `GH_TOKEN` and `GITHUB_TOKEN` from the runner user's shell profile |
| a job's row says **Could not release this job's claims:** and why | the runner could not reach GitHub with `gh`, or `gh` is signed out, or the `omni:released` label is missing | sign `gh` in as the runner's user (`gh auth status`), or create the label. The claims become takeable after 240 quiet minutes anyway |
| an account's chip reads `T3 not running` | T3 Code is not running on the runner's machine, or the account's instance is unknown to it | start T3 Code (its service), check the instance's name in `accounts.yml`; the job starts on the next account meanwhile |
| an account's chip reads `unusable · no skills` | its agent reads no skills folder outside the repository, so the Omni skills cannot reach it | use an agent that reads one, or remove the account from `accounts.yml`; the job starts on the next account meanwhile |
| a job's log starts by saying the installed plugin runs, and why | the runner could not take the plugin of the repository's omni from its kit clone: the rest of the line says why (a tag it could not fetch, an archive that did not extract) | nothing: the job ran on the installed plugin. If it keeps showing, run `git -C <the kit clone> fetch --tags origin` as the runner's user |
| the runner prints that an update to a new omni is held back | its kit checkout has local changes or commits `origin/main` lacks, so a pull would fail | commit or drop them in the checkout (`git status`), or update it by hand ([Look after it](#4-look-after-it)) |
| a job's log starts with a line that says the plugin's version was not read | `claude plugin list` did not answer in time or its answer was unreadable, so the plugin's age was not checked | nothing: the job ran. If it keeps showing, run `claude plugin list --json` as the runner's user |

[Next → How the loop works](/docs/loop)

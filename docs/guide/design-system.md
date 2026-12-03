---
title: Plug in your design system
description: Connect a design system to a repository in one command, check that it works with omni design doctor, choose whether the fleet's jobs may load its tool server, and see what a runner needs and what it shows when a repository's design system cannot be reached.
---

A design system is more than a style sheet: it has components, tokens, laws, a checker and, often, a
tool server an agent can ask. **Omni never names any one design system.** It reads a small
declaration the design system makes about itself, wires a repository to it with one command, and
proves with another that it works before a runner builds anything with it.

It is **off until you connect one**. A repository with no `design.system` in its config sees no
change: no check runs, no line is printed, its jobs run as before. Design craft itself (the design
form, the screen library, the review on each sub-PR) is the page before this one: [Design craft
(opt-in)](/docs/design).

## The contract a design system declares

The design system's package says what it is in its own `package.json`, under `omni.design`:

```json file=node_modules/@brightside/ui-cli/package.json
{
  "name": "@brightside/ui-cli",
  "omni": {
    "design": {
      "name": "brightside-ui",
      "setup": "bsui wire --write",
      "check": "bsui check-page",
      "mcp": "brightside-ui",
      "manifest": ".bsui/omni-design.json"
    }
  }
}
```

| field | what it is |
|---|---|
| `name` | what the repository calls the design system |
| `setup` | the command that wires a repository to it: writes its manifest, its `.mcp.json` entry and its hooks |
| `check` | the command that exits 0 while the repository follows the design system (a stale manifest or stale laws make it fail, as the design system defines them) |
| `mcp` | the name of the tool server the setup adds to `.mcp.json` |
| `manifest` | the path of the design manifest the setup writes, the file `design.manifest` names |

A declaration that does not read is refused, and the refusal names the field: a missing `setup`, an
`mcp` that is not text. Declaring itself is the design system's own change; Omni needs nothing else
from it.

## Connect it

From a repository that is on Omni Loop (`omni init` first, otherwise `connect` stops and says so):

```bash terminal
omni design connect @brightside/ui-cli
```

When the package is not installed, `connect` changes nothing and prints how to install it: the line
for your package manager, read from the lockfile, and, for a scoped package a company registry
serves, the `.npmrc` lines and the kind of token it needs.

```text terminal
@brightside/ui-cli is not installed. Install it, then run this again:
  pnpm add -D @brightside/ui-cli
.npmrc needs these lines:
  @brightside:registry=https://npm.pkg.github.com
  //npm.pkg.github.com/:_authToken=${NPM_TOKEN}
and NPM_TOKEN set to a token with read:packages that reads https://npm.pkg.github.com
```

Once it is installed, `connect`:

1. reads the declaration and runs its `setup` in the repository;
2. writes `design.system` and `design.enabled: true` into `.omni-loop/config.yml`, editing the file
   in place so its comments stay;
3. ends by running the doctor.

Run again with the same package, it changes nothing and prints the doctor's lines again. When another
design system is already set, it stops and asks: `--replace` answers "use the new one". On a runner
(`OMNI_UNATTENDED`) it changes nothing and the question becomes a high outbox item for a person to
answer.

The config it leaves is yours to review and merge:

```yaml file=.omni-loop/config.yml
design:
  enabled: true
  manifest: .bsui/omni-design.json
  system:
    name: brightside-ui
    package: "@brightside/ui-cli"
    setup: bsui wire --write
    check: bsui check-page
    mcp: brightside-ui
    manifest: .bsui/omni-design.json
    fleet: allow
```

## See whether it works: the doctor

```bash terminal
omni design doctor
```

One line per check, each green, orange or red, a red or orange one with its fix after an arrow:

```text terminal
design system: brightside-ui (@brightside/ui-cli)
🟢 config  design on · design.system reads · .bsui/omni-design.json reads
🟢 package  @brightside/ui-cli is installed · @brightside token here
🟢 mcp  brightside-ui answers initialize and tools/list · 9 tools
🟢 check  bsui check-page exits 0
🟢 fleet  fleet jobs load brightside-ui
```

| check | green when |
|---|---|
| `config` | design craft is on, `design.system` reads, and the manifest exists and Omni's own reader accepts it |
| `package` | the package is installed and, when its scope needs a registry token, the token is present |
| `mcp` | `.mcp.json` holds the server `mcp` names, it does not start from a path in a home folder or any other place outside the repository, and the server, started for real, answers `initialize` and `tools/list` within 10 seconds (it is stopped after) |
| `check` | the design system's own `check` command exits 0 |
| `fleet` | `design.system.fleet` is `allow`; with `off` the line is orange, a note and never a failure |

A server started from a checkout on someone's laptop works on that laptop and on no runner, so a path
in a home folder is red, with the fix "run the setup from the installed package, not a checkout". A
check that crashes or does not finish is red, never green. Any secret in a line (the registry token,
a server's error output) is masked.

The command exits 1 when a line is red and 0 otherwise, and prints `design system: none` (exit 0)
in a repository with no `design.system`. `--json` prints the same lines as data.

The session start shows the doctor's last result as one `design` line, so it never waits for a
server to start: green, red with the first red line and its fix, or `design: not checked yet · omni
design doctor` until the doctor has run today with this configuration. A repository with no design
system has no such line.

## The `fleet` flag

`design.system.fleet` is `allow` or `off`, and `off` is the default. The loop's own skills
(`/omni:yolo`, `/omni:do-work`, a mission's steps) run on a runner with every permission, so a job
never loads a repository's tool servers. `fleet` is the one exception, and a narrow one:

- **`allow`**: a runner's job for one of the loop's own skills loads one tool server, the one `mcp`
  names, copied alone from the worktree's `.mcp.json`. Every other server in that file stays out.
- **`off`**: the job loads none, as before. The doctor's `fleet` line is orange and says so.

A job that runs a skill of the repository itself keeps loading `.mcp.json` whole, as it always did.
`connect` writes `allow`, a person merges it, so the allowance is reviewed and kept in the
repository's history. To take it back, set `fleet: off`, or remove `design.system`, which also turns
off the runner's check below.

## What a runner needs

A runner checks the design system itself, in its own checkout of each repository whose config sets
`design.system`, and for that it needs what the doctor needs:

- the package installed in the checkout, so the checkout's own install ran;
- the registry token the package's scope asks for, in the runner's environment (the doctor's
  `package` line names the variable);
- the design system's `check` command and its server runnable on the machine, from the installed
  package and not from a path on someone's laptop.

Before a runner takes a job of such a repository it runs `omni design doctor --fleet --json` there
after a fetch, and keeps the answer for that configuration. While the check runs, the runner takes no
job of the repository. When it is red, the runner **holds** the repository: its jobs stay queued, and
never fail, and a runner whose check is green can take them. Every ten minutes the runner checks
again, and once it is green the hold lifts by itself and the queued jobs go, with nobody pressing
anything.

## When a job waits for it

A queued job that every runner able to take it holds back this way shows on the Omni page as a job
that cannot run, with the reason `Design system unreachable on <runner>` (`on <n> runners` when
several hold it back). Its title names the failing check and its fix, and its one fix copies
`omni design doctor --fleet`, the line that reproduces what the runner saw: run it in the runner's
checkout of the repository. The runner's card on the Runners page says `Design system unreachable:
<repo>` with the same command, and the job's mission and PRD show the same line. See
[Runners](/docs/runners).

## A worked example

A team keeps its repository `harbor-app` on Omni Loop, and wants its agents to build with the
fictional design system `brightside-ui`.

1. **Connect it.** On a laptop, the lead engineer installs the package and connects it:

   ```bash terminal
   pnpm add -D @brightside/ui-cli
   ```

   ```bash terminal
   omni design connect @brightside/ui-cli
   ```

   The setup wrote the manifest and the `.mcp.json` entry, `connect` wrote `design.system` with
   `fleet: allow`, and the doctor printed five green lines. She commits and merges the change.

2. **The runner is not ready.** A mission for `harbor-app` is queued, and its page reads `Design
   system unreachable on atlas-01`. Its title names the `mcp` check and its fix, "run the setup from
   the installed package, not a checkout": the setup was run from a checkout, so `.mcp.json` starts
   the server from a path in a home folder. The job is waiting, not failed.

3. **Fix it.** She installs the package, runs the setup again so the server starts from it, and
   merges. She runs the line the page gave her in the runner's checkout:

   ```bash terminal
   omni design doctor --fleet
   ```

   Every line is green.

4. **It goes by itself.** Within ten minutes the runner checks again, its hold lifts, and the
   mission's job is taken. The agent builds with `brightside-ui`'s manifest, its laws and its tool
   server.

[Next → Validate with e2e (beta)](/docs/validate-e2e)

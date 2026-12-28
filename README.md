# Omni Loop 2

From an idea to a safe change, fast. You say what you want. Coding agents build it, check it and merge it, and come to
you only for a decision that is very hard to undo, or a business one. The [five rules](PRINCIPLES.md) say the rest.

Early version. A project on GitHub lands by pull request; a project on your machine alone lands on its main branch.

## Use it

You need [Claude Code](https://claude.com/claude-code), git, and Node 20 or later; for a project on GitHub, its command line
[gh](https://cli.github.com) too, signed in. In your project's folder:

```
git clone -b feature/version-2 https://github.com/vertuoza/vertuo-omni-loop ~/omni-loop-2
claude --plugin-dir ~/omni-loop-2 --permission-mode auto
```

In auto mode Claude Code judges each command itself. In the other modes it asks you to allow many of them, and the work waits.

Then type `/omni:supervisor`, and say your idea in a sentence. Next time, the same command carries on where you stopped.

To take it out, tell it so, or run `node ~/omni-loop-2/omni.mjs remove`.

## What it keeps

One folder in your project, `.omni/`, hidden from git on your machine: the settings, the memory (one small text file for
each decision, correction or question), a handover note, and the times of each piece of work. None of it is sent anywhere
by Omni Loop, unless you say yes to the question below.

In a cloud session of Claude Code the machine is thrown away. There, and only there, you are asked once whether the notes may be kept on a branch of your
project, `omni-memory`, apart from the code. Those who can read your project can then read them; in a public one, that is everyone. With your yes, unfinished work is
sent too, on its own branch, and a new session carries on from there. A piece of work belongs to one session at a time: while
another one gives signs of work, yours leaves it alone, and takes it over once there was none for five minutes, or at once if you say so. A session that wakes
after that is refused, and what it had not sent stays in its copy. `omni keep no` stops it, and `remove` deletes the branch. If you delete that branch yourself, nothing is sent any more until you say yes again. If the session may not delete
branches, it tells you which one to delete on GitHub.

On GitHub, each piece of work is a branch `omni/...` and a pull request, under your name. It lands once our own proof and check
are there and the project's own checks are green. If your project asks for a review, it waits for one: Omni Loop never goes
around a protection.

## What it holds itself to

| What | Target |
|---|---|
| Any command, except the scan and those that run your build or tests or ask GitHub | 0.25 seconds |
| The same with notes kept on a branch: only `start`, `handover`, `drop` and `merge` wait for GitHub | 0.25 seconds |
| A small change, from idea to merged | 1 hour |

## Known limits

- A check of your project that is already red on the main branch does not stop a change, and is named when it lands. It is known by its
  name only: a new fault behind the same red check is not seen.
- Checks that have not started two minutes after a push are not waited for, unless your project requires them.
- If the main branch moves in the second before GitHub merges, what lands is not exactly what was proven. You are told right after.
- Your answers are kept to help an honest agent remember: a yes covers the exact change you were asked about, a no stops that change. It is no lock
  against an agent that wants to get around it.
- What you refused does not land as it was. Once it is changed, an agent says how the new version respects your no. It can be wrong: read its sentence
  when the work lands, with the command that undoes it.
- A no about work that was then dropped goes to the checker of all later work, even work that has nothing to do with it, until you take it back.
- Harmless text can look like a key. The push then waits for you to say once that it is none.
- Passwords and keys are looked for before anything is pushed, by the shapes that are well known. One without such a shape is not seen.

## Not proven yet

- A project's own check that turns green on the real GitHub: seen only on a GitHub we play in our tests. A red one was seen for real.
- A cloud session that carries on from another was seen for real once, on a small project. Taking work over while the other session is still open: seen only in
  our tests.
- A required review, or another protection, on the real GitHub: seen only on the one we play.

## Work on it

`node --test test/*.test.mjs` runs everything, the speed of each command included. No install, no build.
[ACCEPTANCE.md](ACCEPTANCE.md) says when this first version is good enough.

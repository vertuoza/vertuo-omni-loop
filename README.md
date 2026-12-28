# Omni Loop 2

From an idea to a safe change, fast. You say what you want. Coding agents build it, check it and merge it, and come to
you only for a decision that is very hard to undo, or a business one. The [five rules](PRINCIPLES.md) say the rest.

Early version: it works on one machine, in a project without a remote. Landing through GitHub comes next.

## Use it

You need [Claude Code](https://claude.com/claude-code), git, and Node 20 or later. In your project's folder:

```
git clone -b feature/version-2 https://github.com/vertuoza/vertuo-omni-loop ~/omni-loop-2
claude --plugin-dir ~/omni-loop-2 --permission-mode auto
```

In auto mode Claude Code judges each command itself. In the other modes it asks you to allow many of them, and the work waits.

Then type `/omni:supervisor`, and say your idea in a sentence. Next time, the same command carries on where you stopped.

To take it out, tell it so, or run `node ~/omni-loop-2/omni.mjs remove`.

## What it keeps

One folder in your project, `.omni/`, hidden from git on your machine: the settings, the memory (one small text file for
each decision, correction or question), a handover note, and the times of each piece of work. Nothing is sent anywhere
by Omni Loop.

## What it holds itself to

| What | Target |
|---|---|
| Any command, except those that run your build or tests, and the scan | 0.25 seconds |
| A small change, from idea to merged | 1 hour |

## Work on it

`node --test test/*.test.mjs` runs everything, the speed of each command included. No install, no build.
[ACCEPTANCE.md](ACCEPTANCE.md) says when this first version is good enough.

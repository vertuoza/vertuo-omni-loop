---
source: bug #3635
date: 2026-12-11
repos: [vertuoza/vertuo-omni-loop]
---

A park whose continuation ended blocked (its omni runner ci could not reach the Omni app) is never continued again: runner_jobs.continues is unique, and apps/galaxy/src/runners/continue-ci.ts never queues a second continuation for it.

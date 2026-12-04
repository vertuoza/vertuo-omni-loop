---
source: bug #3579
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

At level B, a job a CI skips on every pull request (a deploy job) still hides every check passed: when the reproduction's checks all pass, omni bug ci names that skipped job instead.

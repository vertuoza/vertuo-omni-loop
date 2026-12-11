---
source: bug #3636
date: 2026-12-11
repos: [vertuoza/vertuo-omni-loop]
---

omni bug ci leaves gh's job, step and timestamp prefix on the first line of each step in red.txt and green.txt: gh puts a byte order mark before that line's timestamp, which GH_PREFIX in kit/lib/bug/ci.ts does not allow.

---
source: bug #3636
date: 2026-12-11
repos: [vertuoza/vertuo-omni-loop]
---

omni bug ci writes green.txt from the last 20 lines of a passing job's log when the log does not name the test (Vitest's dot reporter never does), so it shows the job's cleanup, not the runner's Test Files and Tests summary.

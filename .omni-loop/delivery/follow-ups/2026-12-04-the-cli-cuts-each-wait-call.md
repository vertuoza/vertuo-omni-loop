---
source: bug #3567
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

The CLI cuts each wait call at `CALL_MS` (50 000 ms, `kit/lib/ask/question.ts`), the server's own hold `WAIT_MS` (50 000 ms, `apps/galaxy/src/ask/api.ts`), with no margin; the hook uses 60 000 ms. A call held its full 50 s can time out on the client first and read as a failure.

---
source: bug #3567
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

The CLI cuts each ask wait call at CALL_MS 50 000 ms (kit/lib/ask/question.ts), equal to the server's WAIT_MS 50 000 ms (apps/galaxy/src/ask/api.ts) with no margin, while the hook uses 60 000 ms: a call the server holds its full 50 s can time out on the client first and be read as a failure.

---
source: bug #3559
date: 2026-12-04
---

pnpm lint <path> whose paths match no tracked file (a new test not yet git added) runs out of the 8 GB heap instead of saying it found no file.

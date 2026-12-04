---
source: bug #3550
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

Each send of a save the app already held uploaded one more bundle that no record names, so the bucket keeps those copies until something removes them.

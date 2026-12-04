---
source: bug #3555
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

The kit token exchange's 30-second lease (ADR-0111) is shorter than the route's 60-second limit: an exchange slower than 30 s lets a second one renew the same spent refresh token, which Auth refuses for good.

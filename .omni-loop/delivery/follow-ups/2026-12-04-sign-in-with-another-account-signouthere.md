---
source: bug #3555
date: 2026-12-04
repos: [vertuoza/vertuo-omni-loop]
---

Sign in with another account (signOutHere, apps/galaxy/src/data/sign-in.client.ts) signs out with Supabase's default global scope, ending every session of the person, every kit token's included.

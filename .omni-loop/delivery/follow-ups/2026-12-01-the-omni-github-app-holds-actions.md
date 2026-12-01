---
source: bug #3452
date: 2026-12-01
repos: [vertuoza/vertuo-omni-loop]
---

The Omni GitHub App holds actions: read only, so a mission cannot rerun a failed CI job itself; rerunning needs actions: write in apps/omni-app/app.yml, its test and each installation's acceptance.

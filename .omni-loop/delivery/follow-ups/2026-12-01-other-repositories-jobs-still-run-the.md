---
source: bug #3443
date: 2026-12-01
repos: [vertuoza/vertuo-omni-loop]
---

Other repositories' jobs still run the plugin installed from the runner's own kit checkout, which moves only when the runner restarts, so a repository that pins a newer omni fails its job ("already at the latest version") until someone pulls the box's kit checkout and restarts the runner.

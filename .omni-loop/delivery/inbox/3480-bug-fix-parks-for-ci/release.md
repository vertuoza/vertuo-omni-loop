---
prd: 3480
title: Bug fixes on runners wait for CI without holding a slot
---
A bug fix running on a runner now parks while it waits for CI, and its slot goes to the next job. It carries on by itself once the checks finish, or after two hours, and the Runners page shows it as Waiting for CI.

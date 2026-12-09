---
prd: 3606
title: Bug fixes prove what they claim before they go ready
---
Before a bug fix is marked ready, Omni now checks the evidence its pull request claims: that the reproduction holds only tests, follows the user's path, is not already fixed in another open pull request, and fails for the bug itself, not for a broken setup.

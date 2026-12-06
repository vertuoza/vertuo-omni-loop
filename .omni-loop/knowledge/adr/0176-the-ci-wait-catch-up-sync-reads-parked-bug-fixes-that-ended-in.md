# ADR-0176 — The CI-wait catch-up sync reads parked bug fixes that ended in the last two days, at most a hundred per run, oldest first

**Status:** adopted · **Date:** 2026-12-02 · **PRD:** #3480 · **Decided:** nobody — adopted when raised (medium), 2026-12-02 · **Merged:** @rossitto23, 2026-12-02, PR #3483

## Context

The spec says the sync reads every parked job not continued. Read unbounded, the list grows with every closed pull request whose park never continues, and each one costs a GitHub read every 15 minutes.

## Decision

The 15-minute catch-up reads only parked bug fixes that ended in the last 48 hours, at most 100 per run, oldest first. A park continues within two hours at the latest, so this bounds GitHub reads while leaving a day's outage room to catch up.

The option chosen: A. Two days back, a hundred at most each run.

## Consequences

Two constants: the look-back and the batch size. No data to migrate.

## Source

`.omni-loop/delivery/shipped/3480-bug-fix-parks-for-ci/outbox/settled.md`, entry `s3-01-the-sync-looks-back-two-days`

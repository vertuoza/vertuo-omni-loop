# ADR-0175 — A law variants file is read as version 2 only when it lists dimensions, and as version 1 otherwise

**Status:** adopted · **Date:** 2026-12-02 · **PRD:** #3475 · **Decided:** nobody — adopted when raised (medium), 2026-12-02 · **Merged:** @BounoiderThomas, 2026-12-02, PR #3476

## Context

How the check tells an old file from a new one: by whether it lists dimensions (built), or by the version number it states.

## Decision

parseLawVariants tells the two kinds apart by the dimensions key, not the stated version. Every old file reads, fails and explains itself exactly as before; a file stating version 2 without dimensions is told its version must be 1.

The option chosen: A. A. Read as version 2 a file that lists dimensions, as version 1 any other, so old files fail as they always did (built).

## Consequences

Switching to the version number is one condition in parseLawVariants and the expectation of one test of PRD 3375 (business-laws-load.test.ts) and two of this slice.

## Source

`.omni-loop/delivery/shipped/3475-law-setups-verification/outbox/settled.md`, entry `s1-02-version-two-read-when-dimensions-declared`

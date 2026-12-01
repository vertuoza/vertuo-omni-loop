# ADR-0174 — The business laws read carries the day it was made, and every check age counts from it

**Status:** adopted · **Date:** 2026-11-30 · **PRD:** #3375 · **Decided:** nobody — adopted when raised (medium), 2026-11-30 · **Merged:** @BounoiderThomas, 2026-11-30, PR #3376

## Context

Whether the age of a variant's check, shown as `live · 12d`, comes from a day carried by the read of the pack (`today` in the read, set once per request, fixed in the demo), or from each component asking for the current day when it draws. Built as the first.

## Decision

The read of a product's laws records the day it was made, once per request and fixed in the demo. Every part of the page counts a variant check's age from that day, so the Business laws section and a domain's page always agree.

The option chosen: A. A. The read carries the day it was made, and the badges count from it, as built.

## Consequences

Changing it is one field removed from the read and one argument given by each caller; nothing stored changes.

## Source

`.omni-loop/delivery/shipped/3375-law-variants/outbox/settled.md`, entry `s4-01-read-carries-its-own-clock`

---
id: s6-01-matrix-group-header-in-one-row
prd: 3475
slice: s6
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The Law variants table can only have one header row today, but the spec asks for a two-row header with one group per dimension. How should the groups be drawn?

## The decision, in plain words

Each value column names its dimension on a first line of its header, with the value under it, so the groups read as a two-row header without changing the shared table component.

## The intro, for fun

A table with one row of headings was asked to wear two.

## The punchline, for fun

It stacked the words instead of growing a second row.

## The options, in plain words

A. Name the dimension on a first line of each column's header, built in the page (built).
B. Add a header-groups option to the shared table component, and draw a true two-row header with spanning cells.

## What I had to decide

The shared table component lives outside this slice's territory and the design check refuses a raw table in a page, so a true spanning header was not possible here. A one-dimension file is unchanged.

## What I did meanwhile

The page shows the dimension name above the first column of each group, and blank above the rest.

## What it costs to change later

Adding a header-groups option to the shared table component is a small change in its own slice.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) Whether a spanning header, which needs a change to the shared table component, was wanted over a stacked label.

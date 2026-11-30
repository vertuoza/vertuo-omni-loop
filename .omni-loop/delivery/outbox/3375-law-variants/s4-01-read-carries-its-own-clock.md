---
id: s4-01-read-carries-its-own-clock
prd: 3375
slice: s4
rank: medium
bears-on: none
raised: 2026-11-30
wave: 2
---

## The question, in plain words

The Business laws table says how old each variant's check is, in days. Should the age be counted from the moment the page read the laws, or from the moment each part of the page is drawn?

## The decision, in plain words

The read of the laws notes the day it was made, and every part of the page counts a check's age from that one day, so the section and a domain's page always agree.

## The intro, for fun

Every check on the page now agrees on what day it is.

## The punchline, for fun

Nobody has to ask the clock twice.

## The options, in plain words

A. A. The read carries the day it was made, and the badges count from it, as built.
B. B. Each component asks for the current day when it draws.

## What I had to decide

Whether the age of a variant's check, shown as `live · 12d`, comes from a day carried by the read of the pack (`today` in the read, set once per request, fixed in the demo), or from each component asking for the current day when it draws. Built as the first.

## What I did meanwhile

`business-laws-load.ts` sets `today` on the read; `business-laws-section.ts` computes every check badge from it, so the badges are pure and the tests fix the day. The Business laws section and a domain's page need no clock of their own.

## What it costs to change later

Changing it is one field removed from the read and one argument given by each caller; nothing stored changes.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- (author) The spec says the clock is always passed in, but not where it comes from on the page.

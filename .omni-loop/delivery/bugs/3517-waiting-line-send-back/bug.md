# Bug 3517: a mission's waiting line cut at 300 characters hides PM product PRDs from send-back

## Triage

- **Domain:** missions: the Omni GitHub App's waiting line (`apps/omni-app/src/missions/supervisor.ts`) and the send-back that reads it (`kit/lib/mission/send-back.ts`)
- **Risk:** medium — a person driving a mission at alone cannot send back the PM product PRDs whose part falls past the 300-character cut; workaround: approve them on their pages, or send back the first ones and wait for the line to shorten (Jev, 0.99)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/omni-app/src/missions/supervisor.waiting-line.test.ts`
- **Level:** unit
- **Red:** `FAIL  apps/omni-app/src/missions/supervisor.waiting-line.test.ts > the waiting line names every PM product PRD a person can send back (bug #3517) > keeps PRD acme-shop-13 waiting on a person after its review, so it can be sent back` — `AssertionError: expected false to be true` (and the same for acme-shop-14 and acme-shop-15)

## Fix

The supervisor kept a mission's waiting line to 300 characters by keeping its first parts whole and dropping the rest behind `…`, so five PM product PRDs whose plan approval went to a person left three unnamed, and the send-back, which reads the line, refused them. Now, when the parts do not fit, the longest part of a PM product PRD waiting after its review is cut to the words the send-back reads (`PRD <id>: the PM's plan approval went to you…`), one at a time, until they fit; any other wait keeps its words, and what still does not fit is dropped as before. No stored shape changes.

## Guard

The reproduction's file also pins how the line is cut: whole while it fits, the longest review wait cut to its head first and only as many as it takes, any other wait never cut, and what still does not fit dropped behind an ellipsis. They fail on main's `fitted` where they differ from it.

## Mutation

not set here

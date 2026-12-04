# Bug 3555: a kit token dies for good when the app is slow (exchange says revoked)

## Triage

- **Domain:** access — the kit token exchange, `POST /api/ask/token {omni_token}` (`apps/galaxy/src/ask/kit-token.ts`)
- **Risk:** medium — a runner or cloud session signed in with a kit token stops for good after one slow exchange; the workaround is making a new token by hand
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/galaxy/src/ask/kit-token.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected { status: 500, …(2) } to match object { status: 200, body: { …(1) } }`

## Fix

An exchange renews the token's stored session with Supabase Auth, which spends the stored refresh token, then writes the new one back. When that write-back failed (the store timed out, or the 30-second lease had run out and been taken), the exchange signed the token's own session out and answered 500 or revoked, so the row kept a refresh token that would never work again. Now the write-back is tried three times, a lost lease is claimed again once and the session written under it, and the session is ended only when the token truly no longer works (revoked, expired, its maker gone, or not its maker's): a store failure answers 500 and a held token 503, ending nothing.

## Guard

The exchange cases in `apps/galaxy/src/ask/kit-token.test.ts` (the write-back dropped once, never landing, its lease lost then claimed again, the lease taken and still held, a later session stored meanwhile), whose fake Auth now ends a session's refresh token when it is signed out; the first three fail on the default branch's exchange.

## Mutation

mutation: no changed core file against origin/main (588088af): nothing to mutate

## Still open

- Sign in with another account (signOutHere, apps/galaxy/src/data/sign-in.client.ts) signs out with Supabase's default global scope, ending every session of the person, every kit token's included.
- The kit token exchange's 30-second lease (ADR-0111) is shorter than the route's 60-second limit: an exchange slower than 30 s lets a second one renew the same spent refresh token, which Auth refuses for good.
- Every one of the person's Supabase sessions made before 2026-12-04 05:45 UTC is gone in production, the working kit tokens' too: a user-wide sign-out the exchange cannot make, cause not found from the database.

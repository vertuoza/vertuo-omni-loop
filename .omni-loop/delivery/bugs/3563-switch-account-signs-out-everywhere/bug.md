# Bug 3563: 'Sign in with another account' signs the person out of every terminal and kit token

## Triage

- **Domain:** auth — the app's browser sign-in module (`apps/galaxy/src/data/sign-in.client.ts`) behind the ask pages' "Sign in with another account"
- **Risk:** high — anyone who clicks it loses every terminal sign-in and kit token at once, so their runners and agents stop silently; the only way back is to sign in and make a new token on every machine.
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `apps/galaxy/src/data/sign-in.client.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected "vi.fn()" to be called with arguments: [ { scope: 'local' } ]`

## Fix

`signOutHere`, the sign-out behind "Sign in with another account", called Supabase's `signOut()` with its default scope, `global`, which ends every session of the account: every terminal sign-in and every kit token (omk_), which hold their own Supabase session, so the person's runners stopped. It now passes `{ scope: 'local' }` and ends this browser's session only, as the user menu and the arcade already did.

## Guard

`scripts/sign-out-scope-guard.test.ts`: every client `auth.signOut(...)` in a tracked TypeScript file (tests, fixtures and built files left out) must pass `scope: 'local'`; it fails on the default branch's `signOutHere`.

## Mutation

mutation: no changed core file against origin/main (05ea4ee0): nothing to mutate

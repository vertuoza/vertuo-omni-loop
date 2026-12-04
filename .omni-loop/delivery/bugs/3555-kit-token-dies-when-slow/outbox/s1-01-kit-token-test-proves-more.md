---
id: s1-01-kit-token-test-proves-more
prd: 3555
slice: s1
rank: high
bears-on: BR-PRODUCT-110
raised: 2026-12-04
wave: 1
---

## The question, in plain words

The test file that proves a terminal token acts in the workspace its sign-in names now also proves that
a slow app no longer kills a terminal token for good. Is it right to keep both in the same file?

## The decision, in plain words

The fix added its cases to that file, beside the existing ones, and changed none of the cases that
prove the workspace rule. Its stand-in for the sign-in service now also forgets a sign-in once it is
signed out, as the real one does.

## The intro, for fun

A file that guarded one door now guards two.

## The punchline, for fun

Same key ring, one more key, and the first lock never noticed.

## The options, in plain words

A. Keep the new cases in the same file, beside the rule's own (built).
B. Move the new cases to a file of their own, which then copies the same stand-ins for the sign-in service and the token store.

## What I had to decide

BR-PRODUCT-110 is enforced by `apps/galaxy/src/ask/kit-token.test.ts`. The fix adds five exchange cases
to it and makes its fake Auth end a session's refresh token on sign-out; the cases that prove the rule
are unchanged and still pass.

## What I did meanwhile

The branch holds the new cases in that file, and every case in it passes.

## What it costs to change later

Moving the cases to a file of their own is a test-only change, with the shared fakes moved to a helper
both files import.

## What I could not know

- Whether the owners of the rule want its proving file kept to the rule alone. (author)

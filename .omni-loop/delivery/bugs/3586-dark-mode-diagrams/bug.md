# Bug 3586: the Technical tab's flow diagrams are unreadable in dark mode

## Triage

- **Domain:** the before/after page: the Mermaid diagrams `omni before-after render` draws (`kit/lib/before-after/render.ts`)
- **Risk:** medium — every person reading a before/after page in dark mode cannot read the Technical tab's diagrams; switching to light mode is the workaround. (Jev, 0.97)
- **Regression:** new bug — no evidence this ever worked

## Reproduction

- **File:** `kit/lib/before-after/render.test.ts`
- **Level:** unit
- **Red:** `AssertionError: expected '<figure class="mermaid-diagram" data-…' to match /\bstyle="[^"]*\bbackground:\s*#fff\b/`

## Fix

Mermaid draws each diagram with its light theme, dark grey lines and text on no background of their own, and the renderer inlined that SVG as is; the page's template turns near-black under `prefers-color-scheme: dark`, so the lines and labels landed dark on dark. Each drawn `<figure class="mermaid-diagram">` now carries its own light surface (`background: #fff; color-scheme: light`), so a page reads the same in both modes, and a page drawn before the fix gets it the next time its diagrams are rendered.

## Guard

The reproduction is the guard: a unit test that refuses a drawn diagram without its own light surface. It fails on `main`'s renderer and passes on the fix.

## Mutation

mutation: no changed core file against origin/main (bb7fb755): nothing to mutate

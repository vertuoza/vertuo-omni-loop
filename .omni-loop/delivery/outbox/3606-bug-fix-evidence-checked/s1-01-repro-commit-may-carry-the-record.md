---
id: s1-01-repro-commit-may-carry-the-record
prd: 3606
slice: s1
rank: medium
bears-on: none
raised: 2026-12-09
wave: 1
---

## The question, in plain words

The spec says the reproduction commit holds test files only, but the fix's own record file is not a test file. Should a reproduction commit that carries that record file be refused?

## The decision, in plain words

The check lets the record file of the fix's own folder ride along in the reproduction commit and refuses every other file that is not a test file. Refusing it would break every fix that commits its record with its reproduction.

## The intro, for fun

A reproduction commit is a tidy suitcase.

## The punchline, for fun

Is the paperwork allowed inside, or only the tests?

## The options, in plain words

A. Allow the fix's own record file in the reproduction commit, the option built.
B. Refuse it too, so the record must be committed after the reproduction.

## What I had to decide

Whether the fix's own record file counts as a test path for the reproduction-commit check.

## What I did meanwhile

The record file of the fix's own folder is allowed in the reproduction commit; every other non-test path is refused.

## What it costs to change later

One condition in one function: removing the exemption is a one-line change in the verdict.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- whether a person wants the record kept out of the reproduction commit (author)

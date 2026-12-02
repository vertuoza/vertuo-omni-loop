---
id: s3-02-any-touch-on-the-pull-request-asks
prd: 3480
slice: s3
rank: medium
bears-on: none
raised: 2026-12-02
wave: 2
---

## The question, in plain words

The signal Omni receives names a pull request but not what happened on it, while the spec wakes a parked bug fix only when a round of checks finishes. Should any signal naming the pull request wake it?

## The decision, in plain words

Any signal naming the pull request asks whether its parked bug fix can carry on. The decision itself still waits until every check has finished, so an early signal only costs one look at GitHub.

## The intro, for fun

GitHub knocked on the door, but did not say why.

## The punchline, for fun

So we open every time and check who is there.

## The options, in plain words

A. Any signal naming the pull request asks; the decision filters out the early ones.
B. Only a finished round of checks asks: the App first says which event it is sending.
C. Only the 15-minute sync asks, and signals are ignored for parked bug fixes.

## What I had to decide

The touch route receives a repository and a pull request, with no event kind. Either every touch naming the pull request asks for the decision, or the touch must first carry its event kind (a change to the App that sends it, outside this slice's territory).

## What I did meanwhile

Every touch naming a pull request runs the decision for the jobs parked on it, after the response is sent. The decision reads the pull request and the check runs, and queues nothing while a run is still going, so an unrelated touch reads GitHub at background priority and changes nothing.

## What it costs to change later

A constant: filter the touch on its event kind once the App sends one. No data to migrate.

## What I could not know

(author) The PRD, the registers and the glossary do not settle this:

- Whether the App could cheaply add the event kind to the touch it sends (author)

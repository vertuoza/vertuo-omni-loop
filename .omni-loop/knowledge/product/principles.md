# Product principles

## P-PRODUCT-1

The pull request that opens a feature carries documentation only, and it may include knowledge, decision records, glossary and context edits alongside the feature folder.

Why: Opening a feature often needs knowledge and decision-record updates, and splitting them into separate pull requests adds friction without adding safety.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0003-omni-loop-kit/outbox/settled.md, entry s13-01-phase-0-docs-kind, PRD #3
Merged: @pierrederval, 2026-09-25, PR #4

## P-PRODUCT-2

The kit only reclaims a claimed slice on signals it has actually confirmed; an unknown signal never counts against the claimant.

Why: Reclaiming on an unconfirmed signal risks taking work out from under someone who is still building it.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0007-omni-loop-skills/outbox/settled.md, entry s3-03-unknown-head-commit-date-reads-as-not-stale, PRD #7
Merged: @pierrederval, 2026-09-25, PR #9

## P-PRODUCT-3

The outbox gate stays red until a person answers the open questions, and the agent never overrides it on anyone's behalf.

Why: A red gate for person-answered items is the gate working. Treating it as a failure or overriding it would skip the human decision the gate exists to require.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0007-omni-loop-skills/outbox/settled.md, entry s4-03-outbox-check-red-is-the-gate, PRD #7
Merged: @pierrederval, 2026-09-25, PR #9

## P-PRODUCT-4

Work on a slice is visibly claimed before building begins, whatever path starts it.

Why: A visible claim stops two builders from taking the same slice and shows others that the work is under way.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0007-omni-loop-skills/outbox/settled.md, entry s5-02-claim-first-alone, PRD #7
Merged: @pierrederval, 2026-09-25, PR #9

## P-PRODUCT-5

A pull request is marked ready only when nothing about it is still open.

Why: Reviewers and CI should treat ready as finished work, not work still waiting on answers.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0007-omni-loop-skills/outbox/settled.md, entry s9-01-gate-red-stays-draft, PRD #7
Merged: @pierrederval, 2026-09-25, PR #9

## P-PRODUCT-6

Agents are bound by a repository's product laws only once someone has actually written some, never merely because the place to write them exists.

Why: Every install now creates the knowledge folder, so treating that folder alone as a signal would switch on empty laws in repositories that never chose to have any.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0045-knowledge-forms/outbox/settled.md, entry s4-02-laws-source-from-register-entries, PRD #45
Merged: @pierrederval, 2026-09-25, PR #46

## P-PRODUCT-7

A kit default never shows a guessed value; anything the kit cannot fill exactly stays visible and is reported.

Why: Readers and templates must be able to trust filled text, and a visible gap is safer than a silent or invented value.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0045-knowledge-forms/outbox/settled.md, entry s1-01-kit-default-names-an-unset-setting, PRD #45
Merged: @pierrederval, 2026-09-25, PR #46

## P-PRODUCT-8

What the repository wrote in a form always shows, never hidden behind the kit's shared default, and an open question is never dropped from the count.

Why: People and agents must see the repository's own guidance, and open questions must stay visible until a person answers them.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0045-knowledge-forms/outbox/settled.md, entry s1-02-section-with-text-and-open-questions, PRD #45
Merged: @pierrederval, 2026-09-25, PR #46

## P-PRODUCT-9

The kit's setup never overwrites what a person wrote in the knowledge base, even when the person did not label it.

Why: A person's words are the knowledge base's source of truth; silently losing them on a refresh would destroy trust in the kit.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0045-knowledge-forms/outbox/settled.md, entry s5-03-terraform-treats-an-unmarked-section-as-a-persons, PRD #45
Merged: @pierrederval, 2026-09-25, PR #46

## P-PRODUCT-10

A refresh of the knowledge base never asks a person again the questions a previous run already put to them.

Why: Repeating questions that are already written down wastes people's attention and buries the ones that are actually new.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0045-knowledge-forms/outbox/settled.md, entry s5-05-terraform-marks-a-form-holding-only-questions-filled, PRD #45
Merged: @pierrederval, 2026-09-25, PR #46

## P-PRODUCT-11

Once a question has been answered, that answer is final, and the page never takes an answer that nobody will read.

Why: An answer Claude never receives would mislead the person who gave it. A changed answer would silently rewrite what the terminal already acted on.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0071-ask-mode/outbox/settled.md, entry s2-04-round-moves-forward, PRD #71
Merged: @pierrederval, 2026-09-26, PR #73

## P-PRODUCT-12

The page never invites an answer that nobody is waiting to read.

Why: An answer stored after the hook has given up is silently lost, and the person believes they answered.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0071-ask-mode/outbox/settled.md, entry s4-02-question-moves-on-time, PRD #71
Merged: @pierrederval, 2026-09-26, PR #73

## P-PRODUCT-13

Everything a person chose or typed in an answer reaches Claude, in a predictable order; nothing they gave is silently dropped.

Why: If an answer loses or reorders what the person gave, Claude acts on something they did not say.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0071-ask-mode/outbox/settled.md, entry s4-03-own-answer-with-several-choices, PRD #71
Merged: @pierrederval, 2026-09-26, PR #73

## P-PRODUCT-14

An unreachable or refusing server never leaves the kit half-switched: a failed change leaves things as they were, and a person can always turn a mode off locally.

Why: People must be able to stop sending questions from their computer whatever the remote side does, without being stuck in a broken state.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0071-ask-mode/outbox/settled.md, entry s5-02-switching-when-the-page-is-away, PRD #71
Merged: @pierrederval, 2026-09-26, PR #73

## P-PRODUCT-15

A retro never shows a line that blames a person, a role or a group.

Why: Retros exist to improve the loop. A line pointing at someone turns a lesson into blame and makes people less willing to take part.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s2-04-prose-caps-and-refused-words, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-16

A retro finding keeps one identity from run to run, so the same problem is never counted or reported as two.

Why: Finding ids and their retro issues are built from the name, so a changing name opens duplicate issues and leaves the old ones open.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s3-03-one-name-per-failing-test, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-17

The retro measures the work that was actually merged into the feature, never work that was thrown away unmerged.

Why: Findings drawn from merged work stay reproducible and comparable across retros, and the counts do not depend on abandoned branches.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s4-01-churn-counts-merged-work, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-18

The retro judges a slice's changes against what the plan declares in its table, never against a reading of the plan's prose.

Why: Notes often name a path in order to fence it off. Reading prose as a list would hide the very breaches the note meant to prevent.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s5-01-shared-ground-is-computed, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-19

What the model writes in a retro never carries a number or link it did not copy from the evidence it was given.

Why: Readers trust retro lessons as grounded; an invented figure or foreign link would pass as fact and mislead.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s6-03-what-the-guard-counts-as-copied, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-20

The after-merge report ties bugs and fixes to a request only through links the code host records, not guesses or hand-read history.

Why: A count built on recorded links can be checked and repeated, so a request is judged by the same evidence every time.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0072-retro/outbox/settled.md, entry s8-05-what-ties-a-bug-to-the-prd, PRD #72
Merged: @pierrederval, 2026-09-26, PR #75

## P-PRODUCT-21

The kit refuses a setting that would make it write a broken credit line, rather than letting the broken line go out.

Why: A malformed Co-authored-by line credits no one, and the phase-0 check would then look for that broken line.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0099-omni-man-credits/outbox/settled.md, entry s1-01-signature-name-address-shape, PRD #99
Merged: @pierrederval, 2026-09-26, PR #103

## P-PRODUCT-22

The credits report never prints from a search it could not finish, and anything it leaves out is named, never dropped silently.

Why: A report built on a half-read record would credit people wrongly while looking complete.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0099-omni-man-credits/outbox/settled.md, entry s3-02-credits-other-github-failures, PRD #99
Merged: @pierrederval, 2026-09-26, PR #103

## P-PRODUCT-23

The credits record keeps what the loop's own app opened apart from the work it credits, so the app never inflates or dates the signed counts.

Why: Counting the app's own items as signed or missed work would distort the record of how the loop was actually used.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0099-omni-man-credits/outbox/settled.md, entry s4-01-credits-app-items-counted-apart, PRD #99
Merged: @pierrederval, 2026-09-26, PR #103

## P-PRODUCT-24

A kit report never shows a count it did not look for as zero; what was not searched is left out rather than printed as nothing found.

Why: A zero claims a search found nothing. Printing one for a search that never ran would mislead the reader about the repository's activity.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0099-omni-man-credits/outbox/settled.md, entry s4-03-credits-lines-not-looked-for, PRD #99
Merged: @pierrederval, 2026-09-26, PR #103

## P-PRODUCT-25

A colour is accepted in one exact form everywhere in the app, so a colour one check accepts is never refused by another.

Why: The database and the client schema must agree, and browser colour pickers already give lowercase hex, so one form avoids silent mismatches.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0100-workspaces/outbox/settled.md, entry s1-02-theme-colours-lowercase, PRD #100
Merged: @pierrederval, 2026-09-26, PR #101

## P-PRODUCT-26

Only people who belong to a workspace can act on players; being signed in alone grants nothing.

Why: Access follows workspace membership rather than one company's accounts, so outsiders never touch player data.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0100-workspaces/outbox/settled.md, entry s1-03-link-github-needs-a-workspace, PRD #100
Merged: @pierrederval, 2026-09-26, PR #101

## P-PRODUCT-27

Who may use the game's features is decided by workspace membership, never by the domain of an email address.

Why: Workspaces are how people reach the game, so access follows them.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0100-workspaces/outbox/settled.md, entry fix-s1-01-migration-after-ask-mode-01-ask-mode-crew-is-any-workspace, PRD #100
Merged: @pierrederval, 2026-09-26, PR #101

## P-PRODUCT-28

In the game, a person is never told they are an outsider because the database could not be read; an unknown membership never counts against them.

Why: An outage would otherwise tell real members their account is wrong, and RLS already keeps data closed to non-members.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0100-workspaces/outbox/settled.md, entry s5-02-out-of-reach-is-not-outsider, PRD #100
Merged: @pierrederval, 2026-09-26, PR #101

## P-PRODUCT-29

A page open to visitors without an account never shows a workspace's own data, such as its teams or fleets.

Why: Public pages can be seen by anyone, so showing a customer's teams there would expose them to people outside the workspace.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0141-design-system/outbox/settled.md, entry s6-01-design-page-shows-the-built-in-fleets, PRD #141
Merged: @pierrederval, 2026-09-26, PR #153

## P-PRODUCT-30

In the game, one part that cannot be read never hides the parts that were read; the unreadable part is named as out of reach, and no made-up data fills the gap.

Why: People should still see and play what loaded, and be told honestly which piece is missing rather than losing the whole page.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0160-game-room/outbox/settled.md, entries s2-01-xp-read-in-the-workspace-played and s5-04-scores-read-on-their-own, PRD #160
Merged: @pierrederval, 2026-09-27, PR #161

## P-PRODUCT-31

Turning the phone never changes the state of a game in progress; only the next game adapts to the new screen.

Why: A player who turns the phone mid-game should not lose or disrupt their game.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0160-game-room/outbox/settled.md, entry s3-03-a-game-keeps-its-field, PRD #160
Merged: @pierrederval, 2026-09-27, PR #161

## P-PRODUCT-32

In the arcade games, what a player sees reflects the game's actual rules, so a change to the rules never leaves the screen telling a different story.

Why: The person asked that the top row pay most; tying the layout to the values keeps that promise when the scoring changes.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0160-game-room/outbox/settled.md, entry s3-04-rows-follow-the-close-values, PRD #160
Merged: @pierrederval, 2026-09-27, PR #161

## P-PRODUCT-33

A person who leaves a workspace takes their game record with them; nothing of theirs stays on show to the crew.

Why: A departed person should not keep a public presence in a space they no longer belong to, and removing a member should never be blocked by leftover data.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0160-game-room/outbox/settled.md, entry s5-01-scores-leave-with-the-player, PRD #160
Merged: @pierrederval, 2026-09-27, PR #161

## P-PRODUCT-35

A player is always told about a game they unlocked, even when they climbed past its unlock level between two visits.

Why: Returning players and the demo guest skip levels, and a game that opened silently would never be announced.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0160-game-room/outbox/settled.md, entry s6-02-levels-climbed-between-visits, PRD #160
Merged: @pierrederval, 2026-09-27, PR #161

## P-PRODUCT-36

The app never shows a guessed cost; what it cannot price from its own list stays blank.

Why: A cost estimated from a similar model looks exact but may be wrong, so people would trust a number nobody checked.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0144-question-history/outbox/settled.md, entry s1-03-price-table-values, PRD #144
Merged: @pierrederval, 2026-09-27, PR #147

## P-PRODUCT-37

A person's choice always outranks the model's guess; the model only fills what nobody has decided.

Why: People must trust that what they sorted stays sorted, and the app holds no key that could write over them.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0144-question-history/outbox/settled.md, entry s3-02-model-guess-never-overrides, PRD #144
Merged: @pierrederval, 2026-09-27, PR #147

## P-PRODUCT-38

A person's name or email address is shown only to people who share a workspace with them, never to anyone outside it.

Why: Members need a recognisable label to share questions with each other, but outsiders must not learn who belongs to a workspace.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0144-question-history/outbox/settled.md, entry s4-01-teammates-named-by-email, PRD #144
Merged: @pierrederval, 2026-09-27, PR #147

## P-PRODUCT-39

Every way into the game's menu behaves the same, so a player never misses a celebration because of the route they took.

Why: A deep link that skipped the level-up would make the celebration depend on navigation, not on the player's progress.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0238-game-app-switch/outbox/settled.md, entry s1-02-level-up-before-menu-link, PRD #238
Merged: @pierrederval, 2026-09-27, PR #239

## P-PRODUCT-40

A link into the game never lands a person somewhere the home address would not take them.

Why: So a person always reaches the screen meant for them, never a menu they cannot use.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0238-game-app-switch/outbox/settled.md, entry s1-03-menu-link-without-galaxy, PRD #238
Merged: @pierrederval, 2026-09-27, PR #239

## P-PRODUCT-41

While the arcade asks a person a question, the game never moves on beneath it; declining leaves them on the screen they were on.

Why: A person who says no should find the same screen they left, not one that changed while they were deciding.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0238-game-app-switch/outbox/settled.md, entry s3-02-timed-screens-wait-under-confirm, PRD #238
Merged: @pierrederval, 2026-09-27, PR #239

## P-PRODUCT-42

A page-wide keyboard shortcut in the game never takes over a control that has the focus; the focused control keeps its own meaning.

Why: Keyboard and assistive-technology users must be able to rely on Enter activating what they focused, not something else.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0261-home/outbox/settled.md, entry s3-02-enter-on-focused-controls, PRD #261
Merged: @pierrederval, 2026-09-27, PR #263

## P-PRODUCT-43

An owner can only pick a fleet mascot from a fixed list of fleet characters the game already draws; arbitrary keys are never stored.

Why: Rejecting unknown keys at the database means the app never has to guess or fall back to a stand-in picture.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0400-own-fleets/outbox/settled.md, entry s1-01-mascot-choices, PRD #400
Merged: @pierrederval, 2026-09-28, PR #403

## P-PRODUCT-44

A fleet's key never changes once made and never names more than one fleet, retired fleets included.

Why: Anything that points at a fleet by its key must keep reaching that fleet and never be silently redirected to a newer one.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0400-own-fleets/outbox/settled.md, entry s1-03-fleet-key-from-label, PRD #400
Merged: @pierrederval, 2026-09-28, PR #403

## P-PRODUCT-45

In the game, a person can always reach the way forward from an empty state; hiding an empty view never hides the invitation to fill it.

Why: If both the fleet step and the menu entry vanished, owners and members would never learn how to set fleets up.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0400-own-fleets/outbox/settled.md, entry s2-01-fleets-menu-with-none, PRD #400
Merged: @pierrederval, 2026-09-28, PR #403

## P-PRODUCT-46

In the game, a player is never left on a screen with no way forward; when no choice exists, they play on as they are.

Why: A pick screen with nothing to pick is a dead end, and a fleet is optional, so blocking play there would lock a player out.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0400-own-fleets/outbox/settled.md, entry s2-02-disbanded-with-no-fleets, PRD #400
Merged: @pierrederval, 2026-09-28, PR #403

## P-PRODUCT-47

A count on the dashboard always agrees with the list it summarises, and each question counts once, however many ways it reaches a person.

Why: A tile that disagrees with the list beside it, or counts one question twice, misleads a person about how much is waiting.
Decided: @pierrederval, 2026-10-07
Source: .omni-loop/delivery/shipped/0657-snappy-pages/outbox/settled.md, entry s2-02-waiting-count-from-the-shared-list, PRD #657
Merged: @pierrederval, 2026-09-29, PR #664

## P-PRODUCT-48

The app never offers a link that leads only to a page with nothing to show.

Why: A click that ends on an empty 'not in this workspace' page wastes the person's time and reads as a broken link.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0698-person-profile/outbox/settled.md, entry s1-01-chip-links-members-only, PRD #698
Merged: @pierrederval, 2026-09-29, PR #699

## P-PRODUCT-49

A count that is a link opens exactly the items it counted, never a wider or different set.

Why: A person who follows a number should see what that number described, so the count and the list never tell different stories.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0698-person-profile/outbox/settled.md, entry s3-02-profile-stage-links, PRD #698
Merged: @pierrederval, 2026-09-29, PR #699

## P-PRODUCT-50

Narrowing a list to a person means the same thing whoever that person is, you included.

Why: A filter that changes meaning with the person chosen would make the same list tell different stories about the same work.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0698-person-profile/outbox/settled.md, entry s4-01-prd-opener-rule, PRD #698
Merged: @pierrederval, 2026-09-29, PR #699

## P-PRODUCT-51

A person's profile shows the work that actually moved in the chosen period, not only the work begun in it.

Why: Long-running work that moves this week is part of the person's recent contribution, and it matches how the lists already sort by latest activity.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0698-person-profile/outbox/settled.md, entry s5-01-profile-work-period-by-activity, PRD #698
Merged: @pierrederval, 2026-09-29, PR #699

## P-PRODUCT-52

A view about one workspace shows only that workspace's work; anything spanning more workspaces is reached deliberately.

Why: So a workspace's profile stays consistent with its board and never mixes in work from other workspaces unasked.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0698-person-profile/outbox/settled.md, entry s5-02-profile-work-one-workspace, PRD #698
Merged: @pierrederval, 2026-09-29, PR #699

## P-PRODUCT-53

In the arcade games, play never resumes on its own after a setback; the player always chooses when to go again.

Why: A player who just lost a life should never be thrown back into play before they are ready.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0817-super-omni-world/outbox/settled.md, entry s2-01-ready-screen-after-a-life-lost, PRD #817
Merged: @pierrederval, 2026-09-30, PR #818

## P-PRODUCT-54

In the arcade games, a run never ends by a route that loses its score; every way a game can end saves the score reached.

Why: A player should never lose a score they earned because of the route they took out of a game.
Decided: @pierrederval, 2026-10-07
Source: .omni-loop/delivery/shipped/0817-super-omni-world/outbox/settled.md, entry s3-01-stage-clear-goes-on, PRD #817
Merged: @pierrederval, 2026-09-30, PR #818

## P-PRODUCT-55

Jev never appears switched on when it cannot run; its on state and every decision follow from whether a key is actually stored.

Why: A separate switch could show Jev or a decision as on with no key behind it, telling owners and members something that is not true.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0812-jev-decisions/outbox/settled.md, entry s1-02-jev-on-means-key-stored, PRD #812
Merged: @pierrederval, 2026-09-30, PR #814

## P-PRODUCT-56

A call that produced no answer is never scored as agreement or disagreement; it is left out of the comparison, not counted against either side.

Why: Counting failures as disagreements would make the agreement rate measure outages rather than judgement, misleading anyone comparing Jev with the old way.
Decided: @pierrederval, 2026-10-07
Source: .omni-loop/delivery/shipped/0812-jev-decisions/outbox/settled.md, entry s4-01-agreement-counts-only-answered-calls, PRD #812
Merged: @pierrederval, 2026-09-30, PR #814

## P-PRODUCT-57

A repository's spec is always judged against one workspace's business, chosen the same way every time.

Why: Mixing or switching between workspaces' claims would make the check's verdict unpredictable and unfair to the repository's owners.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0839-canon-check/outbox/settled.md, entry s1-01-app-read-workspace-choice, PRD #839
Merged: @pierrederval, 2026-09-30, PR #840

## P-PRODUCT-58

An agent's link never reaches further than the member's own read would; it grants no access the person does not already have.

Why: So handing a link to an agent never widens what the workspace exposes, and the link and the member always see the same repositories.
Decided: @pierrederval, 2026-10-07
Source: .omni-loop/delivery/shipped/0855-agent-connect/outbox/settled.md, entry s1-01-token-repo-scope, PRD #855
Merged: @pierrederval, 2026-10-01, PR #856

## P-PRODUCT-59

Each product owns its own Statement and Never list, and another product's lines never shift or claim its numbers.

Why: People cite Never lines by number, so numbering must stay local to a product and stable once cited.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0871-product-constituents/outbox/settled.md, entry s1-02-statement-shape-and-never-numbers, PRD #871
Merged: @pierrederval, 2026-10-01, PR #874

## P-PRODUCT-60

A check turns red only on a finding it can show. A model's judgement may confirm or clear that finding, but never raises one on its own.

Why: Every red can then be checked by a person against quoted text, rather than taken on a model's word.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0871-product-constituents/outbox/settled.md, entry s5-02-jev-broken-without-quote-is-not-red, PRD #871
Merged: @pierrederval, 2026-10-01, PR #874

## P-PRODUCT-61

Work that installs a part of the code always comes after the work that changes that part and that it waits on, never alongside it; work that does not wait on the change may go at the same time.

Why: Work that builds on a part that is not yet finished would rest on ground that may still change, while holding back unrelated work gains nothing.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1089-repo-flow/outbox/settled.md, entry s3-01-plan-rules-order-and-reach, PRD #1089
Merged: @pierrederval, 2026-10-06, PR #1090

## P-PRODUCT-62

Who may change how a product is presented always follows who may edit that product's business, never a separate grant.

Why: One source of edit rights means presentation and business can never drift apart in who controls them.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/0859-pitch/outbox/settled.md, entry s1-02-every-member-edits-the-look, PRD #859
Merged: @pierrederval, 2026-10-06, PR #860

## P-PRODUCT-63

Care spends a fix attempt only on what it has confirmed; an unreadable dependency never triggers work on a guess.

Why: Fix attempts are limited, and acting on a guessed state wastes them or fixes the wrong thing, while a dependency confirmed dead no longer justifies waiting.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1118-mega-care-bug-fix/outbox/settled.md, entry s1-01-waits-on-closed-or-unreadable, PRD #1118
Merged: @pierrederval, 2026-10-06, PR #1119

## P-PRODUCT-64

The care list shows a bug's fixes only from what the bug's plan and the code host actually record, never a guessed or not-yet-existing pull request.

Why: So a person looking after a bug sees real work only, and nothing missing or invented is presented as a fix.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1118-mega-care-bug-fix/outbox/settled.md, entry s1-02-care-list-reads-bug-fix-plan, PRD #1118
Merged: @pierrederval, 2026-10-06, PR #1119

## P-PRODUCT-65

Waiting on a person holds back only the PRD that waits, never the rest of the loop, and a loop that has ended is final.

Why: One open question should not stall unrelated work, and a fresh run with its own ledger keeps each loop's history clear.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1139-loop-drive/outbox/settled.md, entry s2-02-loop-park-and-stop, PRD #1139
Merged: @pierrederval, 2026-10-07, PR #1142

## P-PRODUCT-66

Every member page treats a signed-out visitor the same way: it asks them to sign in, and shows demo content only in the app's demo mode.

Why: A visitor should never get a different experience depending on which member page they reached first.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1139-loop-drive/outbox/settled.md, entry s5-02-loop-page-signed-out, PRD #1139
Merged: @pierrederval, 2026-10-07, PR #1142

## P-PRODUCT-67

Watching a repository's loops on the Omni page never depends on also sharing its PRD documents; each kind of sending stands on its own.

Why: A team can follow its loops without being made to send documents it chose to keep back.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1139-loop-drive/outbox/settled.md, entry s4-01-loop-push-off-switch, PRD #1139
Merged: @pierrederval, 2026-10-07, PR #1142

## P-PRODUCT-68

In the game, every personal credit counts the same way: it scores for the person and for their fleet, and it is withdrawn when the PRD it came from is lost.

Why: Fleet rankings should reflect every member's contribution consistently, and no kind of credit should survive the loss of the work that earned it.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1180-answers-earn-points/outbox/settled.md, entry s1-01-answers-pay-the-fleet-too, PRD #1180
Merged: @pierrederval, 2026-10-07, PR #1181

## P-PRODUCT-69

In the game, every question a crew member answers pays them, whatever work it belongs to, and only the people the dashboards list are paid.

Why: Answers on fixes, spikes and unnumbered drafts are real work too, and the score never pays people no longer part of the crew.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1180-answers-earn-points/outbox/settled.md, entry s1-03-which-answers-are-paid, PRD #1180
Merged: @pierrederval, 2026-10-07, PR #1181

## P-PRODUCT-70

In the game, a contributor is credited under the name the code host gives them; a valid name is never refused for how it is spelt.

Why: Refusing capitalised logins would silently stop crediting real members, such as the 12 in the organisation, with every new point.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1180-answers-earn-points/outbox/settled.md, entry s3-01-capital-login-skipped, PRD #1180
Merged: @pierrederval, 2026-10-07, PR #1181

## P-PRODUCT-71

In the game, a settle's credit is never lost or given to no one because of a malformed name; it waits until it can go to the right person.

Why: Closing a settle on no one would destroy earned credit for good, while waiting costs nothing and keeps the board honest.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1180-answers-earn-points/outbox/settled.md, entry s3-02-dotted-approver-waits, PRD #1180
Merged: @pierrederval, 2026-10-07, PR #1181

## P-PRODUCT-72

A roadmap belongs to its workspace, not to the person who first sent it, so every member can keep it current.

Why: Several people often drive one roadmap, and its page must stay current whoever pushed last.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1162-roadmap/outbox/settled.md, entry s2-02-roadmap-any-member-pushes, PRD #1162
Merged: @pierrederval, 2026-10-07, PR #1163

## P-PRODUCT-73

A roadmap stays valid as its projects ship; shipping a project never makes the roadmap that planned it fail its check.

Why: Otherwise every roadmap would fail as soon as its first project merged, forcing an edit on each ship.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1162-roadmap/outbox/settled.md, entry s4-02-shipped-prd-still-counts, PRD #1162
Merged: @pierrederval, 2026-10-07, PR #1163

## P-PRODUCT-74

A roadmap in a plan repository always says which repositories each project's work lands in, never leaving it to be assumed.

Why: With several repositories in play, a project with no named repository would be sent to a guessed place.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1162-roadmap/outbox/settled.md, entry s4-03-repos-column-and-source, PRD #1162
Merged: @pierrederval, 2026-10-07, PR #1163

## P-PRODUCT-75

A roadmap shows each piece's standing only from what the code host records; when the host cannot be read, nothing is sent rather than a guessed state.

Why: People plan around the roadmap, so a guessed or stale state would mislead them about what is waiting and on what.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1162-roadmap/outbox/settled.md, entry s6-01-roadmap-push-reads-the-prs, PRD #1162
Merged: @pierrederval, 2026-10-07, PR #1163

## P-PRODUCT-76

The loop never launches an agent for a step with nothing to start, and never launches the same running step twice.

Why: Launching an agent only to wait spends tokens for nothing, and a second launch of a running step duplicates the work.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1205-parallel-loop-steps/outbox/settled.md, entry s1-01-steps-only-act, PRD #1205
Merged: @pierrederval, 2026-10-08, PR #1206

## P-PRODUCT-77

The loop never starts a second agent on a PRD someone is already working on; what is running is read from what GitHub actually shows.

Why: Two agents on one PRD would collide, and GitHub is the only shared record of who is working where.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1205-parallel-loop-steps/outbox/settled.md, entry s1-02-running-read, PRD #1205
Merged: @pierrederval, 2026-10-08, PR #1206

## P-PRODUCT-78

The loop never runs two steps on the same work at once, even before the code host shows the first one running.

Why: Two steps on one PRD or one path collide and waste work; GitHub lags behind what the session has just started.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1205-parallel-loop-steps/outbox/settled.md, entry s2-01-unseen-step-holds-pool, PRD #1205
Merged: @pierrederval, 2026-10-08, PR #1206

## P-PRODUCT-79

A session always shows the work it is actually on now, not merely the work it touched last.

Why: The branch is where the work is happening, so showing older recorded work would mislead the person about what the session is doing.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1208-session-hud/outbox/settled.md, entry s2-01-branch-before-record, PRD #1208
Merged: @pierrederval, 2026-10-08, PR #1210

## P-PRODUCT-80

The status line keeps the links of any unfinished work current, and spends no refresh on work that is finished.

Why: A person reading the status line during review or a fix needs links that still lead where the work now is, not only where the board is kept.
Decided: @pierrederval, 2026-10-09
Source: .omni-loop/delivery/shipped/1208-session-hud/outbox/settled.md, entry s5-03-links-refresh-for-any-live-work, PRD #1208
Merged: @pierrederval, 2026-10-08, PR #1210

## P-PRODUCT-81

Only a confirmed entry of a repository's own knowledge is held to that repository's law requirements; an unconfirmed entry or another repository's copy is not.

Why: An entry nobody has confirmed is not a law yet, and a copied knowledge base answers to the choices of the repository it came from.
Source: .omni-loop/delivery/shipped/1342-laws-with-their-test/outbox/settled.md, entry s1-01-require-proof-skips-proposed-and-copies, PRD #1342
Decided: @pierrederval, 2026-10-10
Merged: @pierrederval, 2026-10-10, PR #1343

## P-PRODUCT-86

In the arcade games, an endless mode never becomes impossible; every wave a player meets can be passed, however long the run lasts.

Why: A run that grows unbeatable ends unfairly, and a ceiling is the only way a check can prove every wave stays passable.
Source: .omni-loop/delivery/shipped/1633-omni-duet/outbox/settled.md, entry s4-02-endless-waves-from-chapter-four-rows, PRD #1633
Decided: @pierrederval, 2026-10-21
Merged: @martl-vertuoza, 2026-10-11, PR #1636

## P-PRODUCT-87

An approval request keeps waiting on the person asked until the PRD is actually approved; time passing alone never clears it.

Why: A request that vanished on a timer would silently drop work someone is still waiting on, and a missing opener should never block asking.
Source: .omni-loop/delivery/shipped/1322-approval-handshake/outbox/settled.md, entry s2-03-who-the-author-is-and-when-a-request-stops-waiting, PRD #1322
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-09, PR #1324

## P-PRODUCT-88

When a person turns phone alerts off, the choice holds for the person, never for one device; no device is alerted after they said stop.

Why: Someone who silences alerts expects silence, not alerts arriving on another device they forgot was subscribed.
Source: .omni-loop/delivery/shipped/1322-approval-handshake/outbox/settled.md, entry s9-02-phone-alerts-off-is-per-person, PRD #1322
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-09, PR #1324

## P-PRODUCT-89

A waiting terminal never hears a cancelled approval as if it still held, and a reconnect never repeats or skips what it was told.

Why: The kit ends a wait on the first approval it hears, so a voided approval replayed would end a wait wrongly.
Source: .omni-loop/delivery/shipped/1322-approval-handshake/outbox/settled.md, entry s3-01-what-the-stream-replays-and-its-event-ids, PRD #1322
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-09, PR #1324

## P-PRODUCT-90

An approver is told once about each push that voids their approval, and that one message names everything the push changed.

Why: So the approver knows exactly what changed without being flooded with repeated alerts about a single push.
Source: .omni-loop/delivery/shipped/1322-approval-handshake/outbox/settled.md, entry s6-01-one-void-per-changed-file-one-alert-per-push, PRD #1322
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-09, PR #1324

## P-PRODUCT-91

An unreadable approver list never takes the approval action away from a member; the server alone decides who may approve.

Why: A failed read should not block the people who are asked, and the server's check keeps anyone else from approving.
Source: .omni-loop/delivery/shipped/1322-approval-handshake/outbox/settled.md, entry s7-01-approvers-unread-shows-approve, PRD #1322
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-09, PR #1324

## P-PRODUCT-92

A terminal token always acts in exactly one workspace, chosen the same predictable way every time.

Why: A person in several workspaces must be able to tell where their terminal acts, so its work never lands in an unexpected workspace.
Source: .omni-loop/delivery/shipped/1628-cloud-sign-in/outbox/settled.md, entry s1-02-token-workspace, PRD #1628
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-12, PR #1629

## P-PRODUCT-93

A person's terminal sign-in is seen only by them and by those who may revoke it, never by the wider crew.

Why: Terminal tokens are personal credentials, unlike shared business links, so showing them to every member would expose access that is not theirs.
Source: .omni-loop/delivery/shipped/1628-cloud-sign-in/outbox/settled.md, entry s1-03-who-sees-tokens, PRD #1628
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-12, PR #1629

## P-PRODUCT-94

A legal entry may cite its source the way the law is actually cited, by link or by name, never forced into one form.

Why: Many laws are cited by name and article and have no single stable link, so requiring a link would refuse real, correct citations.
Source: .omni-loop/delivery/shipped/1795-product-knowledge-page/outbox/settled.md, entry s1-01-legal-source-free-text, PRD #1795
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-16, PR #2032

## P-PRODUCT-95

Every Legal entry always has a person who answers for it, and nobody becomes its owner without having written, proposed or been named for it.

Why: An entry no one answers for goes stale, and making someone answer for work they never touched shifts responsibility without their say.
Source: .omni-loop/delivery/shipped/1795-product-knowledge-page/outbox/settled.md, entry s1-02-legal-entry-owner-default, PRD #1795
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-16, PR #2032

## P-PRODUCT-96

Someone who has left a team keeps no say over its work, and a departure never leaves the work with nobody able to decide.

Why: Leaving a former member in charge would either hand them lasting power or freeze decisions until someone noticed.
Source: .omni-loop/delivery/shipped/1795-product-knowledge-page/outbox/settled.md, entry s1-03-named-owner-who-left, PRD #1795
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-16, PR #2032

## P-PRODUCT-97

The knowledge history records every change to who answers for a product's knowledge, not only changes to its entries.

Why: People rely on the history to see who was responsible when, and a silent change of owner would hide accountability.
Source: .omni-loop/delivery/shipped/1795-product-knowledge-page/outbox/settled.md, entry s1-04-naming-an-owner-is-logged, PRD #1795
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-16, PR #2032

## P-PRODUCT-100

Making one choice on a view never silently undoes another choice the person already made there.

Why: A person should be able to combine their choices, such as a PRD and a repository, without having to redo the first one.
Source: .omni-loop/delivery/shipped/2129-constellation-tab/outbox/settled.md, entry s2-01-filter-and-star-together, PRD #2129
Decided: @pierrederval, 2026-10-21
Merged: @pierrederval, 2026-10-17, PR #2130

## P-PRODUCT-101

A PRD's timeline dates each milestone from when it actually happened, as GitHub or the page records it, never from when the kit happened to notice it.

Why: Durations and medians on the board would otherwise measure the sync's schedule instead of the work.
Source: .omni-loop/delivery/shipped/2370-prd-timeline/outbox/settled.md, entry s1-03-what-dates-a-lane, PRD #2370
Merged: @pierrederval, 2026-10-22, PR #2371
Proposed: harvest 2026-10-22

## P-PRODUCT-102

A PRD's timeline counts every pull request its work runs through, so a PRD is never shown done while one of them is still open.

Why: People read the timeline to know when a PRD is really finished. Leaving out a pull request that is still open would show it done too early.
Source: .omni-loop/delivery/shipped/2370-prd-timeline/outbox/settled.md, entry s4-02-plan-repository-own-lane, PRD #2370
Merged: @pierrederval, 2026-10-22, PR #2371
Proposed: harvest 2026-10-22

## P-PRODUCT-103

A job an app sends with an API key stays that app's from start to end: whoever steps in, the jobs that carry it on are followed under the same key.

Why: An app that sends work through the API keeps following it without opening the page; a thread that changed owner when a person answered would drop out of the app's sight halfway.
Source: .omni-loop/delivery/shipped/2425-api-key-job-control/outbox/settled.md, entry s1-02-resume-stays-the-keys, PRD #2425
Proposed: write-back 2026-10-23

## P-PRODUCT-98

A stand-in always covers for one named person, so it is never unclear whose place it takes.

Why: A team has many members, so a stand-in for a team would leave unclear whom it replaces and when it should act.
Source: .omni-loop/delivery/shipped/1794-owner-escalation/outbox/settled.md, entry s1-01-delegate-entry-shape, PRD #1794
Merged: @pierrederval, 2026-10-17, PR #1983
Proposed: harvest 2026-10-17

## P-PRODUCT-99

The waiting list never claims a person was asked about a question before they were actually told.

Why: People rely on the list to know who has really been reached; an overstated escalation hides that nobody was told.
Source: .omni-loop/delivery/shipped/1794-owner-escalation/outbox/settled.md, entry s3-01-record-keeps-the-sweeps-step, PRD #1794
Merged: @pierrederval, 2026-10-17, PR #1983
Proposed: harvest 2026-10-17

## P-PRODUCT-115

The app only offers a skill to allow when a runner can actually find it and allowing it is possible; it never offers a choice that would be refused.

Why: Showing skills that cannot be found or allowed would invite choices that silently fail or are refused by the database.
Source: .omni-loop/delivery/shipped/2313-runner-repo-skills/outbox/settled.md, entry s3-02-s3-which-folders-are-skills, PRD #2313
Merged: @pierrederval, 2026-10-21, PR #2316
Proposed: harvest 2026-10-22

## P-PRODUCT-104

Adding a way to group the knowledge never hides a law from an agent; a repository that has not adopted the grouping sees every law it saw before.

Why: Agents must keep seeing every law that binds them, whether or not a repository has drawn its map.
Source: .omni-loop/delivery/shipped/2346-knowledge-by-domain-and-layer/outbox/settled.md, entry s3-01-unmapped-governs-applies, PRD #2346
Merged: @pierrederval, 2026-10-22, PR #2348
Proposed: harvest 2026-10-22

## P-PRODUCT-105

The knowledge shown for a change never leaves a rule unseen merely because the map cannot place it.

Why: A rule tagged only with layers no file maps to would otherwise never be shown, so agents would never be bound by it.
Source: .omni-loop/delivery/shipped/2346-knowledge-by-domain-and-layer/outbox/settled.md, entry s3-02-what-stays-global, PRD #2346
Merged: @pierrederval, 2026-10-22, PR #2348
Proposed: harvest 2026-10-22

## P-PRODUCT-106

The Omni page never opens a pull request for a settings change that every repository's sync would then skip.

Why: A merged change that the sync silently ignores misleads the owner and leaves every repository out of step with what was approved.
Source: .omni-loop/delivery/shipped/2417-tech-defaults/outbox/settled.md, entry s7-03-edit-whole-page-text, PRD #2417
Merged: @pierrederval, 2026-10-23, PR #2479
Proposed: harvest 2026-10-23

## P-PRODUCT-107

A runner never loses a saved job silently; whatever it removes to stay within its budget is recorded where the person can see it.

Why: A person resuming work must be able to tell lost work from missing work, rather than finding a save gone with no trace.
Source: .omni-loop/delivery/shipped/2809-unlosable-jobs/outbox/settled.md, entry s2-01-budget-drops-the-bundle, PRD #2809
Merged: @pierrederval, 2026-11-14, PR #2810
Proposed: harvest 2026-11-14

## P-PRODUCT-108

A job's unfinished work is never thrown away because saving it failed; what remains is kept and the failure is recorded beside it.

Why: The feature exists so jobs are not lost; deleting the only copy when a save breaks would silently lose work.
Source: .omni-loop/delivery/shipped/2809-unlosable-jobs/outbox/settled.md, entry s2-03-failed-save-keeps-folder, PRD #2809
Merged: @pierrederval, 2026-11-14, PR #2810
Proposed: harvest 2026-11-14

## P-PRODUCT-109

A person's request to stop a job is never undone by the loop's own recovery; nothing restarts work someone asked to stop.

Why: Automatic recovery that overrides a cancel would run work a person chose to stop, wasting resources and breaking their trust in stopping.
Source: .omni-loop/delivery/shipped/2809-unlosable-jobs/outbox/settled.md, entry s1-02-cancel-asked-not-resumed, PRD #2809
Merged: @pierrederval, 2026-11-14, PR #2810
Proposed: harvest 2026-11-14

## P-PRODUCT-110

A lost job's saved work is never passed over while the machine holding it can still hand it back; once that machine is gone, the job goes on elsewhere and says what was left behind.

Why: Resuming without the saved work throws it away, while waiting on a vanished machine would stall the job forever.
Source: .omni-loop/delivery/shipped/2809-unlosable-jobs/outbox/settled.md, entry s5-03-keeper-runner-routing, PRD #2809
Merged: @pierrederval, 2026-11-14, PR #2810
Proposed: harvest 2026-11-14

## P-PRODUCT-111

The app never offers an action that would queue the same job's work a second time beside a chain already carrying it.

Why: Two chains doing the same work waste runners and can write conflicting results that people then have to untangle.
Source: .omni-loop/delivery/shipped/2809-unlosable-jobs/outbox/settled.md, entry s7-01-lost-job-offers-no-button-while-resuming, PRD #2809
Merged: @pierrederval, 2026-11-14, PR #2810
Proposed: harvest 2026-11-14

## P-PRODUCT-112

A mission can begin from a single line; the kit never forces in detail nobody has given yet, nor fills it with a placeholder.

Why: A placeholder sign would pose as a real measure, and demanding one would stop a one-line mission being one line.
Source: .omni-loop/delivery/shipped/2842-missions/outbox/settled.md, entry s2-02-brief-allows-no-measure, PRD #2842
Merged: @pierrederval, 2026-11-14, PR #2843
Proposed: harvest 2026-11-14

## P-PRODUCT-113

Updating what a mission works toward never stops, restarts or reassigns the mission; only a person's explicit action changes whether it runs.

Why: People refine a running mission's brief often, and an edit should never silently pause it, hand it to someone else or shift its schedule.
Source: .omni-loop/delivery/shipped/2842-missions/outbox/settled.md, entry s2-04-push-updates-running-brief, PRD #2842
Merged: @pierrederval, 2026-11-14, PR #2843
Proposed: harvest 2026-11-14

## P-PRODUCT-114

A mission never retries stopped work on its own; only a person's deliberate action brings a stopped PRD back.

Why: Re-sending failed or cancelled work automatically would spend runs on a guess and override the person who stopped it.
Source: .omni-loop/delivery/shipped/2842-missions/outbox/settled.md, entry s4-03-a-stopped-prd-comes-back-by-hand, PRD #2842
Merged: @pierrederval, 2026-11-14, PR #2843
Proposed: harvest 2026-11-14

## P-PRODUCT-129

A mission paused by a token budget waits exactly as long as some cap still has no room, never longer and never less.

Why: People need to trust that a budget pause neither silently overspends nor holds work after room has been made.
Source: .omni-loop/delivery/shipped/3040-token-budget/outbox/settled.md, entry s1-01-budget-edge-rules, PRD #3040
Merged: @pierrederval, 2026-11-18, PR #3042
Proposed: harvest 2026-11-18

## P-PRODUCT-127

A bug report the loop files in public never carries anything that identifies a workspace, its people or its code.

Why: Reports go to a public tracker, so a leaked path, login or repository name would expose a private workspace to anyone.
Source: .omni-loop/delivery/shipped/2980-mission-repairs/outbox/settled.md, entry s1-02-public-report-scrubs-wide-and-strict-record, PRD #2980
Merged: @pierrederval, 2026-11-17, PR #2981
Proposed: harvest 2026-11-17

## P-PRODUCT-128

A mission never waits on work that no job is left to finish; it records what was not done and moves on.

Why: Waiting on a draft nobody will mark ready would hold the PRD with nothing at work.
Source: .omni-loop/delivery/shipped/3001-qa-turn/outbox/settled.md, entry s4-03-draft-fix-is-not-fixed, PRD #3001
Merged: @pierrederval, 2026-11-17, PR #3002
Proposed: harvest 2026-11-17

## P-PRODUCT-130

A mission is judged stuck only by whether its PRDs' work actually moves, never by the mission's own coordinating jobs.

Why: Counting committees, planners or repairs would pause or stop missions for work that is not progress, misleading the people who answer stuck questions.
Source: .omni-loop/delivery/shipped/3065-mission-retros/outbox/settled.md, entry s4-02-what-the-stuck-count-counts, PRD #3065
Merged: @pierrederval, 2026-11-19, PR #3066
Proposed: harvest 2026-11-19

## P-PRODUCT-131

A delivered mission's retros are never silently lost; each one is either written down or recorded as skipped, with the reason.

Why: People rely on a mission's retros to learn from it, so a missing retro must be visible and explained, never quietly absent.
Source: .omni-loop/delivery/shipped/3065-mission-retros/outbox/settled.md, entry s4-03-milestone-retros-run-and-shape, PRD #3065
Merged: @pierrederval, 2026-11-19, PR #3066
Proposed: harvest 2026-11-19

## P-PRODUCT-139

A bug fix's reproduction proves the bug with tests alone, and the fix's own record never makes a valid reproduction fail the check.

Why: Fixes commit their record with their reproduction; refusing it would fail every honest fix while proving nothing more about the bug.
Source: .omni-loop/delivery/shipped/3606-bug-fix-evidence-checked/outbox/settled.md, entry s1-01-repro-commit-may-carry-the-record, PRD #3606
Merged: @rossitto23, 2026-12-09, PR #3607
Proposed: harvest 2026-12-09

## P-PRODUCT-140

A bug fix's failing test counts as proof only when the code under test fails, never when the test itself could not run.

Why: A red that comes from a broken test proves nothing about the bug, so accepting it would let an unproven fix through.
Source: .omni-loop/delivery/shipped/3606-bug-fix-evidence-checked/outbox/settled.md, entry s4-01-refused-red-class-order, PRD #3606
Merged: @rossitto23, 2026-12-09, PR #3607
Proposed: harvest 2026-12-09

## P-PRODUCT-141

A bug fix's proof never accepts a red it cannot tie to the named test; when the evidence is unclear, the proof falls back to running the test itself.

Why: Runners do not list the tests of a file that never loaded, so a red there could hide or fake the named test's failure.
Source: .omni-loop/delivery/shipped/3606-bug-fix-evidence-checked/outbox/settled.md, entry s4-02-failure-around-tests-read-as-the-named-one, PRD #3606
Merged: @rossitto23, 2026-12-09, PR #3607
Proposed: harvest 2026-12-09

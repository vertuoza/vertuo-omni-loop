import type { ReactNode } from 'react';
import { Button, Card, DefinitionList, EmptyState, Heading, IconButton, Inline, Kbd, Text } from '@omni/ui';
import { hrefOf, placeWords, rowWords, type Place } from './InboxScreen.model';
import type { InboxRow } from './inbox';

// The Inbox's reading pane (PRD omni-loop-40, s1): a bar with the open item's place and its steps, the
// subject as the heading, then what waits and the link to the item's own page. No control here approves,
// answers or merges. Only a question is answered in the inbox (s2): its bar carries the decision,
// QuestionDecision, and today's answer form is the panel's (InboxScreen.panel.tsx), below the bar.

const OWN_PAGE: Readonly<Record<Exclude<InboxRow['kind'], 'question'>, string>> = {
  approval: 'Open its review',
  outbox: 'Answer it on its PRD',
  review: 'Open the pull request',
  runner: 'Open Runners',
  update: 'Open it',
};

const WHAT_WAITS: Readonly<Record<Exclude<InboxRow['kind'], 'question'>, string>> = {
  approval: 'You approve it on its PRD’s review, where you read what you approve.',
  outbox: 'An agent decided this alone: answer it on its PRD’s Outbox tab.',
  review: 'It waits on you on GitHub.',
  runner: 'Anyone in the workspace can answer these: they are not counted as yours.',
  update: 'News, not a wait: it is not counted.',
};

/** The reader's bar: the place as `2 of 7`, the decision where the inbox decides (a question alone), and
 * the steps that open the previous and the next row. */
export function ReaderBar({ place, onStep, decision = null }: { place: Place; onStep: (key: string) => void; decision?: ReactNode }) {
  const { previous, next } = place;
  return (
    <div role="toolbar" aria-label="The open item">
      <Inline gap="2" justify="between">
        <Text as="span" size="caption" tone="secondary">{placeWords(place)}</Text>
        <Inline gap="2">
          {decision}
          <IconButton icon="chevron-up" label="Previous item" variant="quiet" disabled={previous === null} onClick={() => { if (previous !== null) onStep(previous); }} />
          <IconButton icon="chevron-down" label="Next item" variant="quiet" disabled={next === null} onClick={() => { if (next !== null) onStep(next); }} />
        </Inline>
      </Inline>
    </div>
  );
}

/** The decision in a question's bar: it blocks an agent, ⌘↵ sends the answer drawn below, and `o` opens
 * its own page. It sends nothing itself: the answer goes through the form's own Send, or ⌘↵, as today. */
export function QuestionDecision({ roundId }: { roundId: string }) {
  return (
    <Inline gap="2">
      <Text as="span" size="caption" tone="secondary">Blocking · <Kbd size="small">⌘↵</Kbd> sends</Text>
      <Button variant="quiet" size="sm" href={`/ask/q/${encodeURIComponent(roundId)}`}>Open its page ↗</Button>
      <Kbd size="small">o</Kbd>
    </Inline>
  );
}

/** An item that is not a question, open in the reader: its bar, its subject, what waits and the link to its own page. */
export function ItemReader({ row, now, place, onStep }: { row: Exclude<InboxRow, { kind: 'question' }>; now: number; place: Place | null; onStep: (key: string) => void }) {
  const words = rowWords(row, now);
  return (
    <section className="inbox-reader" aria-label="The open item" data-open={row.key}>
      {place && <ReaderBar place={place} onStep={onStep} />}
      <Card>
        <Heading level="2" size="section">{words.text}</Heading>
        <DefinitionList facts={[
          { id: 'about', label: 'About', value: words.context },
          { id: 'kind', label: 'Kind', value: words.badges.join(' · ') },
          { id: 'waiting', label: 'Waiting', value: words.age },
          { id: 'what', label: 'What waits', value: WHAT_WAITS[row.kind] },
        ]} />
        <Button variant="primary" href={hrefOf(row)} external={row.kind === 'review'}>{OWN_PAGE[row.kind]}</Button>
      </Card>
    </section>
  );
}

/** What the pane says while no item is open: how to start. */
function ReaderNote() {
  return (
    <EmptyState title="Nothing is open." size="inline">
      Press J to move down the list and ↵ to open an item, or click one.
    </EmptyState>
  );
}

/** The pane beside the list: the open item's panel, else the note; nothing while the list is empty. */
export function ReaderSide({ open, listed, panelOf }: { open: InboxRow | null; listed: boolean; panelOf: (row: InboxRow) => ReactNode }) {
  if (open) return <div className="inbox-side">{panelOf(open)}</div>;
  return <div className="inbox-side">{listed && <ReaderNote />}</div>;
}

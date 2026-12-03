'use client';
import type { IconName } from '@omni/design';
import { Badge, Button, EmptyState, Icon, Kbd, Menu, Tag, Text } from '@omni/ui';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import type { QuestionSource } from '../ask/page/AskQuestion';
import { markSeen } from '../waiting/documents';
import { useWaiting, type Waiting } from '../waiting/WaitingProvider';
import { daysOf, inboxOf, type Inbox, type InboxFilter, type InboxRow, type InboxSectionId } from './inbox';
import { drawnSections, hrefOf, inputOf, nextOpen, placeOf, problemsOf, rowWords, unreadCounted, type InboxParts } from './InboxScreen.model';
import { QuestionPanel } from './InboxScreen.panel';
import { ItemReader, ReaderSide } from './InboxScreen.reader';
import './inbox-open.css';
import { actionOf, isTyping, listKey, ownsArrows, type KeyAction } from './keys';

// The Inbox's Open tab (PRD omni-loop-22, s5; PRD omni-loop-39, s2): the filter menu (and its chip while filtered), then one list in sections, each shown
// only when it has an item or a part it reads failed, oldest first inside each (src/inbox/inbox.ts),
// drawn from the app shell's waiting list (no read of its own). From 1280 px the list sits beside the
// panel; below, the list is full width and the open item opens in place under its row. On landing the
// first question is open, else the first decision; the open item is kept by its key across reads, and
// when it leaves (answered here or elsewhere, closed) the next one opens. Each row is a link to the
// item's own page: a plain click opens it in the panel, a click with a modifier opens the page. The
// list's keys (src/inbox/keys.ts) are off in a text field. With nothing counted waiting and every part
// read: "Nothing waits on you.", and the uncounted sections below. Inside a section the rows are grouped by
// the day they came, in the model's order, and each row carries its stage as a plain chip, as the
// inbox-page pattern draws a list (ADR 0019).

const WIDE = '(min-width: 1280px)';

const DAY_MS = 86_400_000;

/** A day group's label, as the inbox-page pattern names it (PRD omni-loop-39, s2): Today, Yesterday, else
 * its date (`Mon 16 Nov`); a run of rows with no time is No date. Days are UTC, as the model counts them. */
export function dayLabel(day: string | null, now: number): string {
  if (day === null) return 'No date';
  const at = Date.parse(day);
  const ago = Math.floor(now / DAY_MS) - Math.floor(at / DAY_MS);
  if (ago <= 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
}

const subscribeWide = (change: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', change);
  return () => { query.removeEventListener('change', change); };
};

/** Whether the list sits beside the panel: from 1280 px; the server draws it so. */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);

type Counts = Pick<Waiting['counts'], 'questions' | 'approvals' | 'outbox' | 'reviews' | 'shared' | 'total'>;

/** The one filter in force, as the address holds it (`?kind=`, `?from=shared`); null when the list is whole. */
export function filterLabel(filter: InboxFilter): string | null {
  if (filter.shared) return 'Shared with me';
  return filter.kind === 'all' ? null : KIND_LABEL[filter.kind];
}

const KIND_LABEL: Record<Exclude<InboxFilter['kind'], 'all'>, string> = { question: 'Questions', approval: 'Approvals', outbox: 'Outbox', review: 'Reviews' };

/** The menu's choices, each a link to the address that holds the filter, with the count it would show. */
export function filterItems(counts: Counts) {
  const item = (id: string, label: string, n: number, href: string) => ({ id, label: `${label} · ${String(n)}`, href });
  return [
    item('all', 'All', counts.total, '/app/inbox'),
    item('question', 'Questions', counts.questions, '/app/inbox?kind=question'),
    item('approval', 'Approvals', counts.approvals, '/app/inbox?kind=approval'),
    item('outbox', 'Outbox', counts.outbox, '/app/inbox?kind=outbox'),
    item('review', 'Reviews', counts.reviews, '/app/inbox?kind=review'),
    item('shared', 'Shared with me', counts.shared, '/app/inbox?from=shared'),
  ];
}

/** The filter menu (PRD omni-loop-39, s3): one button, `Filter`, and while filtered its count, `3 of 7` (what shows of what waits). */
function InboxFilterMenu({ counts, filter, shown }: { counts: Counts; filter: InboxFilter; shown: number }) {
  const on = filterLabel(filter) !== null;
  return <Menu trigger={on ? `Filter · ${String(shown)} of ${String(counts.total)}` : 'Filter'} items={filterItems(counts)} />;
}

/** The filter in force as a removable chip, with Clear all, under the toolbar; nothing while the list is whole (UX-14). */
function InboxFilterChips({ filter }: { filter: InboxFilter }) {
  const label = filterLabel(filter);
  if (label === null) return null;
  return (
    <div role="group" aria-label="Active filters">
      <Tag>{label}</Tag>
      <Button variant="quiet" size="sm" href="/app/inbox" title={`Remove the filter ${label}`}>Clear all</Button>
    </div>
  );
}

/** The pixel icon that anchors a row: what kind of wait it is (a face needs a person, which the waiting list does not name). */
function anchorOf(row: InboxRow): IconName {
  switch (row.kind) {
    case 'question': return 'tone-info';
    case 'approval': return 'check';
    case 'outbox': return 'outbox';
    case 'review': return row.item.kind === 'merge' ? 'roadmap' : row.item.kind === 'law' ? 'settings' : 'prds';
    case 'runner': return 'runners';
    case 'update': return 'home';
  }
}

/** The row's quiet line: "Blocking" in the info role, then the kind as a word, then where it is from. */
function QuietLine({ row, words }: { row: InboxRow; words: ReturnType<typeof rowWords> }) {
  const kinds = words.badges.filter((b) => b !== 'Blocking' && b !== 'Shared').map((b) => (row.kind === 'outbox' ? `Outbox · ${b}` : b));
  const where = row.kind === 'outbox' ? words.context.replace(/ · outbox item$/, '') : words.context;
  const parts = [
    ...(words.badges.includes('Blocking') ? [<span key="blocking" className="inbox-r-flag">Blocking</span>] : []),
    ...kinds.map((k) => <span key={k} className="inbox-r-kind">{k}</span>),
    <span key="where">{where}</span>,
  ];
  return (
    <span className="inbox-r-quiet">
      {parts.map((part, i) => (
        <span key={i} className="inbox-r-part">{i > 0 && <span className="inbox-r-sep" aria-hidden="true">·</span>}{part}</span>
      ))}
    </span>
  );
}

/** One row, on the shared anatomy: an icon, the title, one quiet line, then its stage as a plain chip (the
 * part it belongs to, PRD omni-loop-39) and the age; "✓ Answered" once sent here. */
function Row({ row, now, open, sent, onChoose, onFocus }: { row: InboxRow; now: number; open: boolean; sent: boolean; onChoose: (key: string) => void; onFocus: (key: string) => void }) {
  const words = rowWords(row, now);
  const choose = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onChoose(row.key);
  };
  return (
    <a className="inbox-r" href={hrefOf(row)} data-key={row.key} aria-current={open ? 'true' : undefined} onClick={choose} onFocus={() => { onFocus(row.key); }}>
      <span className="inbox-r-anchor"><span className="inbox-open-icon"><Icon name={anchorOf(row)} /></span></span>
      <span className="inbox-r-main">
        <span className="inbox-r-title">{words.text}</span>
        <QuietLine row={row} words={words} />
      </span>
      <span className="inbox-r-end">
        <Tag>{row.stage}</Tag>
        {sent ? <Badge tone="success">✓ Answered</Badge> : words.age && <span suppressHydrationWarning>{words.age}</span>}
      </span>
    </a>
  );
}

export type InboxOpenViewProps = {
  inbox: Inbox;
  problems: Partial<Record<InboxSectionId, string>>;
  counts: Counts;
  filter: InboxFilter;
  now: number;
  open: string | null;
  sent: ReadonlySet<string>;
  wide: boolean;
  notice: string | null;
  panelOf: (row: InboxRow) => ReactNode;
  onChoose?: (key: string) => void;
  onFocus?: (key: string) => void;
};

/** The Open tab as it draws a given Inbox: what the render tests pin. */
export function InboxOpenView({ inbox, problems, counts, filter, now, open, sent, wide, notice, panelOf, onChoose = () => {}, onFocus = () => {} }: InboxOpenViewProps) {
  const sections = drawnSections(inbox, problems);
  const openRow = inbox.rows.find((r) => r.key === open) ?? null;
  const zero = inbox.count === 0 && !unreadCounted(problems) && filter.kind === 'all' && !filter.shared;
  return (
    <div className="inbox-open">
      <div className="inbox-toolbar">
        <InboxFilterMenu counts={counts} filter={filter} shown={inbox.rows.filter((r) => r.counted).length} />
        {inbox.rows.length > 0 && (
          <span className="inbox-toolbar-end"><Kbd size="small">j</Kbd> <Kbd size="small">k</Kbd> move · <Kbd size="small">↵</Kbd> open · <Kbd size="small">o</Kbd> its page · <Kbd size="small">e</Kbd> clears an update</span>
        )}
      </div>
      <InboxFilterChips filter={filter} />
      {zero && (
        <EmptyState title="Nothing waits on you." action={<Button variant="quiet" href="/app/inbox/workspace">See what waits on others →</Button>}>
          New questions land here the moment an agent asks.
        </EmptyState>
      )}
      <div className={wide ? 'inbox-split' : 'inbox-stack'}>
        <div className="inbox-list">
          {sections.map((section) => (
            <section key={section.id} className="inbox-group" aria-label={section.title} data-section={section.id}>
              <h2 className="inbox-group-head">
                {section.title} <span className="inbox-section-count">{section.counted ? section.rows.length : `${section.rows.length} · not counted`}</span>
              </h2>
              {section.problem && <p className="inbox-problem" role="status">{section.problem}</p>}
              {daysOf(section.rows).map((group, i) => (
                <div key={`${group.day ?? 'none'}-${String(i)}`} role="group" aria-label={dayLabel(group.day, now)} data-day={group.day ?? ''}>
                  <Text as="h3" size="caption" tone="secondary">{dayLabel(group.day, now)}</Text>
                  {group.rows.map((row) => (
                    <div key={row.key} className="inbox-item">
                      <Row row={row} now={now} open={row.key === open} sent={sent.has(row.key)} onChoose={onChoose} onFocus={onFocus} />
                      {!wide && row.key === open && <div className="inbox-inplace">{panelOf(row)}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </section>
          ))}
          {notice && <p className="inbox-notice" role="status">{notice}</p>}
        </div>
        {wide && <ReaderSide open={openRow} listed={inbox.rows.length > 0} panelOf={panelOf} />}
      </div>
    </div>
  );
}

/** Moves the focus to a row of the list, by its key: what J and K do, and what an answer sent does. */
function focusRow(key: string) {
  document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}

/** Once an answer is recorded the next item opens (`nextOpen`), and the focus goes back to the list, on
 * that item's row, through the same `data-key` move as J and K: so J and K go on from there. Returns the
 * mark an answer sets; the move happens once the open item changed. */
function useRefocus(open: string | null, chosen: string | null, setFocus: (key: string | null) => void): () => void {
  const pending = useRef(false);
  useEffect(() => {
    if (!pending.current || open === chosen) return;
    pending.current = false;
    setFocus(open);
    if (open !== null) focusRow(open);
  }, [open, chosen, setFocus]);
  return useCallback(() => { pending.current = true; }, []);
}

const storage = () => window.localStorage;

/** A PRD's new documents, cleared: marked seen in this browser, as opening its page marks them. */
function clearUpdate(row: Extract<InboxRow, { kind: 'update' }>) {
  if (row.item.id.startsWith('docs-')) markSeen(storage, row.item.id.slice('docs-'.length), Date.now());
}

/** What the Open tab reads of the waiting provider. */
const partsOf = (waiting: Waiting): InboxParts => ({
  list: waiting.list, approvals: waiting.approvals, reviews: waiting.reviews, documents: waiting.documents,
  business: waiting.business, runners: waiting.counts.runners, unread: waiting.unread, unreadPrds: waiting.unreadPrds,
});

/** The Open tab, live: the waiting list, the open item, the list's keys and the panel. */
export function InboxOpen({ source, me, filter }: { source: QuestionSource; me: string | null; filter: InboxFilter }) {
  const waiting = useWaiting();
  const wide = useWide();
  const [now, setNow] = useState(() => Date.now());
  const [cleared, setCleared] = useState<ReadonlySet<string>>(() => new Set());
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  const [chosen, setChosen] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const before = useRef<readonly string[]>([]);

  const inbox = useMemo(() => inboxOf(inputOf(partsOf(waiting), now, cleared), filter), [waiting, now, cleared, filter]);
  const open = nextOpen(before.current, inbox, chosen, sent);

  useEffect(() => {
    before.current = inbox.rows.map((r) => r.key);
    if (open !== chosen) setChosen(open);
  }, [inbox, open, chosen]);

  useEffect(() => {
    const tick = setInterval(() => { setNow(Date.now()); }, 30_000);
    return () => { clearInterval(tick); };
  }, []);

  const refocus = useRefocus(open, chosen, setFocus);
  const onSent = useCallback((roundId: string) => {
    refocus();
    setSent((s) => new Set([...s, `question:${roundId}`]));
  }, [refocus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const action = actionOf(listKey(event, isTyping(target), ownsArrows(target)), inbox.rows, focus, open);
      if (!action) return;
      event.preventDefault();
      act(action);
    };
    const act = (action: NonNullable<KeyAction>) => {
      switch (action.kind) {
        case 'focus':
          setFocus(action.key);
          if (action.key !== null) focusRow(action.key);
          return;
        case 'page':
          if (action.external) window.open(action.href, '_blank', 'noopener,noreferrer');
          else window.location.assign(action.href);
          return;
        case 'refuse':
          setNotice(action.words);
          return;
        case 'clear':
          clearUpdate(action.row);
          setCleared((c) => new Set([...c, action.row.key]));
          setNotice('Cleared to Done.');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [inbox, focus, open]);

  const step = (key: string) => { setChosen(key); setFocus(key); setNotice(null); };
  const panelOf = (row: InboxRow): ReactNode => {
    const place = placeOf(inbox.rows, row.key);
    if (row.kind !== 'question') return <ItemReader key={row.key} row={row} now={now} place={place} onStep={step} />;
    if (sent.has(row.key)) return null;
    const words = rowWords(row, now);
    return <QuestionPanel key={row.key} roundId={row.item.id} subject={words.text} context={words.context} place={place} onStep={step} source={source} me={me} onSent={onSent} />;
  };

  return (
    <InboxOpenView
      inbox={inbox}
      problems={problemsOf(waiting.unread, waiting.unreadPrds)}
      counts={waiting.counts}
      filter={filter}
      now={now}
      open={open}
      sent={sent}
      wide={wide}
      notice={notice}
      panelOf={panelOf}
      onChoose={step}
      onFocus={setFocus}
    />
  );
}

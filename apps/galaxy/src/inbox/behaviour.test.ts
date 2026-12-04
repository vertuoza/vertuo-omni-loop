// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../data/supabase-server', () => ({ supabaseEnv: () => ({ url: 'https://db.example', key: 'anon' }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string): never => {
    throw new Error(`redirect:${to}`);
  },
}));

import type { PrdNumber, PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { DEMO_TEAMMATE, demoQuestion, demoQuestionPort } from '../ask/page/demo';
import type { QuestionPort } from '../ask/page/source';
import { readHistoryFilters } from '../ask/page/workspace-history';
import { WaitingProvider } from '../waiting/WaitingProvider';
import type { WaitingApproval, WaitingOutbox, WaitingQuestion, WaitingReview } from '../waiting/waiting';
import { inboxOf, type InboxFilter } from './inbox';
import { inboxViewOf } from './inbox.controller';
import { InboxScreen } from './InboxScreen';
import { checkedWords, countWords, filterOf, inputOf, nextOpen, placeOf, problemsOf, unreadCounted, type InboxParts } from './InboxScreen.model';
import { filterItems, InboxOpen, InboxOpenView } from './InboxScreen.open';
import { QuestionPanel } from './InboxScreen.panel';
import { actionOf, CLEAR_REFUSED, listKey } from './keys';
import { OLD_ADDRESSES, redirectTarget } from './redirects';

// The inbox's behaviour checklist as one file (PRD omni-loop-43, s2): the seven lines of the spec's
// Acceptance criteria, run against the inbox as it is today, through the model, the controller, the
// keys, the redirects and the panel. It reads no stylesheet and no class name, so it stays green when
// the old styles are deleted (s3): that is the proof no behaviour was lost. No GitHub, no Supabase,
// no browser.

afterEach(cleanup);

const NOW = Date.parse('2026-11-22T10:00:00Z');
const MIN = 60_000;
const NONE = { questions: false, outbox: false, documents: false, business: false, approvals: false, reviews: false, runners: false };
const ALL: InboxFilter = { kind: 'all', shared: false };
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const waiting = (id: string, minutesAgo: number, sharedBy: string | null = null): WaitingQuestion => ({
  kind: 'question', id, sessionTitle: `Session ${id}`, question: `Question ${id}?`, askedAt: Date.now() - minutesAgo * MIN, sharedBy,
});
const approval: WaitingApproval = { kind: 'approval', id: 'ap1', prd: 41 as PrdNumber, dossierId: 'dossier-41', title: 'Reusable widget themes', repo: 'acme/widgets', askedAt: NOW - 120 * MIN };
const outboxItem: WaitingOutbox = { kind: 'outbox', id: 'o1', prd: 42 as PrdNumber, dossierId: 'dossier-o', title: 'Export a widget', rank: 'high', question: 'Keep the grid?' };
const review: WaitingReview = { kind: 'review', id: 'r1', prd: 43 as PrdNumber, pr: 310 as PrNumber, repo: 'acme/widgets', since: NOW - 300 * MIN };
const parts = (part: Partial<InboxParts>): InboxParts => ({ list: { questions: [], outbox: [] }, approvals: [], reviews: [], documents: [], business: 0, runners: 0, unread: NONE, unreadPrds: 0, ...part });

const ROUND_ID = demoQuestion(Date.now()).round.id;

/** The Open tab live inside the waiting provider, the demo answering. */
async function inbox(questions: WaitingQuestion[], filter: InboxFilter = ALL) {
  const children = createElement(InboxOpen, { source: { kind: 'demo' }, me: DEMO_TEAMMATE, filter });
  render(createElement(WaitingProvider, { view: { questions, unread: false, source: { kind: 'demo' } }, children }));
  await screen.findAllByRole('radio');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

const press = async (key: string, mods: KeyboardEventInit = {}) => {
  await act(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
const tap = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
};
const focused = () => document.activeElement?.getAttribute('data-key');
const openKey = () => document.querySelector('[data-open]')?.getAttribute('data-open');
const pickEveryQuestion = async () => {
  for (let i = 0; i < demoQuestion(Date.now()).round.questions.length; i++) await press('1');
};

describe('1. Counts', () => {
  it('AC-1: counts questions, approvals, outbox items and reviews, per kind and in total', () => {
    const p = parts({ list: { questions: [waiting('a', 3), waiting('b', 2, 'ada')], outbox: [outboxItem] }, approvals: [approval], reviews: [review] });
    const inbox = inboxOf(inputOf(p, NOW), ALL);
    expect(inbox.count).toBe(5);
    const perKind = (kind: string) => inbox.rows.filter((r) => r.kind === kind).length;
    expect([perKind('question'), perKind('approval'), perKind('outbox'), perKind('review')]).toEqual([2, 1, 1, 1]);
    expect(inbox.sections.map((s) => s.id)).toEqual(['questions', 'decisions', 'reviews']);
  });

  it('AC-1: runner jobs and updates are listed and never counted', () => {
    const p = parts({ list: { questions: [waiting('a', 3)], outbox: [] }, runners: 2, business: 3 });
    const inbox = inboxOf(inputOf(p, NOW), ALL);
    expect(inbox.count).toBe(1);
    expect(inbox.rows.filter((r) => !r.counted).map((r) => r.kind)).toEqual(['runner', 'update']);
    expect(countWords(inbox.count, false)).toBe('1 waits on you');
    expect(countWords(5, false)).toBe('5 wait on you');
  });

  it('AC-1: a kind filter keeps its rows and leaves the count where it was', () => {
    const p = parts({ list: { questions: [waiting('a', 3)], outbox: [outboxItem] }, approvals: [approval] });
    const inbox = inboxOf(inputOf(p, NOW), { kind: 'outbox', shared: false });
    expect(inbox.rows.map((r) => r.kind)).toEqual(['outbox']);
    expect(inbox.count).toBe(3);
  });

  it('AC-1: All clear when none count, and never while a counted part could not be read', () => {
    const p = parts({});
    const inbox = inboxOf(inputOf(p, NOW), ALL);
    expect(inbox.count).toBe(0);
    expect(countWords(0, false)).toBe('Nothing waits on you');
    expect(checkedWords(NOW)).toBe('Checked your questions, approvals, outbox items and reviews at 10:00 UTC.');
    const html = renderToStaticMarkup(createElement(InboxOpenView, {
      inbox, problems: {}, counts: { questions: 0, approvals: 0, outbox: 0, reviews: 0, shared: 0, total: 0 }, filter: ALL, now: NOW,
      open: null, sent: new Set<string>(), layout: 'split', notice: null, panelOf: () => null,
    }));
    expect(text(html)).toContain('Nothing waits on you.');
    const failed = problemsOf({ ...NONE, questions: true }, 0);
    expect(unreadCounted(failed)).toBe(true);
    expect(countWords(0, true)).toBe('Some of what waits on you couldn’t be read');
  });
});

describe('2. Keys', () => {
  const key = (k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean }> = {}) => ({ key: k, ...mods });

  it('AC-2: j, k, o, e and ⌘↵ mean what they meant', () => {
    expect(listKey(key('j'), false)).toEqual({ kind: 'move', by: 1 });
    expect(listKey(key('k'), false)).toEqual({ kind: 'move', by: -1 });
    expect(listKey(key('o'), false)).toEqual({ kind: 'page' });
    expect(listKey(key('e'), false)).toEqual({ kind: 'clear' });
    expect(listKey(key('Enter', { metaKey: true }), false)).toEqual({ kind: 'send' });
    expect(listKey(key('Enter', { ctrlKey: true }), true)).toEqual({ kind: 'send' });
    expect(listKey(key('j'), true)).toBeNull();
  });

  it('AC-2: o opens the item’s own page, and e clears an update but refuses a wait', () => {
    const rows = inboxOf(inputOf(parts({ list: { questions: [waiting('a', 3)], outbox: [] }, business: 1 }), NOW), ALL).rows;
    expect(actionOf({ kind: 'page' }, rows, null, 'question:a')).toEqual({ kind: 'page', href: '/ask/q/a', external: false });
    expect(actionOf({ kind: 'clear' }, rows, null, 'question:a')).toEqual({ kind: 'refuse', words: CLEAR_REFUSED });
    expect(actionOf({ kind: 'clear' }, rows, 'update:business', 'question:a')).toMatchObject({ kind: 'clear' });
  });

  it('AC-2: with the list beside the pane (1100 px), j and k move the focus', async () => {
    window.happyDOM.setViewport({ width: 1100, height: 800 });
    await inbox([waiting(ROUND_ID, 2), waiting('next', 1)]);
    await press('j');
    expect(focused()).toBe('question:next');
    await press('k');
    expect(focused()).toBe(`question:${ROUND_ID}`);
  });

  it('AC-2: below 1024 px, with the list hidden behind an open item, j and k step the open item', async () => {
    window.happyDOM.setViewport({ width: 900, height: 800 });
    const children = createElement(InboxOpen, { source: { kind: 'demo' }, me: DEMO_TEAMMATE, filter: ALL });
    render(createElement(WaitingProvider, { view: { questions: [waiting(ROUND_ID, 3), waiting('mid', 2), waiting('last', 1)], unread: false, source: { kind: 'demo' } }, children }));
    await screen.findAllByRole('radio');
    await tap(document.querySelector('a[data-key="question:last"]') as Element);
    expect(openKey()).toBe('question:last');
    await press('k');
    expect(openKey()).toBe('question:mid');
    await press('k');
    expect(openKey()).toBe(`question:${ROUND_ID}`);
    await tap(screen.getByText('Show the list'));
    expect(screen.queryByText('Hide the list')).not.toBeNull();
  });

  it('AC-2: on a phone the list is alone, a tap opens the item, Back returns to the same row', async () => {
    window.happyDOM.setViewport({ width: 400, height: 800 });
    const children = createElement(InboxOpen, { source: { kind: 'demo' }, me: DEMO_TEAMMATE, filter: ALL });
    render(createElement(WaitingProvider, { view: { questions: [waiting(ROUND_ID, 2), waiting('next', 1)], unread: false, source: { kind: 'demo' } }, children }));
    await screen.findByText('Question next?');
    expect(document.querySelector('[data-open]')).toBeNull();
    await press('j');
    expect(focused()).toBe('question:next');
    await tap(document.querySelector('a[data-key="question:next"]') as Element);
    await screen.findAllByRole('radio');
    expect(openKey()).toBe('question:next');
    await tap(screen.getByText('← Back'));
    expect(document.querySelector('[data-open]')).toBeNull();
    expect(focused()).toBe('question:next');
  });

  it('AC-2: e on a question says Answer it to clear it and leaves the question listed', async () => {
    window.happyDOM.setViewport({ width: 1100, height: 800 });
    await inbox([waiting(ROUND_ID, 2)]);
    await press('e');
    expect(screen.getByText(CLEAR_REFUSED)).not.toBeNull();
    expect(document.querySelector(`[data-key="question:${ROUND_ID}"]`)).not.toBeNull();
  });
});

describe('3. Filters in the address', () => {
  it('AC-3: the Open filters live in the address: ?kind= and ?from=shared, each choice with its own address', () => {
    expect(filterOf({ kind: 'outbox' })).toEqual({ kind: 'outbox', shared: false });
    expect(filterOf({ from: 'shared' })).toEqual({ kind: 'all', shared: true });
    expect(filterOf({ kind: 'everything' })).toEqual(ALL);
    const items = filterItems({ questions: 3, approvals: 1, outbox: 0, reviews: 2, shared: 4, total: 7 });
    expect(items.map((i) => i.href)).toEqual([
      '/app/inbox', '/app/inbox?kind=question', '/app/inbox?kind=approval', '/app/inbox?kind=outbox', '/app/inbox?kind=review', '/app/inbox?from=shared',
    ]);
    const read = (href: string) => filterOf(Object.fromEntries(new URL(href, 'https://omni.test').searchParams));
    expect(items.map((i) => read(i.href))).toEqual([
      ALL, { kind: 'question', shared: false }, { kind: 'approval', shared: false }, { kind: 'outbox', shared: false }, { kind: 'review', shared: false }, { kind: 'all', shared: true },
    ]);
  });

  it('AC-3: the Done filters and the search live in the address, and a reload reads the same ones', () => {
    const query = { category: 'unsorted', repo: 'acme/api', prd: '41', skill: 'plan', asked: 'ada', answered: 'bob', q: 'why' };
    const filters = readHistoryFilters(query);
    expect(filters).toEqual({ category: 'unsorted', repo: 'acme/api', prd: 41, skill: 'plan', askedBy: 'ada', answeredBy: 'bob', search: 'why' });
    const reloaded = readHistoryFilters(Object.fromEntries(new URLSearchParams(new URLSearchParams(query).toString())));
    expect(reloaded).toEqual(filters);
    expect(readHistoryFilters({})).toEqual({});
  });

  it('AC-3: a filter that matches nothing offers Remove this filter, which restores the list', () => {
    const filter: InboxFilter = { kind: 'outbox', shared: false };
    const p = parts({ list: { questions: [waiting('a', 3)], outbox: [] } });
    const full = inboxOf(inputOf(p, NOW), ALL);
    const none = inboxOf(inputOf(p, NOW), filter);
    expect(none.rows).toHaveLength(0);
    const html = renderToStaticMarkup(createElement(InboxOpenView, {
      inbox: none, problems: {}, counts: { questions: 1, approvals: 0, outbox: 0, reviews: 0, shared: 0, total: 1 }, filter, now: NOW,
      open: null, sent: new Set<string>(), layout: 'split', notice: null, panelOf: () => null,
    }));
    expect(text(html)).toContain('No Outbox match this filter.');
    expect(html).toMatch(/<a[^>]*href="\/app\/inbox"[^>]*>Remove this filter</);
    expect(filterOf({})).toEqual(ALL);
    expect(full.rows).toHaveLength(1);
  });
});

describe('4. Answer in place', () => {
  const LIVE = demoQuestion(Date.now());
  const pane = (initial: typeof LIVE, me: string | null = DEMO_TEAMMATE) => renderToStaticMarkup(createElement(QuestionPanel, {
    roundId: LIVE.round.id, subject: 'Ship CSV only?', context: 'acme/web-app', source: { kind: 'demo' }, me, onSent: () => {}, initial, now: NOW,
    place: { n: 1, of: 1, previous: null, next: null }, onStep: () => {},
  }));
  const live = async (port: QuestionPort, onSent: (roundId: string) => void = () => {}) => {
    render(createElement(QuestionPanel, {
      roundId: LIVE.round.id, subject: 'Ship CSV only?', context: 'acme/web-app', source: { kind: 'demo' }, me: DEMO_TEAMMATE, onSent, port,
      place: { n: 1, of: 1, previous: null, next: null }, onStep: () => {},
    }));
    await screen.findAllByRole('radio');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    await pickEveryQuestion();
  };

  it('AC-4: a question is answered in the pane through the round’s write, only on ⌘↵', async () => {
    const port = demoQuestionPort(LIVE);
    const send = vi.spyOn(port, 'send');
    const onSent = vi.fn();
    await live(port, onSent);
    expect(send).not.toHaveBeenCalled();
    await press('Enter', { metaKey: true });
    expect(send).toHaveBeenCalledTimes(1);
    expect(onSent).toHaveBeenCalledWith(LIVE.round.id);
  });

  it('AC-4: a given answer is shown and never edited', () => {
    const html = pane(demoQuestion(NOW, true));
    expect(html).toContain('Already answered by');
    expect(html).not.toMatch(/<(input|textarea)/);
  });

  it('AC-4: a failed send says so and keeps the draft', async () => {
    const port: QuestionPort = { ...demoQuestionPort(LIVE), send: () => Promise.reject(new Error('offline')) };
    const onSent = vi.fn();
    await live(port, onSent);
    const picked = () => screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked).length;
    const before = picked();
    expect(before).toBeGreaterThan(0);
    await press('Enter', { metaKey: true });
    expect(await screen.findByText(/did not go through/)).toBeTruthy();
    expect(onSent).not.toHaveBeenCalled();
    expect(picked()).toBe(before);
  });

  it('AC-4: after an answer the next item opens, in the model and in the page', async () => {
    const inboxed = inboxOf(inputOf(parts({ list: { questions: [waiting('a', 3), waiting('b', 2)], outbox: [] } }), NOW), ALL);
    expect(nextOpen(inboxed.rows.map((r) => r.key), inboxed, 'question:a', new Set(['question:a']))).toBe('question:b');
    expect(placeOf(inboxed.rows, 'question:b')).toEqual({ n: 2, of: 2, previous: 'question:a', next: null });
    window.happyDOM.setViewport({ width: 1100, height: 800 });
    await inbox([waiting(ROUND_ID, 3), waiting('next', 2)]);
    await pickEveryQuestion();
    await press('Enter', { metaKey: true });
    await screen.findByText('✓ Answered');
    expect(openKey()).toBe('question:next');
  });
});

describe('5. Redirects', () => {
  it('AC-5: each old address lands where it did, its query kept', () => {
    expect([...OLD_ADDRESSES]).toEqual(['/ask', '/ask/for-me', '/ask/outbox', '/ask/history', '/app/waiting']);
    expect(redirectTarget('/ask', {})).toBe('/app/inbox');
    expect(redirectTarget('/ask/for-me', {})).toBe('/app/inbox?from=shared');
    expect(redirectTarget('/ask/outbox', {})).toBe('/app/inbox?kind=outbox');
    expect(redirectTarget('/ask/history', { q: 'why' })).toBe('/app/inbox/done?q=why');
    expect(redirectTarget('/app/waiting', { tab: 'reviews' })).toBe('/app/inbox/workspace?tab=reviews');
  });

  it('AC-5: the old pages redirect as the server calls them', async () => {
    const { default: AskHome } = await import('../../app/ask/(shell)/page.tsx');
    const { default: ForMePage } = await import('../../app/ask/(shell)/for-me/page.tsx');
    const { default: OutboxPage } = await import('../../app/ask/(shell)/outbox/page.tsx');
    const { default: HistoryPage } = await import('../../app/ask/(shell)/history/page.tsx');
    const { default: WaitingPage } = await import('../../app/app/waiting/page.tsx');
    type Page = (props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) => Promise<never>;
    const landing = async (page: Page, query: Record<string, string | string[] | undefined> = {}) => {
      const error = await page({ searchParams: Promise.resolve(query) }).then(() => null, (thrown: unknown) => thrown);
      return error instanceof Error ? error.message.replace(/^redirect:/, '') : null;
    };
    expect(await landing(AskHome)).toBe('/app/inbox');
    expect(await landing(ForMePage)).toBe('/app/inbox?from=shared');
    expect(await landing(OutboxPage)).toBe('/app/inbox?kind=outbox');
    expect(await landing(HistoryPage)).toBe('/app/inbox/done');
    expect(await landing(WaitingPage)).toBe('/app/inbox/workspace');
    expect(await landing(HistoryPage, { q: 'why' })).toBe('/app/inbox/done?q=why');
  });
});

describe('6. Signed out', () => {
  it('AC-6: only the sign-in card shows', () => {
    expect(inboxViewOf({ kind: 'sign-in' })).toEqual({ kind: 'sign-in' });
    const html = renderToStaticMarkup(createElement(InboxScreen, { view: { kind: 'sign-in' }, tab: 'open', signinError: null }));
    expect(text(html)).toContain('Sign in to see your Inbox');
    expect(html).not.toContain('data-screen="inbox"');
    expect(html).not.toContain('Inbox folders');
  });
});

describe('7. Closed', () => {
  it('AC-7: a deployment with no database says The Inbox is not open here', () => {
    expect(inboxViewOf({ kind: 'closed' })).toEqual({ kind: 'closed' });
    const html = renderToStaticMarkup(createElement(InboxScreen, { view: { kind: 'closed' }, tab: 'open', signinError: null }));
    expect(text(html)).toContain('The Inbox is not open here');
    expect(html).not.toContain('data-screen="inbox"');
  });

  it('AC-7: a closed round cannot be answered', () => {
    const round = demoQuestion(NOW);
    const html = renderToStaticMarkup(createElement(QuestionPanel, {
      roundId: round.round.id, subject: 'Ship CSV only?', context: 'acme/web-app', source: { kind: 'demo' }, me: DEMO_TEAMMATE, onSent: () => {},
      initial: { ...round, session: { ...round.session, status: 'closed' } }, now: NOW, place: { n: 1, of: 1, previous: null, next: null }, onStep: () => {},
    }));
    expect(html).toContain('Ask mode was switched off');
    expect(html).not.toMatch(/<(input|textarea)/);
    expect(html).not.toMatch(/<button[^>]*>Send/);
  });
});

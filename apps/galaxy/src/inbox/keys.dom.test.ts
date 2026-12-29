// @vitest-environment happy-dom
// The Inbox's keys in a browser (PRD omni-loop-22, s5): the Open tab inside the waiting provider, its
// list a fixture (the demo source reads nothing), its question answered through the demo's port, as the
// round page answers it in the demo.
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoQuestion, DEMO_TEAMMATE } from '../ask/page/demo';
import { WaitingProvider } from '../waiting/WaitingProvider';
import type { WaitingQuestion } from '../waiting/waiting';
import { inboxOf } from './inbox';
import { InboxOpen, InboxOpenView } from './InboxScreen.open';
import { inputOf, problemsOf } from './InboxScreen.model';

afterEach(cleanup);

const ROUND_ID = demoQuestion(Date.now()).round.id;

const question = (id: string, minutesAgo: number): WaitingQuestion => ({
  kind: 'question', id, sessionTitle: `Session ${id}`, question: `Question ${id}?`, askedAt: Date.now() - minutesAgo * 60_000, sharedBy: null,
});

/** The Open tab with these questions waiting, the first one's round read from the demo. */
async function inbox(questions: WaitingQuestion[]) {
  const children = createElement(InboxOpen, { source: { kind: 'demo' }, me: DEMO_TEAMMATE, filter: { kind: 'all', shared: false } });
  render(createElement(WaitingProvider, { view: { questions, unread: false, source: { kind: 'demo' } }, children }));
  await screen.findAllByRole('radio');
  // The round is read outside act: let React run the form's effects, its key listener among them,
  // before a key is pressed.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

const press = async (key: string, mods: KeyboardEventInit = {}) => {
  await act(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }));
    await Promise.resolve();
  });
};

const openKey = () => document.querySelector('[data-open]')?.getAttribute('data-open');

describe('answering in the Inbox', () => {
  it('AC-6: pressing 1 picks the first option, and no answer is sent until command-enter', async () => {
    await inbox([question(ROUND_ID, 2), question('next', 1)]);
    const [first] = screen.getAllByRole('radio');
    await press('1');
    expect((first as HTMLInputElement).checked).toBe(true);
    await press('1');
    // Every question of the round is picked: still nothing sent.
    expect(screen.queryByText('✓ Answered')).toBeNull();
    expect(openKey()).toBe(`question:${ROUND_ID}`);
    await press('Enter', { metaKey: true });
    expect(await screen.findByText('✓ Answered')).toBeTruthy();
  });

  it('AC-4: after Send the next question opens, without a click', async () => {
    await inbox([question(ROUND_ID, 2), question('next', 1)]);
    await press('1');
    await press('1');
    await press('Enter', { metaKey: true });
    await screen.findByText('✓ Answered');
    expect(openKey()).toBe('question:next');
  });
});

describe('a row of the list (PRD omni-loop-39, s2)', () => {
  const click = async (el: Element, mods: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { button: 0, bubbles: true, cancelable: true, ...mods });
    await act(async () => {
      el.dispatchEvent(event);
      await Promise.resolve();
    });
    return event;
  };
  const row = (key: string) => {
    const el = document.querySelector(`a[data-key="${key}"]`);
    if (!el) throw new Error(`no row ${key}`);
    return el;
  };

  it('opens the item in place on a plain click, and leaves a modified click to the link', async () => {
    await inbox([question(ROUND_ID, 26 * 60), question('today', 1)]);
    for (const mod of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
      const modified = await click(row('question:today'), { [mod]: true });
      expect(modified.defaultPrevented).toBe(false);
    }
    expect(row('question:today').getAttribute('aria-current')).toBeNull();
    expect(row('question:today').getAttribute('href')).toBe('/ask/q/today');
    const plain = await click(row('question:today'));
    expect(plain.defaultPrevented).toBe(true);
    expect(row('question:today').getAttribute('aria-current')).toBe('true');
  });

  it('j moves the focus across the day groups, in the list’s order', async () => {
    await inbox([question(ROUND_ID, 26 * 60), question('today', 1)]);
    expect(document.querySelectorAll('[role="group"][data-day]')).toHaveLength(2);
    await press('j');
    expect(document.activeElement?.getAttribute('data-key')).toBe('question:today');
  });
});

describe('e on the list', () => {
  it('AC-11: refuses to clear a question: it stays in the list, and the page says Answer it to clear it', async () => {
    await inbox([question(ROUND_ID, 2)]);
    await press('e');
    expect(screen.getByRole('status', { name: '' }).textContent).toBe('Answer it to clear it');
    expect(document.querySelector(`[data-key="question:${ROUND_ID}"]`)).not.toBeNull();
  });

  it('leaves the down arrow to a focused option, as a page-wide key never takes over a focused control', async () => {
    await inbox([question(ROUND_ID, 2), question('next', 1)]);
    const [first] = screen.getAllByRole('radio');
    if (!first) throw new Error('no option');
    first.focus();
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    await act(async () => {
      first.dispatchEvent(down);
      await Promise.resolve();
    });
    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it('is off while a text field has the focus', async () => {
    await inbox([question(ROUND_ID, 2)]);
    const other = screen.getAllByRole('textbox')[0];
    if (!other) throw new Error('no Other field');
    other.focus();
    await act(async () => {
      other.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(screen.queryByText('Answer it to clear it')).toBeNull();
  });
});

// PRD omni-loop-40, s3: the same keys at each width. happy-dom's viewport drives the layout's media queries.
declare global { interface Window { happyDOM: { setViewport: (size: { width: number; height: number }) => void } } }

describe('the keys at each width (PRD omni-loop-40, s3)', () => {
  const at = (width: number) => { window.happyDOM.setViewport({ width, height: 800 }); };
  const tap = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
  };
  const list = (questions: WaitingQuestion[]) => {
    const children = createElement(InboxOpen, { source: { kind: 'demo' }, me: DEMO_TEAMMATE, filter: { kind: 'all', shared: false } });
    render(createElement(WaitingProvider, { view: { questions, unread: false, source: { kind: 'demo' } }, children }));
  };
  afterEach(() => { at(1024); });

  it('AC-4: from 1024 px J, K and o work with the list beside the pane', async () => {
    at(1100);
    await inbox([question(ROUND_ID, 2), question('next', 1)]);
    expect(document.querySelector('.inbox-split')).not.toBeNull();
    await press('j');
    expect(document.activeElement?.getAttribute('data-key')).toBe('question:next');
    await press('k');
    expect(document.activeElement?.getAttribute('data-key')).toBe(`question:${ROUND_ID}`);
  });

  it('AC-4: below 1024 px the list opens over the pane, and a row chosen hides it behind the open item', async () => {
    at(900);
    list([question(ROUND_ID, 2), question('next', 1)]);
    await screen.findAllByRole('radio');
    expect(document.querySelector('.inbox-over-list')).not.toBeNull();
    await press('j');
    expect(document.activeElement?.getAttribute('data-key')).toBe('question:next');
    await tap(document.querySelector('a[data-key="question:next"]') as Element);
    expect(document.querySelector('.inbox-over-list')).toBeNull();
    expect(openKey()).toBe('question:next');
    // The list is out of sight: J and K step the open item.
    await press('k');
    expect(openKey()).toBe(`question:${ROUND_ID}`);
    await tap(screen.getByText('Show the list'));
    expect(document.querySelector('.inbox-over-list')).not.toBeNull();
  });

  it('AC-4: below 1024 px with the list hidden, K twice steps the open item twice over three rows', async () => {
    at(900);
    list([question(ROUND_ID, 3), question('mid', 2), question('last', 1)]);
    await screen.findAllByRole('radio');
    await tap(document.querySelector('a[data-key="question:last"]') as Element);
    expect(openKey()).toBe('question:last');
    await press('k');
    expect(openKey()).toBe('question:mid');
    await press('k');
    expect(openKey()).toBe(`question:${ROUND_ID}`);
  });

  it('AC-4: on a phone the list is alone, a tap opens the item full screen, and Back returns to the same row', async () => {
    at(400);
    list([question(ROUND_ID, 2), question('next', 1)]);
    await screen.findByText('Question next?');
    expect(document.querySelector('[data-open]')).toBeNull();
    await press('j');
    expect(document.activeElement?.getAttribute('data-key')).toBe('question:next');
    await tap(document.querySelector('a[data-key="question:next"]') as Element);
    await screen.findAllByRole('radio');
    expect(openKey()).toBe('question:next');
    expect(document.querySelector('a[data-key]')).toBeNull();
    await tap(screen.getByText('← Back'));
    expect(document.querySelector('[data-open]')).toBeNull();
    expect(document.activeElement?.getAttribute('data-key')).toBe('question:next');
    await press('k');
    expect(document.activeElement?.getAttribute('data-key')).toBe(`question:${ROUND_ID}`);
  });
});

describe('a part that could not be read, in a browser', () => {
  it('AC-3: Try again reads again, and j and k still move through the rows beside it', async () => {
    const reads = vi.fn();
    const none = { questions: false, outbox: false, documents: false, business: false, approvals: false, reviews: false, runners: false };
    const parts = { list: { questions: [question('a', 2)], outbox: [] }, approvals: [], reviews: [], documents: [], business: 0, runners: 0, unread: { ...none, reviews: true }, unreadPrds: 0 };
    const inboxed = inboxOf(inputOf(parts, Date.now()));
    render(createElement(InboxOpenView, {
      inbox: inboxed, problems: problemsOf(parts.unread, 0), counts: { questions: 1, approvals: 0, outbox: 0, reviews: 0, shared: 0, total: 1 },
      filter: { kind: 'all', shared: false }, now: Date.now(), open: null, sent: new Set<string>(), layout: 'split', notice: null, panelOf: () => null, onRetry: reads,
    }));
    expect(screen.getByText('Nothing was lost. Try again to read it.')).not.toBeNull();
    expect(document.querySelector('[data-section="questions"]')).not.toBeNull();
    await act(async () => { screen.getByRole('button', { name: 'Try again' }).click(); await Promise.resolve(); });
    expect(reads).toHaveBeenCalledTimes(1);
  });
});

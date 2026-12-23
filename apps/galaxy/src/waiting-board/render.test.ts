import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../data/supabase-server', () => ({ supabaseEnv: () => null }));

import type { TabId } from './board';
import { demoWaitingBoard } from './demo';
import { WaitingScreen } from './WaitingScreen';
import type { WaitingView } from './waiting-board.controller';

// /app/waiting as the server renders it (PRD 2377 s3), to static markup: what a person sees before any
// script runs.

const NOW = new Date('2026-10-19T12:00:00Z');
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const render = (view: WaitingView, tab: TabId = 'workspace') => renderToStaticMarkup(createElement(WaitingScreen, { view, tab, signinError: null }));
const demo = (tab: TabId = 'workspace'): WaitingView => ({ kind: 'board', ...demoWaitingBoard(NOW, tab) });

describe('the Waiting board, with waits', () => {
  const html = render(demo());
  const t = text(html);

  it('AC-3: is the Workspace folder\'s body, with no heading of its own, its views as pills in the folder\'s address', () => {
    expect(html).not.toContain('dash-name');
    expect(html).toContain('omni-segmented--pills');
    expect(html).toMatch(/<a class="omni-segment omni-segment--chosen" href="\/app\/inbox\/workspace\?tab=workspace" tabindex="0" aria-current="page">Workspace<\/a>/);
  });

  it('lists every wait, oldest first', () => {
    expect([...html.matchAll(/<li class="wait-r"/g)]).toHaveLength(6);
    expect(t.indexOf('Reusable widget themes')).toBeLessThan(t.indexOf('Export a widget as an image'));
    expect(t.indexOf('Export a widget as an image')).toBeLessThan(t.indexOf('Faster gear ratios'));
  });

  it('links each PRD to its page and each pull request to GitHub', () => {
    expect(html).toContain('<a href="/prd/demo-dossier-1">PRD 41 · Reusable widget themes</a>');
    expect(html).toContain('href="https://github.com/acme/widgets/pull/310"');
  });

  it('AC-3: draws each wait read-only in the Open list\'s shape, what it waits on as a chip', () => {
    expect(html).toContain('<div class="wait-group-head"><h2 class="omni-heading omni-heading--label">');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('<form');
    expect([...html.matchAll(/class="omni-tag/g)].length).toBeGreaterThanOrEqual(6);
  });

  it('says what each waits on, in words', () => {
    for (const words of ['review', 'merge', 'approval', 'outbox · 2 questions', 'law']) expect(t).toContain(words);
  });

  it('names whose turn it is: faces, a team by its name, any approver', () => {
    expect(html).toContain('person-chip');
    expect(t).toContain('acme/maintainers');
    expect(t).toContain('any approver');
  });

  it('counts the age in working days, and says today under one', () => {
    expect(t).toContain('today');
    expect(t).toContain('5 days');
  });

  it('AC-11: lists a wait older than two working days first, under Late, with the word Late beside it', () => {
    const late = html.indexOf('aria-label="Late"');
    const waiting = html.indexOf('aria-label="Waiting"');
    expect(late).toBeGreaterThan(-1);
    expect(late).toBeLessThan(waiting);
    const lateHtml = html.slice(late, waiting);
    expect([...lateHtml.matchAll(/omni-badge[^>]*>Late</g)]).toHaveLength(2);
    expect(lateHtml).toContain('Reusable widget themes');
    expect(lateHtml).toContain('Export a widget as an image');
    expect(html.slice(waiting)).not.toMatch(/>Late</);
    expect(text(html)).toContain('Whose turn');
  });

  it('counts the repositories last synced more than 30 minutes ago in a pill, their names behind it (visual #2408)', () => {
    expect(html).toMatch(/<details class="wait-stale" role="status"><summary title="Repositories last synced more than 30 minutes ago: their waits may be out of date">1 out of date<\/summary>/);
    expect(html).toMatch(/<ul class="wait-stale-list"><li>acme\/gears<\/li><\/ul><\/details>/);
    expect(html).not.toContain('<li>acme/widgets</li>');
  });
});

describe('the My PRDs and My reviews tabs', () => {
  it('draws all three tabs, the current one marked, My reviews with its count', () => {
    const html = render(demo('reviews'), 'reviews');
    expect(html).toMatch(/aria-current="page">My reviews<span class="omni-segment__count">2<\/span><\/a>/);
    expect(html).toContain('>My PRDs</a>');
    expect(html).toContain('href="/app/inbox/workspace?tab=workspace"');
  });

  it('lists only the viewer\'s PRDs on My PRDs, their own turn first', () => {
    const html = render(demo('mine'), 'mine');
    expect([...html.matchAll(/<li class="wait-r"/g)]).toHaveLength(2);
    expect(text(html)).toContain('Reusable widget themes');
    expect(text(html)).not.toContain('Faster gear ratios');
    expect(text(html)).not.toContain('Nothing waits on you.');
  });

  it('lists only what waits on the viewer on My reviews, never by a team', () => {
    const html = render(demo('reviews'), 'reviews');
    expect([...html.matchAll(/<li class="wait-r"/g)]).toHaveLength(2);
    expect(text(html)).not.toContain('acme/maintainers');
  });

  it('says what each tab says when it is empty', () => {
    const empty: WaitingView = { kind: 'board', board: { rows: [], stale: [], reviews: 0 }, filter: null, productsUnreadable: false };
    expect(text(render(empty, 'mine'))).toContain('None of your PRDs waits on anyone.');
    expect(text(render(empty, 'reviews'))).toContain('Nothing waits on you.');
    expect(text(render(empty, 'workspace'))).toContain('Nothing waits on a person.');
    expect(render(empty, 'reviews')).not.toContain('omni-segment__count');
  });
});

describe('the Waiting board, in its other states', () => {
  it('says nothing waits on a person, and names no stale repository when all are fresh', () => {
    const html = render({ kind: 'board', board: { rows: [], stale: [], reviews: 0 }, filter: null, productsUnreadable: false });
    expect(text(html)).toContain('Nothing waits on a person.');
    expect(html).not.toContain('wait-stale');
  });

  it('draws the product filter on the toolbar line, above the rows, and says when the products cannot be read', () => {
    const filter = { options: [{ label: 'All', href: '/app/waiting', current: true }, { label: 'Mobile', href: '/app/waiting?product=p', current: false }] };
    const html = render({ kind: 'board', board: { rows: [], stale: [], reviews: 0 }, filter, productsUnreadable: false });
    expect(html).toContain('class="product-filter"');
    expect(html.indexOf('wait-toolbar')).toBeLessThan(html.indexOf('class="product-filter"'));
    expect(html.indexOf('class="product-filter"')).toBeLessThan(html.indexOf('wait-list'));
    expect(text(render({ kind: 'board', board: { rows: [], stale: [], reviews: 0 }, filter: null, productsUnreadable: true }))).toContain('could not be read');
  });

  it('says the page could not load when the read failed', () => {
    const html = render({ kind: 'unreadable' });
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain('The waiting board could not load.');
  });

  it('says it is not open here with no database, shows the sign-in gate signed out, and the notice for no workspace', () => {
    expect(text(render({ kind: 'closed' }))).toContain('The Waiting board is not open here');
    expect(text(render({ kind: 'sign-in' }))).toContain('The Waiting board is not open here');
    expect(text(render({ kind: 'no-workspace' }))).toContain('Your account is not in a workspace');
  });
});

describe('the Waiting board row layout', () => {
  it("sizes the end column to its content, so the longest 'outbox · N questions' chip never overflows the turn column", () => {
    const css = readFileSync(new URL('./waiting-board.css', import.meta.url), 'utf8');
    const wide = /\n\.wait-r \{[^}]*?grid-template-columns: ([^;]*);/.exec(css);
    expect(wide?.[1]).toMatch(/var\(--wait-turn-col\) max-content$/);
  });
});

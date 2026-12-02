import { parsePr } from 'omni-loop/kit/lib/ids.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Board, Job, Runner } from '../runners.contract';
import { bucketCounts, bucketsOf, jobBucket, parkOf, statusTone, statusWords, type RunnersPageView } from './model';
import { RunnersPage } from './RunnersPage';

// A bug fix parked for CI (PRD 3480 s4): the Runners page reads a done job with the outcome waiting-ci as Waiting for CI,
// counted under Running and never under Needs you, with its pull request, when it parked and when it continues.

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const NOW = new Date('2027-02-01T12:00:00Z');
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
const id = (n: number) => `00000000-0000-4000-8000-0000003480${String(n).padStart(2, '0')}`;
const BOX = id(90);

const runner: Runner = { id: BOX, name: 'box', owner: id(91), fleet: null, slots: 2, used: 0, repos: ['acme/widgets'], version: '0.0.764', lastSeenAt: at(0), state: 'online', githubApp: true };
const WAIT = { repo: 'acme/widgets', pr: parsePr(7974), wait: 'red' as const, reproduction: '1a2b3c4', fix: null, test: 'parses an empty basket', attempt: 0 };
let seq = 0;
const job = (over: Partial<Job> & Pick<Job, 'line' | 'status'>): Job => {
  seq += 1;
  return {
    id: id(seq), repo: 'acme/widgets', toRunner: null, toFleet: null, sentBy: null, sentByLogin: 'priya', sentByKey: null, runner: BOX, cancelRequested: false, logTail: '',
    prUrl: null, exitCode: 0, reason: null, queuedAt: at(-60), claimedAt: at(-50), runningAt: at(-49), endedAt: at(-6), ...over,
  };
};
const parked = (over: Partial<Job> = {}) => job({ line: '/omni:bug-fix #612', status: 'done', outcome: 'waiting-ci', ciWait: WAIT, ...over });
const boardOf = (jobs: Job[]): Board => ({ runners: [runner], jobs, viewer: { id: id(91), owner: true, fleet: null } });
const view = (jobs: Job[]): RunnersPageView => ({ kind: 'board', name: 'Acme', board: boardOf(jobs), fleets: [], prds: {}, now: NOW.toISOString(), answered: [] });
const render = (jobs: Job[], jobsTab = 'running') => text(renderToStaticMarkup(createElement(RunnersPage, { view: view(jobs), supabase: null, signinError: null, jobs: jobsTab })));

describe('a job parked for CI', () => {
  it('AC-9: reads Waiting for CI in the waiting tone, under Running and never under Needs you', () => {
    const one = parked();
    const board = boardOf([one]);
    expect(statusWords(one, NOW)).toBe('Waiting for CI');
    expect(statusTone(one.status, one.outcome)).toBe('wait');
    expect(jobBucket(one, board, [], [], NOW)).toBe('running');
    expect(bucketCounts(bucketsOf(board, [], [], NOW))).toMatchObject({ needs: 0, running: 1, done: 0 });
  });

  it('AC-9: draws the park with its pull request, when it parked and when it continues at the latest', () => {
    const html = renderToStaticMarkup(createElement(RunnersPage, { view: view([parked()]), supabase: null, signinError: null, jobs: 'running' }));
    const page = text(html);
    expect(page).toContain('Waiting for CI');
    expect(page).toContain('parked 6 min ago');
    expect(page).toContain('continues by 13:54 at the latest');
    expect(html).toContain('href="https://github.com/acme/widgets/pull/7974"');
    expect(html).toMatch(/runners-status is-wait[^>]*>Waiting for CI/);
    expect(page).not.toContain('Needs you');
  });

  it('describes the park from its ciWait: the pull request link, the park span and the latest continuation', () => {
    expect(parkOf(parked(), [], NOW)).toEqual({ words: 'Waiting for CI', tone: 'wait', pr: { number: 7974, url: 'https://github.com/acme/widgets/pull/7974' }, parked: 'parked 6 min ago', until: 'continues by 13:54 at the latest' });
  });

  it('reads Done once a job continues it, and its continuation names it as the job it continues', () => {
    const one = parked();
    const next = job({ line: '/omni:bug-fix #612 --ci ' + one.id, status: 'running', continues: one.id, endedAt: null });
    const board = boardOf([one, next]);
    expect(parkOf(one, board.jobs, NOW)).toBeNull();
    expect(jobBucket(one, board, [], [], NOW)).toBe('done');
    const page = render([one, next], 'all');
    expect(page).toContain('Done');
    expect(page).not.toContain('Waiting for CI');
    expect(page).toContain('after CI · job ' + one.id.slice(0, 8));
  });

  it('reads Done once the two hours passed with nothing continued it: Omni will not continue it (closed pull request, cancelled)', () => {
    const old = parked({ endedAt: at(-121) });
    expect(parkOf(old, [], NOW)).toBeNull();
    expect(jobBucket(old, boardOf([old]), [], [], NOW)).toBe('done');
  });

  it('is no park when the job did not end done, has no ciWait or ended on another outcome', () => {
    expect(parkOf(parked({ status: 'running' }), [], NOW)).toBeNull();
    expect(parkOf(parked({ ciWait: null }), [], NOW)).toBeNull();
    expect(parkOf(parked({ outcome: 'ready' }), [], NOW)).toBeNull();
  });
});

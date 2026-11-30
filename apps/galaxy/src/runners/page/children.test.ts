import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Job } from '../runners.contract';
import { childrenOf, leadOf, waveLines } from './children';
import { EMPTY_TERMINAL } from './terminal-model';
import { TerminalView, type TerminalJob } from './Terminal';

// A lead job's child jobs on the Runners page (PRD omni-loop-36 s10, the `runner-terminal` screen): under a lead, each child
// with its repository, wave, state and log; a running or taken-over child reads not finished (BL-GATE-1); a child names its lead.

const NOW = new Date('2027-02-01T12:00:00Z');
const id = (n: number) => `00000000-0000-4000-8000-00000000c${String(n).padStart(3, '0')}`;
const at = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const job = (over: Partial<Job> & Pick<Job, 'id' | 'line'>): Job => ({
  repo: 'acme/plan', toRunner: null, toFleet: null, sentBy: null, sentByLogin: 'ada', sentByKey: null, status: 'running', runner: null, cancelRequested: false, logTail: '',
  prUrl: null, exitCode: null, reason: null, queuedAt: at(30), claimedAt: at(30), runningAt: at(30), endedAt: null, ...over,
});

const LEAD_LOG = [
  'wave 1 · acme/api: sub-session opened in runner',
  'acme/api: s1 merged',
  'acme/api: done',
  'wave 2 · acme/api: sub-session opened in runner',
  'wave 2 · acme/web: sub-session opened in runner',
  'acme/api: s3 merged, s4 merged',
  'acme/api: done',
].join('\n');

const LEAD = job({ id: id(1), line: '/omni:ultra-yolo acme-12', logTail: LEAD_LOG });
const API_1 = job({ id: id(2), line: '/omni:ultra-wave acme-12 --only acme/api --cap 3', repo: 'acme/api', parent: LEAD.id, status: 'done', queuedAt: at(28), runningAt: at(28), endedAt: at(20) });
const API_2 = job({ id: id(3), line: '/omni:ultra-wave acme-12 --only acme/api --cap 2', repo: 'acme/api', parent: LEAD.id, status: 'done', queuedAt: at(14), runningAt: at(14), endedAt: at(2) });
const WEB_2 = job({ id: id(4), line: '/omni:ultra-wave acme-12 --only acme/web --cap 1', repo: 'acme/web', parent: LEAD.id, status: 'running', queuedAt: at(14), runningAt: at(14) });
const OTHER = job({ id: id(5), line: '/omni:wave 7', repo: 'acme/web' });
const JOBS = [LEAD, API_1, API_2, WEB_2, OTHER];

describe('waveLines', () => {
  it('reads the waves the lead opened each repository\'s sub-session in, in order', () => {
    expect(waveLines(LEAD_LOG)).toEqual([{ wave: 1, repo: 'acme/api' }, { wave: 2, repo: 'acme/api' }, { wave: 2, repo: 'acme/web' }]);
    expect(waveLines('')).toEqual([]);
  });
});

describe('childrenOf', () => {
  it('lists a lead\'s child jobs, oldest first, each with its repository, wave, state and log', () => {
    expect(childrenOf(LEAD, JOBS, NOW)).toEqual([
      { id: API_1.id, repo: 'acme/api', wave: 1, words: 'Done', tone: 'done', finished: true },
      { id: API_2.id, repo: 'acme/api', wave: 2, words: 'Done', tone: 'done', finished: true },
      { id: WEB_2.id, repo: 'acme/web', wave: 2, words: 'Running 14 min · not finished', tone: 'run', finished: false },
    ]);
  });

  it('lists nothing for a job that is no lead', () => {
    expect(childrenOf(OTHER, JOBS, NOW)).toEqual([]);
    expect(childrenOf(WEB_2, JOBS, NOW)).toEqual([]);
  });

  it('BL-GATE-1: a queued, starting or running child reads not finished; a failed or cancelled one reads its end', () => {
    const words = (over: Partial<Job>) => childrenOf(LEAD, [LEAD, { ...WEB_2, ...over }], NOW)[0];
    expect(words({ status: 'queued', claimedAt: null, runningAt: null })).toMatchObject({ words: 'Queued · not finished', finished: false });
    expect(words({ status: 'claimed', runningAt: null })).toMatchObject({ words: 'Starting · not finished', finished: false });
    expect(words({ status: 'failed', exitCode: 1, endedAt: at(1) })).toMatchObject({ words: 'Failed, exit 1', tone: 'fail', finished: true });
    expect(words({ status: 'cancelled', endedAt: at(1) })).toMatchObject({ words: 'Cancelled', finished: true });
  });

  it('BL-GATE-1: a child the lead says was taken over reads taken over and not finished, even once its job ended', () => {
    const lead = { ...LEAD, logTail: `${LEAD_LOG}\nacme/web: taken over by grace` };
    expect(childrenOf(lead, [lead, WEB_2], NOW)[0]).toMatchObject({ words: 'Taken over by @grace · not finished', tone: 'wait', finished: false });
    const ended = { ...WEB_2, status: 'done' as const, endedAt: at(1) };
    expect(childrenOf(lead, [lead, ended], NOW)[0]).toMatchObject({ words: 'Taken over by @grace · not finished', finished: false });
    const settled = { ...lead, logTail: `${lead.logTail}\nacme/web: done` };
    expect(childrenOf(settled, [settled, ended], NOW)[0]).toMatchObject({ words: 'Done', finished: true });
  });

  it('leaves the wave out when the lead\'s log no longer holds the line that opened it', () => {
    const lead = { ...LEAD, logTail: 'acme/api: done' };
    expect(childrenOf(lead, [lead, WEB_2], NOW)[0]?.wave).toBeNull();
  });
});

describe('leadOf', () => {
  it('names a child\'s lead: its id and its line; null for a job with no parent, or a lead the board does not list', () => {
    expect(leadOf(WEB_2, JOBS)).toEqual({ id: LEAD.id, line: '/omni:ultra-yolo acme-12' });
    expect(leadOf(LEAD, JOBS)).toBeNull();
    expect(leadOf(WEB_2, [WEB_2])).toEqual({ id: LEAD.id, line: null });
  });
});

describe('the terminal of a lead job', () => {
  const draw = (job: TerminalJob) => renderToStaticMarkup(createElement(TerminalView, { id: job.id, job, state: { ...EMPTY_TERMINAL, read: true, status: job.status }, following: true }));
  const lead: TerminalJob = { id: LEAD.id, repo: LEAD.repo, runner: 'box-1', status: 'running', children: childrenOf(LEAD, JOBS, NOW), lead: null };

  it('lists its sub-sessions: repository · wave, state, and a Log button opening that child\'s terminal', () => {
    const html = draw(lead);
    expect(text(html)).toContain('Sub-sessions acme/api · wave 1 Done Log acme/api · wave 2 Done Log acme/web · wave 2 Running 14 min · not finished Log');
    expect(html).toContain(`data-terminal="${WEB_2.id}"`);
    expect(html).toContain('runners-status is-run');
  });

  it('draws no sub-sessions for a job with none', () => {
    expect(text(draw({ ...lead, children: [] }))).not.toContain('Sub-sessions');
  });

  it('names the lead in a child\'s terminal, with a button opening the lead\'s', () => {
    const html = draw({ id: WEB_2.id, repo: WEB_2.repo, runner: 'box-1', status: 'running', children: [], lead: leadOf(WEB_2, JOBS) });
    expect(text(html)).toContain('Sub-session of /omni:ultra-yolo acme-12 Lead\'s log');
    expect(html).toContain(`data-terminal="${LEAD.id}"`);
  });
});

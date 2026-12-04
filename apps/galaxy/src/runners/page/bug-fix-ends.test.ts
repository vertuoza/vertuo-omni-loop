import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Board } from '../runners.contract';
import { runnersService } from '../runners.service';
import { fakeStore, jobRow, MO, OLGA, questionsRow, SHARED, T0, WORKSPACE } from '../fixtures/store.fake';
import { stubGithub } from '../fixtures/github.fake';
import { RunnersPage } from './RunnersPage';
import type { RunnersPageView } from './model';

// A runner bug fix that ends needing a person (bug #3559): its runner reports the hand-off's `Outcome:` word, the board
// reads it and the Runners page draws it. One that ended blocked or stuck reads its own word, under Needs you, never Done;
// one that ended need-human with its questions open reads Need human, as before.

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();

/** The Runners page once a bug fix's runner reported it done with `outcome`, its questions open when `asked`. */
async function pageAfter(outcome: 'blocked' | 'stuck' | 'need-human' | 'pr-opened', asked = false) {
  const job = jobRow({ status: 'running', runner_id: SHARED, line: '/omni:bug-fix 548 totals', claimed_at: T0.toISOString(), running_at: T0.toISOString() });
  const { store } = fakeStore({ jobs: [job], questions: asked ? [questionsRow({ job_id: job.id })] : [], now: () => T0 });
  const service = runnersService(store, { now: () => T0, sleep: () => Promise.resolve() }, stubGithub().deps);
  const reported = await service.update(OLGA, job.id, { status: 'done', exitCode: 0, outcome });
  if (!reported.ok) throw new Error(reported.error);
  const served = await service.board(MO, WORKSPACE);
  if (!served.ok) throw new Error(served.error);
  const board: Board = served.value;
  const view: RunnersPageView = { kind: 'board', name: 'Acme', board, fleets: [], prds: {}, now: T0.toISOString(), answered: [] };
  const html = renderToStaticMarkup(createElement(RunnersPage, { view, supabase: null, signinError: null, jobs: 'all' }));
  return { html, page: text(html) };
}

describe('a runner bug fix that ends needing a person (bug #3559)', () => {
  it.each([['blocked', 'Blocked'], ['stuck', 'Stuck']] as const)('reads %s as %s, under Needs you, never Done', async (outcome, words) => {
    const { html, page } = await pageAfter(outcome);
    expect(html).toMatch(new RegExp(`runners-status is-wait[^>]*>${words}<`));
    expect(html).not.toMatch(/runners-status[^>]*>Done</);
    expect(page).toContain('Needs you 1');
  });

  it('reads need-human with its questions open as Need human, under Needs you', async () => {
    const { html, page } = await pageAfter('need-human', true);
    expect(html).toMatch(/runners-status is-wait is-human[^>]*>Need human</);
    expect(page).toContain('Needs you 1');
  });

  it('still reads a bug fix that opened its pull request as Done, outside Needs you', async () => {
    const { html, page } = await pageAfter('pr-opened');
    expect(html).toMatch(/runners-status is-done[^>]*>Done</);
    expect(page).not.toContain('Needs you');
  });
});

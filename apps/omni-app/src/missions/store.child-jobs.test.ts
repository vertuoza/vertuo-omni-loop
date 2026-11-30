// The mission supervisor reads only the lead's job (PRD omni-loop-36 s8): a lead job (`/omni:ultra-yolo`) sends one child job per
// target repository per wave (`runner_jobs.parent_job_id`, supabase/migrations/20270129220000_runner_jobs_parent.sql), and a child's
// ending is the lead's to read, never the mission's. Every read of the mission's jobs asks for the jobs with no lead, so a child job,
// even one stamped with its lead's mission and key, never counts as a PRD's attempt, failure or repair. Never calling Supabase: a
// fetch that answers `runner_jobs` reads from rows it holds, as PostgREST filters them.
import { describe, expect, it } from 'vitest';
import { parseIssue, parsePrd, parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import { missionStore, type MissionRecord } from './store.ts';

const ID = '0b7c1f6e-3a52-4d8e-9f10-2c4b6a8d0e11';
const PRODUCT = parseProductPrdId('omni-loop-15');

const mission: MissionRecord = {
  id: ID,
  workspace: 'ws-1',
  repo: 'acme/widgets',
  fleet: 'night-shift',
  number: parseIssue(21),
  title: 'Alone',
  level: 'alone',
  status: 'running',
  waitingOn: null,
  parallel: 2,
  scope: { prds: [parsePrd(7)], roadmaps: [] },
  products: { prds: [PRODUCT], roadmaps: [] },
};

type Row = Record<string, unknown> & { id: string };

/** `value` against one PostgREST filter (`eq.`, `is.null`, `in.(…)`, `like.`); a filter it does not know keeps the row. */
function matches(value: unknown, filter: string): boolean {
  if (filter.startsWith('eq.')) return value === filter.slice(3);
  if (filter === 'is.null') return value === null || value === undefined;
  if (filter.startsWith('in.(')) return filter.slice(4, -1).split(',').includes(String(value));
  if (filter.startsWith('like.')) {
    const pattern = filter.slice(5).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*');
    return typeof value === 'string' && new RegExp(`^${pattern}$`).test(value);
  }
  return true;
}

const RESERVED = new Set(['select', 'order', 'limit']);

/** A fetch over `rows` of runner_jobs: a GET answers the rows every filter keeps, an insert the job it queued; any other table answers []. */
function runnerJobs(rows: Row[]) {
  const reads: URLSearchParams[] = [];
  const answer = (method: string, url: URL): unknown[] => {
    if (url.pathname !== '/rest/v1/runner_jobs') return [];
    if (method === 'POST') return [{ id: 'queued' }];
    reads.push(url.searchParams);
    return rows.filter((row) => [...url.searchParams].every(([column, filter]) => RESERVED.has(column) || matches(row[column], filter)));
  };
  const fetch: typeof globalThis.fetch = (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return Promise.resolve(new Response(JSON.stringify(answer(init.method ?? 'GET', url)), { status: 200, headers: { 'content-type': 'application/json' } }));
  };
  return { fetch, reads };
}

const storeOn = (fetch: typeof globalThis.fetch) => missionStore({ url: 'https://db.example', key: 'service-key', fetch });

/** A runner_jobs row of the mission: a lead (no parent) unless `parent` names its lead. */
const job = (id: string, over: Partial<Row> = {}): Row => ({
  id, mission_id: ID, mission_key: null, resumes: null, status: 'running', outcome: null, reason: null, pr_url: null, limited_until: null, parts: null,
  line: '/omni:ultra-yolo omni-loop-15', queued_at: '2027-01-29T22:00:00+00:00', parent_job_id: null, ...over,
});

/** A lead's child job that failed, stamped with the lead's mission and, at worst, a key of the lead's step. */
const failedChild = (id: string, lead: string, key: string | null): Row =>
  job(id, { parent_job_id: lead, mission_key: key, status: 'failed', reason: 'exit 1', line: '/omni:ultra-wave omni-loop-15 --only acme/api --cap 2' });

describe('the mission reads only the lead\'s job, never its child jobs (PRD omni-loop-36 s8)', () => {
  it('AC-8: a product PRD\'s lead job whose child jobs fail keeps its one running attempt, no failure and no resume', async () => {
    const key = `mission:${ID}:prd:omni-loop-15:run:1`;
    const db = runnerJobs([
      job('lead', { mission_key: key }),
      failedChild('child-api', 'lead', `${key}:resume:1`),
      failedChild('child-web', 'lead', key),
    ]);
    const runs = (await storeOn(db.fetch).products?.runs(ID)) ?? [];
    expect(runs.map(({ prd, run, job: id, attempts }) => [prd, run, id, attempts.map((one) => `${one.id}:${one.status}`)])).toEqual([['omni-loop-15', 1, 'lead', ['lead:running']]]);
  });

  it('AC-8: a repository PRD\'s lead job whose child job fails keeps its step, its attempts and its resumes', async () => {
    const key = `mission:${ID}:prd:7:run:1`;
    const db = runnerJobs([
      job('lead', { mission_key: key, line: '/omni:ultra-yolo 7' }),
      failedChild('child', 'lead', `${key}:resume:1`),
      job('lead-b', { resumes: 'lead', status: 'queued' }),
      failedChild('child-b', 'lead', null),
    ]);
    const runs = await storeOn(db.fetch).runs(ID);
    expect(runs.map(({ prd, run, step, job: id, attempts }) => [prd, run, step, id, attempts.map((one) => `${one.id}:${one.status}`)])).toEqual([
      [7, 1, 'build', 'lead', ['lead:running', 'lead-b:queued']],
    ]);
    expect(runs[0]).not.toHaveProperty('resume');
  });

  it('AC-8: a child job never reads as a committee, a PM round, an item committee, a repair, a stuck repair, a retro or a bug fix', async () => {
    const children = [
      failedChild('c-approve', 'lead', `mission:${ID}:prd:7:approve:1`),
      failedChild('c-pm', 'lead', `mission:${ID}:pm:1`),
      failedChild('c-repair', 'lead', `mission:${ID}:prd:7:repair:1`),
      failedChild('c-stuck', 'lead', `mission:${ID}:stuck:1`),
      failedChild('c-retro', 'lead', `mission:${ID}:retro:m1`),
      failedChild('c-bug', 'lead', `mission:${ID}:bug:1`),
      failedChild('c-tech', 'lead', `mission:${ID}:prd:omni-loop-15:tech:1`),
      { ...failedChild('c-ask', 'lead', null), line: '/omni:committee 7 --item s1-01-keep --bound 0.6' },
    ];
    const store = storeOn(runnerJobs([job('lead', { mission_key: `mission:${ID}:prd:7:run:1` }), ...children]).fetch);
    expect(await store.committees(ID)).toEqual([]);
    expect(await store.pmJobs(ID)).toEqual([]);
    expect(await store.asks(ID)).toEqual([]);
    expect((await store.repairs(ID)).jobs).toEqual([]);
    expect(await store.retros?.stucks(ID)).toEqual([]);
    expect((await store.retros?.retros(ID))?.jobs).toEqual([]);
    expect(await store.bugTeam?.jobs(ID)).toEqual([]);
    expect((await store.products?.reviews(ID))?.techs).toEqual([]);
  });

  it('asks for the jobs with no lead in every read of the mission\'s jobs', async () => {
    const db = runnerJobs([]);
    const store = storeOn(db.fetch);
    await store.runs(ID);
    await store.products?.runs(ID);
    await store.products?.reviews(ID);
    await store.committees(ID);
    await store.pmJobs(ID);
    await store.asks(ID);
    await store.repairs(ID);
    await store.retros?.stucks(ID);
    await store.retros?.retros(ID);
    await store.bugTeam?.jobs(ID);
    await store.care({ mission, line: '/omni:pr-care 7 --once --base mission/21-alone', since: '2027-01-29T22:00:00Z', toFleet: true });
    await store.ask({ mission, prd: parsePrd(7), item: 's1-01-keep', toFleet: true });
    const byMission = db.reads.filter((query) => query.has('mission_id'));
    expect(byMission.length).toBeGreaterThanOrEqual(12);
    for (const query of byMission) expect(query.get('parent_job_id'), String(query)).toBe('is.null');
  });
});

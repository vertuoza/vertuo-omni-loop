import { describe, expect, it } from 'vitest';
import type { JobRow, NewJob, RunnersRepository } from './runners.repository';
import { ChildSendRequestSchema, childFromPlan, leadRefusal, onlyOf } from './runners.parent';
import { runnersService } from './runners.service';
import { sendJob, type RunnersDeps } from './runners.controller';
import { ELSEWHERE, EVE, fakeStore, jobRow, OLGA, T0, WORKSPACE, type ProductState } from './fixtures/store.fake';

// Child runner jobs (PRD omni-loop-36 s4, BR-PRODUCT-63): a lead job sends one child per target repository per wave, naming itself
// as the child's parent. The send route takes the parent; the service queues the child under a lead of its own workspace that is
// still running its course, and lets the child's `/omni:ultra-wave --only <repo>` run on its target. The store's own rules (the
// child-first claim, a stopped lead stopping its children) are the database's, proven by supabase/checks/runner_jobs_parent.sql.

const PLAN = 'demo-org/plan';
const SHOP: ProductState = { id: 'shop', plan: PLAN, repositories: [PLAN, 'demo-org/api', 'demo-org/web'] };
const CHILD_LINE = '/omni:ultra-wave shop-12 --only demo-org/api --cap 2';

/** The service on the store's fake, whose insert keeps the lead a job names, as runner_jobs.parent_job_id does. */
function world(jobs: JobRow[] = []) {
  const { store, state, products } = fakeStore({ jobs, products: [SHOP] });
  const inserted: NewJob[] = [];
  const keeping: RunnersRepository = {
    ...store,
    insertJob: async (job) => {
      inserted.push(job);
      const row = await store.insertJob(job);
      const parent = job.parentJobId ?? null;
      const kept = state.jobs.find((candidate) => candidate.id === row.id);
      if (kept) kept.parent_job_id = parent;
      return { ...row, parent_job_id: parent };
    },
  };
  const clock = { now: () => T0, sleep: () => Promise.resolve() };
  return { service: runnersService(keeping, clock, null, undefined, products), state, inserted };
}

const lead = (more: Partial<JobRow> = {}) =>
  jobRow({ line: '/omni:ultra-yolo shop-12', repo: PLAN, sent_by: OLGA, status: 'running', runner_id: 'r', claimed_at: T0.toISOString(), running_at: T0.toISOString(), ...more });

const child = (parent: string, line = CHILD_LINE, repo = 'demo-org/api') => ({ line, repo, target: { kind: 'any' as const }, parent });

describe('a child job, sent under its lead', () => {
  it('is queued on its target with its lead, and its /omni:ultra-wave --only runs there', async () => {
    const running = lead();
    const w = world([running]);
    const sent = await w.service.send(OLGA, child(running.id));
    expect(sent).toMatchObject({ ok: true, value: { status: 'queued', line: CHILD_LINE, repo: 'demo-org/api' } });
    expect(w.inserted).toEqual([expect.objectContaining({ parentJobId: running.id, repo: 'demo-org/api', workspaceId: WORKSPACE })]);
    expect(w.state.jobs.find((job) => job.repo === 'demo-org/api')?.parent_job_id).toBe(running.id);
  });

  it('a lead still queued takes a child too', async () => {
    const queued = lead({ status: 'queued', runner_id: null, claimed_at: null, running_at: null });
    const w = world([queued]);
    expect((await w.service.send(OLGA, child(queued.id))).ok).toBe(true);
  });

  it('refuses a lead of another workspace, or none, as no such lead, and queues nothing (BR-PRODUCT-63)', async () => {
    const theirs = lead({ workspace_id: ELSEWHERE, sent_by: EVE });
    const w = world([theirs]);
    const missing = { ok: false, kind: 'missing', error: 'No such lead job in this workspace.' };
    expect(await w.service.send(OLGA, child(theirs.id))).toEqual(missing);
    expect(await w.service.send(OLGA, child('00000000-0000-4000-8000-00000000dead'))).toEqual(missing);
    expect(w.inserted).toEqual([]);
  });

  it.each([
    ['done', { status: 'done', ended_at: T0.toISOString() }, 'has ended (done)'],
    ['failed', { status: 'failed', ended_at: T0.toISOString() }, 'has ended (failed)'],
    ['cancelled', { status: 'cancelled', ended_at: T0.toISOString() }, 'has ended (cancelled)'],
    ['asked to stop', { cancel_requested: true }, 'was asked to stop'],
  ] as const)('refuses a lead whose state is %s, and queues nothing', async (_name, more, words) => {
    const ended = lead(more);
    const w = world([ended]);
    const sent = await w.service.send(OLGA, child(ended.id));
    expect(sent).toMatchObject({ ok: false, kind: 'conflict' });
    expect(sent.ok ? '' : sent.error).toContain(words);
    expect(w.inserted).toEqual([]);
  });

  it('still refuses an ultra line on a target when the child is not its own repository\'s part, or its lead runs elsewhere', async () => {
    const running = lead();
    const elsewhere = lead({ repo: 'demo-org/web', line: '/omni:yolo 3' });
    const w = world([running, elsewhere]);
    for (const [line, parent] of [
      ['/omni:ultra-wave shop-12 --only demo-org/web --cap 2', running.id],
      ['/omni:ultra-wave shop-12 --cap 2', running.id],
      ['/omni:ultra-yolo shop-12', running.id],
      [CHILD_LINE, elsewhere.id],
    ] as const) {
      expect(await w.service.send(OLGA, child(parent, line)), line).toMatchObject({ ok: false, kind: 'malformed' });
    }
    expect(w.inserted).toEqual([]);
  });

  it('a job sent with no lead is queued as before, with none', async () => {
    const w = world();
    expect((await w.service.send(OLGA, { line: '/omni:yolo 3', repo: 'demo-org/api', target: { kind: 'any' } })).ok).toBe(true);
    expect(w.inserted[0]?.parentJobId).toBeUndefined();
  });
});

describe('POST /api/runners/jobs with a parent', () => {
  const deps = (w: ReturnType<typeof world>): RunnersDeps => ({
    connect: null, session: () => Promise.resolve(OLGA), service: w.service, log: () => undefined,
  });

  it('takes the parent beside the line, and refuses one that is no job id', () => {
    expect(ChildSendRequestSchema.safeParse(child('00000000-0000-4000-8000-000000000001')).success).toBe(true);
    expect(ChildSendRequestSchema.safeParse({ ...child('job-1') }).success).toBe(false);
    expect(ChildSendRequestSchema.safeParse({ line: '/omni:yolo 3', repo: 'demo-org/api', target: { kind: 'any' } }).success).toBe(true);
    expect(ChildSendRequestSchema.safeParse({ ...child('00000000-0000-4000-8000-000000000001'), lead: 'x' }).success).toBe(false);
  });

  it('queues the child through the route', async () => {
    const running = lead();
    const w = world([running]);
    const response = await sendJob(new Request('http://omni.test/api/runners/jobs', { method: 'POST', body: JSON.stringify(child(running.id)) }), deps(w));
    expect(response.status).toBe(200);
    expect(w.inserted[0]?.parentJobId).toBe(running.id);
  });
});

describe('the pure rules', () => {
  it('leadRefusal() reads a lead of the workspace still running its course as none', () => {
    expect(leadRefusal(lead(), WORKSPACE)).toBeNull();
    expect(leadRefusal(null, WORKSPACE)?.kind).toBe('missing');
    expect(leadRefusal(lead(), ELSEWHERE)?.kind).toBe('missing');
  });

  it('onlyOf() reads --only, lower case, wherever it stands', () => {
    expect(onlyOf('shop-12 --only Demo-Org/API --cap 2')).toBe('demo-org/api');
    expect(onlyOf('shop-12 --cap 2 --only demo-org/api')).toBe('demo-org/api');
    expect(onlyOf('shop-12 --cap 2')).toBeNull();
    expect(onlyOf('shop-12 --only-not demo-org/api')).toBeNull();
  });

  it('childFromPlan() allows /omni:ultra-wave --only <repo> on repo under a lead in its product\'s plan repository only', () => {
    const plans = [{ plan: PLAN, repos: ['demo-org/api'] }, { plan: 'demo-org/other-plan', repos: ['demo-org/web'] }];
    const base = { skill: 'ultra-wave', args: 'shop-12 --only demo-org/api --cap 1', repo: 'demo-org/api', leadRepo: PLAN, plans };
    expect(childFromPlan(base)).toBe(true);
    expect(childFromPlan({ ...base, repo: 'Demo-Org/Api', leadRepo: 'Demo-Org/Plan' })).toBe(true);
    expect(childFromPlan({ ...base, skill: 'ultra-yolo' })).toBe(false);
    expect(childFromPlan({ ...base, leadRepo: 'demo-org/other-plan' })).toBe(false);
    expect(childFromPlan({ ...base, args: 'shop-12 --only demo-org/web --cap 1', repo: 'demo-org/web' })).toBe(false);
  });
});

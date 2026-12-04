import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { parsePr, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { createLogger } from 'omni-loop/kit/lib/log/log.ts';
import type { CiWait } from 'omni-loop/kit/lib/runner/log.ts';
import { fakeSnapshotStore } from '../dossier/snapshot/store.fake';
import { STAGE_SIGNATURE_HEADER } from '../stages/event/event';
import { fakeStageStore } from '../stages/store.fake';
import { syncStages, type SyncDeps } from '../stages/sync/sync';
import { receiveTouch, type TouchedDeps } from '../touched/touched';
import { CI_PARK_LOOKBACK_MS, CI_PARK_MS, type CiChecks, type CiGithub, type CiPull } from './continue-ci';
import { API_KEY, EVE, fakeStore, jobRow, OLGA, T0 } from './fixtures/store.fake';
import type { ContinuationsRepository, JobRow } from './runners.repository';
import { continuationsService } from './runners.service';

vi.mock('server-only', () => ({}));

// PRD 3480 s3: a bug fix parked for CI is continued by the two triggers that ask, a touch on its pull request and the sync,
// over the runners' fake store and a fake GitHub: never GitHub, never a database. The decision's own conditions are
// proven alone in ./continue-ci.test.ts; here, what is read, what is queued, and that it is queued once.

const MINUTE = 60_000;
const after = (ms: number) => new Date(T0.getTime() + ms);
const LINK = 'https://hooks.example.com/omni';
const PR = parsePr(77);
// The touch's and the sync's secrets, built at runtime.
const SECRET = ['stage', 'event', 'test'].join('-');
const SYNC_SECRET = ['sync', 'secret', 'test'].join('-');

const waiting = (more: Partial<CiWait> = {}): CiWait => ({
  repo: 'demo-org/app', pr: PR, wait: 'red', reproduction: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b', fix: null, test: 'planning refuses another tenant', attempt: 1, ...more,
});

/** Olga's key's bug fix of issue 612, sent to the fleet cia for a support ticket, parked at T0 waiting red on pull request 77. */
const parked = (more: Partial<JobRow> = {}) => jobRow({
  line: '/omni:bug-fix #612', status: 'done', outcome: 'waiting-ci', ci_wait: waiting(), ended_at: T0.toISOString(),
  sent_by: OLGA, sent_by_key: API_KEY, to_fleet: 'cia', acting_for: 'ticket-9', notify_url: LINK, ...more,
});

/** The parks' storage over the fake's jobs: done with `waiting-ci`, of one pull request or ended since a time, oldest first. */
function parks(state: { jobs: JobRow[] }, asked: unknown[]): ContinuationsRepository {
  const unused = () => Promise.reject(new Error('not read by the CI continuation'));
  return {
    fixWhenAnswered: unused,
    prdJobs: unused,
    insertContinuation: unused,
    parkedJobs: (scope) => {
      asked.push(scope);
      return Promise.resolve(state.jobs
        .filter((j) => j.status === 'done' && j.outcome === 'waiting-ci')
        .filter((j) => ('repo' in scope ? j.repo === scope.repo && j.ci_wait?.pr === scope.pr : (j.ended_at ?? '') >= scope.endedSince))
        .map((j) => ({ ...j })));
    },
  };
}

/** GitHub as the continuation reads it: the pull request as given, the awaited commit's runs as given; each read recorded. */
function fakeGithub(pull: CiPull | null = { state: 'open', merged: false, head: 'fix/612-tenant-guard', body: 'Closes #612' }, checks: CiChecks | null = { total: 3, completed: 3 }) {
  const reads: string[] = [];
  const github: CiGithub = {
    pull: (repo, pr) => { reads.push(`pull ${repo}#${String(pr)}`); return Promise.resolve(pull); },
    checks: (repo, sha) => { reads.push(`checks ${repo}@${sha.slice(0, 7)}`); return Promise.resolve(checks); },
  };
  return { github, reads };
}

function world(jobs: JobRow[], github = fakeGithub(), now = after(10 * MINUTE)) {
  const { store, state } = fakeStore({ jobs, now: () => now });
  const asked: unknown[] = [];
  const service = continuationsService(store, parks(state, asked));
  const queued = () => state.jobs.filter((j) => j.continues !== undefined && j.continues !== null);
  return { state, asked, queued, ...github, continueCi: (scope: Parameters<typeof service.continueCi>[0]) => service.continueCi(scope, github.github, now) };
}

/** The touch route, its every repository matching no dossier, asking the world to continue the parks of the touch's pull request. */
function touching(w: ReturnType<typeof world>) {
  const later: (() => Promise<void>)[] = [];
  const note = vi.fn();
  const log = vi.fn();
  const deps: TouchedDeps = {
    secret: SECRET,
    workspacesOf: () => Promise.resolve([]),
    prdByTopic: () => Promise.resolve(null),
    snapshotsOf: () => Promise.resolve([]),
    snapshot: {
      store: fakeSnapshotStore(), reader: { summary: () => Promise.resolve(null), forget: () => {} },
      pausedUntil: () => Promise.resolve(null), now: () => T0.getTime(), later: (task) => { later.push(task); }, log,
    },
    continueCi: (pull) => w.continueCi(pull),
    note,
    log,
  };
  const touch = async (body: Record<string, unknown>) => {
    const text = JSON.stringify(body);
    const signature = `sha256=${createHmac('sha256', SECRET).update(text).digest('hex')}`;
    const reply = await receiveTouch({ body: text, headers: new Headers({ [STAGE_SIGNATURE_HEADER]: signature }) }, deps);
    for (const task of later.splice(0)) await task();
    return reply;
  };
  return { touch, note, log };
}

describe('a touch on a parked job\'s pull request', () => {
  it('AC-5: queues one relaunch of the bug fix, carrying its key, maker, target, link and the job it continues', async () => {
    const job = parked();
    const w = world([job]);
    const { touch, note } = touching(w);
    expect((await touch({ repository: 'Demo-Org/App', pr: 77 })).status).toBe(202);
    expect(w.queued()).toEqual([expect.objectContaining({
      line: `/omni:bug-fix #612 --ci ${job.id}`, repo: 'demo-org/app', status: 'queued', sent_by: OLGA, sent_by_key: API_KEY,
      to_runner: null, to_fleet: 'cia', acting_for: 'ticket-9', notify_url: LINK, continues: job.id,
    })]);
    expect(w.asked).toEqual([{ repo: 'demo-org/app', pr: PR }]);
    expect(w.reads).toEqual(['pull demo-org/app#77', 'checks demo-org/app@1a2b3c4']);
    expect(note).toHaveBeenCalledWith(expect.objectContaining({ event: 'touch', outcome: 'ok', repo: 'demo-org/app', message: expect.stringContaining(`job ${job.id} was parked for CI, continued as job`) as unknown }));
  });

  it('AC-5: a second touch, or the sync after it, queues none', async () => {
    const job = parked();
    const w = world([job]);
    const { touch } = touching(w);
    await touch({ repository: 'demo-org/app', pr: 77 });
    await touch({ repository: 'demo-org/app', pr: 77 });
    const swept = await w.continueCi('all');
    expect(w.queued()).toHaveLength(1);
    expect(swept).toEqual([{ job: job.id, repo: 'demo-org/app', queued: null, why: `job ${job.id} was continued already, by job ${w.queued()[0]?.id ?? ''}` }]);
  });

  it('AC-5: a closed or merged pull request queues nothing', async () => {
    for (const pull of [{ state: 'closed', merged: false }, { state: 'closed', merged: true }] as const) {
      const w = world([parked()], fakeGithub({ ...pull, head: 'fix/612-tenant-guard', body: 'Closes #612' }));
      await touching(w).touch({ repository: 'demo-org/app', pr: 77 });
      expect(w.queued()).toEqual([]);
      // A closed pull request's runs are never read.
      expect(w.reads).toEqual(['pull demo-org/app#77']);
    }
  });

  it('asks nothing for a touch that names no pull request', async () => {
    const w = world([parked()]);
    await touching(w).touch({ repository: 'demo-org/app', issue: 612 });
    expect(w.asked).toEqual([]);
  });

  it('logs a failure, never throws, and the touch still answers', async () => {
    const w = world([parked()]);
    const t = touching({ ...w, continueCi: () => Promise.reject(new Error('Supabase is down')) });
    expect((await t.touch({ repository: 'demo-org/app', pr: 77 })).status).toBe(202);
    expect(t.log).toHaveBeenCalledWith('touch: the jobs parked for CI on demo-org/app#77 could not be continued — Supabase is down');
  });
});

describe('the parks the service holds back', () => {
  it('reads no GitHub for a job its cancel was asked of, or one waiting on another repository', async () => {
    const cancelled = parked({ cancel_requested: true });
    const w = world([cancelled]);
    expect(await w.continueCi({ repository: 'demo-org/app', pr: PR })).toEqual([{ job: cancelled.id, repo: 'demo-org/app', queued: null, why: `job ${cancelled.id} was asked to cancel` }]);
    const elsewhere = parked({ ci_wait: waiting({ repo: 'elsewhere/app' }) });
    const v = world([elsewhere]);
    expect((await v.continueCi('all'))[0]?.why).toBe(`job ${elsewhere.id} waits on elsewhere/app, not on its own repository demo-org/app`);
    expect([...w.reads, ...v.reads]).toEqual([]);
  });

  it('reads no GitHub for a job on a repository its workspace\'s account does not own: the Omni App reads only its own account\'s', async () => {
    // repo_workspace() places a repository no workspace owns in the sender's own workspace; a park there is never read as the App.
    const stranger = parked({ repo: 'other-org/secret', ci_wait: waiting({ repo: 'other-org/secret' }) });
    const w = world([stranger]);
    expect(await w.continueCi('all')).toEqual([{
      job: stranger.id, repo: 'other-org/secret', queued: null,
      why: 'other-org/secret is not a repository of this workspace\'s GitHub account: the Omni App acts only on its own account\'s repositories',
    }]);
    expect(w.reads).toEqual([]);
    expect(w.queued()).toEqual([]);
  });

  it('reads no runs once two hours have passed, and continues', async () => {
    const w = world([parked()], fakeGithub(undefined, { total: 3, completed: 1 }), after(CI_PARK_MS));
    expect((await w.continueCi({ repository: 'demo-org/app', pr: PR }))[0]?.queued).toEqual(expect.any(String));
    expect(w.reads).toEqual(['pull demo-org/app#77']);
  });

  it('queues nothing for a job whose sender left, or that names no issue its pull request closes', async () => {
    const left = parked({ sent_by: EVE });
    const w = world([left]);
    expect((await w.continueCi('all'))[0]?.why).toBe('its sender is no longer a member of the workspace, or the Omni app sent it');
    const vague = parked({ line: '/omni:bug-fix the planning query fails' });
    const v = world([vague], fakeGithub({ state: 'open', merged: false, head: 'fix/planning', body: 'A body' }));
    expect((await v.continueCi('all'))[0]?.why).toBe(`job ${vague.id} names no issue, and its pull request closes none`);
    expect([...w.queued(), ...v.queued()]).toEqual([]);
  });

  it('answers a park it cannot decide with why, and still decides the others', async () => {
    const first = parked();
    const second = parked({ ci_wait: waiting({ pr: parsePr(78) }) });
    let reads = 0;
    const flaky: CiGithub = {
      pull: (_repo, pr: PrNumber) => {
        reads += 1;
        return reads === 1 ? Promise.reject(new Error('GitHub answered 502 to /pulls/77')) : Promise.resolve({ state: 'open', merged: false, head: `fix/612-${String(pr)}`, body: 'Closes #612' });
      },
      checks: () => Promise.resolve({ total: 1, completed: 1 }),
    };
    const w = world([first, second], { github: flaky, reads: [] });
    const results = await w.continueCi('all');
    expect(results[0]).toEqual({ job: first.id, repo: 'demo-org/app', queued: null, why: `job ${first.id} could not be decided: GitHub answered 502 to /pulls/77` });
    expect(results[1]?.queued).toEqual(expect.any(String));
  });
});

describe('the sync', () => {
  function syncing(w: ReturnType<typeof world>) {
    const lines: string[] = [];
    const deps: SyncDeps = {
      secret: SYNC_SECRET,
      workspaces: () => Promise.resolve([]),
      repositories: () => Promise.resolve([]),
      snapshot: () => Promise.reject(new Error('no repository is read')),
      store: fakeStageStore(() => T0.toISOString()),
      continueCi: () => w.continueCi('all'),
      now: () => T0.toISOString(),
      log: (line) => { lines.push(line); },
      runLog: createLogger({ sink: (line) => lines.push(line), clock: () => 0 }),
    };
    const sync = () => syncStages(new Request('http://galaxy.test/api/stages/sync', { method: 'POST', headers: { authorization: `Bearer ${SYNC_SECRET}` } }), deps);
    return { sync, lines };
  }

  it('AC-7: continues a park two hours after it ended, its runs still running, though no touch came', async () => {
    const job = parked();
    const now = after(CI_PARK_MS);
    const w = world([job], fakeGithub(undefined, { total: 3, completed: 1 }), now);
    const { sync, lines } = syncing(w);
    expect((await sync()).status).toBe(200);
    expect(w.queued()).toEqual([expect.objectContaining({ line: `/omni:bug-fix #612 --ci ${job.id}`, continues: job.id, sent_by_key: API_KEY })]);
    expect(w.asked).toEqual([{ endedSince: new Date(now.getTime() - CI_PARK_LOOKBACK_MS).toISOString() }]);
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toContainEqual(expect.objectContaining({ event: 'ci-continue', outcome: 'ok', repo: 'demo-org/app' }));
  });

  it('AC-7: holds a park back while its runs still run, before two hours', async () => {
    const w = world([parked()], fakeGithub(undefined, { total: 3, completed: 1 }), after(CI_PARK_MS - MINUTE));
    await syncing(w).sync();
    expect(w.queued()).toEqual([]);
  });

  it('logs a failure, and the run still answers', async () => {
    const w = world([]);
    const { sync, lines } = syncing({ ...w, continueCi: () => Promise.reject(new Error('Supabase is down')) });
    expect((await sync()).status).toBe(200);
    expect(lines).toContain('stages sync: the jobs parked for CI were not continued — Supabase is down');
  });
});

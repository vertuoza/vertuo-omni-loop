import { describe, expect, it } from 'vitest';
import { parsePr } from 'omni-loop/kit/lib/ids.ts';
import type { CiGithub } from './continue-ci';
import type { ContinuationsRepository, JobRow, RunnerRow } from './runners.repository';
import { continuationsService, runnersService } from './runners.service';
import { OTHER_INSTALLATION, stubGithub, type Installed } from './fixtures/github.fake';
import { API_KEY, fakeStore, jobRow, KEY_APP, MO, OLGA, runnerRow, SHARED, T0, type KeyState } from './fixtures/store.fake';

// The Omni App acts for a workspace only on its own GitHub account's repositories. repo_workspace() places a repository no
// workspace owns in the caller's first workspace, so a job can name another account's repository that the public Omni App is
// installed on: its token must never be minted, nor GitHub even asked where the App is installed (which would tell the sender
// whether it is). A job of a key's own App is the workspace's own App acting, and is left as it was. The service on the store's
// fake (WORKSPACE's account is demo-org) and a stubbed GitHub.

/** A repository of an account with the Omni App installed and no workspace of its own. */
const STRANGER = 'other-org/secret';
const INSTALLED: Record<string, Installed> = { [STRANGER]: OTHER_INSTALLATION };
const RUNNER: RunnerRow = runnerRow({ id: SHARED, name: 'shared', slots: 1, github_app: true, repos: ['demo-org/app', STRANGER] });
const WORKS: KeyState = { id: API_KEY, app: KEY_APP, working: true };

const pageJob = (more: Partial<JobRow> = {}) => jobRow({ sent_by: MO, line: '/omni:yolo 2573', ...more });
const running = (more: Partial<JobRow> = {}) => pageJob({ status: 'running', runner_id: SHARED, claimed_at: T0.toISOString(), running_at: T0.toISOString(), ...more });

function world(jobs: JobRow[], keys: KeyState[] = []) {
  let now = T0;
  const { store, state, products } = fakeStore({ jobs, runners: [RUNNER], keys, now: () => now });
  const stub = stubGithub({}, INSTALLED);
  const clock = { now: () => now, sleep: (ms: number) => { now = new Date(now.getTime() + ms); return Promise.resolve(); } };
  return { service: runnersService(store, clock, stub.deps, undefined, products), state, asked: stub.asked };
}

describe('a job on a repository its workspace\'s account does not own', () => {
  it('is never handed an Omni App token: the claim ends it failed, and GitHub is not asked where the App is installed', async () => {
    const w = world([pageJob({ repo: STRANGER })]);
    await w.service.next(OLGA, SHARED);
    expect(w.asked.installations).toEqual([]);
    expect(w.asked.minted).toEqual([]);
    expect(w.state.jobs[0]).toMatchObject({ status: 'failed' });
    expect(w.state.jobs[0]?.reason).toContain(`${STRANGER} is not a repository of this workspace's GitHub account`);
  });

  it('gets no fresh token while it runs', async () => {
    const job = running({ repo: STRANGER });
    const w = world([job]);
    const served = await w.service.githubToken(OLGA, job.id);
    expect(served.ok).toBe(false);
    expect(w.asked.installations).toEqual([]);
    expect(w.asked.minted).toEqual([]);
  });

  it('still runs as the key\'s own App when its key holds one: that App is the workspace\'s own', async () => {
    const w = world([pageJob({ repo: STRANGER, sent_by: OLGA, sent_by_key: API_KEY })], [WORKS]);
    await w.service.next(OLGA, SHARED);
    expect(w.asked.minted.map((minted) => [minted.appId, minted.repositories])).toEqual([['123456', [STRANGER]]]);
  });
});

describe('a job on its workspace\'s own repository', () => {
  it('is handed an Omni App token as before', async () => {
    const w = world([pageJob({ repo: 'demo-org/app' })]);
    await w.service.next(OLGA, SHARED);
    expect(w.asked.minted.map((minted) => minted.repositories)).toEqual([['demo-org/app']]);
    expect(w.state.jobs[0]).toMatchObject({ status: 'claimed' });
  });
});

describe('a bug fix parked for CI on a repository its workspace\'s account does not own', () => {
  it('is held back with the reason, GitHub never read as the App and nothing queued', async () => {
    const parked = pageJob({
      repo: STRANGER, line: '/omni:bug-fix #612', status: 'done', outcome: 'waiting-ci', ended_at: T0.toISOString(),
      ci_wait: { repo: STRANGER, pr: parsePr(77), wait: 'red', reproduction: 'a'.repeat(40), fix: null, test: 'the fix', attempt: 1 },
    });
    const { store } = fakeStore({ jobs: [parked], now: () => T0 });
    const unused = () => Promise.reject(new Error('not read by the CI continuation'));
    const continuations: ContinuationsRepository = {
      fixWhenAnswered: unused, prdJobs: unused, insertContinuation: unused, parkedJobs: () => Promise.resolve([{ ...parked }]),
    };
    const reads: string[] = [];
    const github: CiGithub = {
      pull: (repo) => { reads.push(`pull ${repo}`); return Promise.resolve(null); },
      checks: (repo) => { reads.push(`checks ${repo}`); return Promise.resolve(null); },
    };
    const answered = await continuationsService(store, continuations).continueCi('all', github, T0);
    expect(answered).toEqual([{
      job: parked.id, repo: STRANGER, queued: null,
      why: `${STRANGER} is not a repository of this workspace's GitHub account: the Omni App acts only on its own account's repositories`,
    }]);
    expect(reads).toEqual([]);
  });
});

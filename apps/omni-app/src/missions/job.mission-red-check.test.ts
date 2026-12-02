import { describe, expect, it } from 'vitest';
import { parseIssue, parsePr, parsePrd, type PrdNumber, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import type { ClaimedJob } from '../jobs/ledger.ts';
import type { MissionBranches } from './branch.ts';
import type { CheckRun, PullRead } from './gate.ts';
import { MISSION_KIND, missionHandler } from './job.ts';
import type { BranchChecks, MissionJoins } from './join.ts';
import type { BranchCommit, MissionLandings, MissionPull } from './landing.ts';
import { fakeMissionStore } from './store.fake.ts';
import type { MissionRecord } from './store.ts';
import type { PrdFacts } from './supervisor.ts';

// Bug #3471: once every PRD of a mission joined its branch, the mission pull request (mission branch -> main) waits for a person to
// land it. Mission #3319's, #3470, had its `budgets` check red, and the mission went on waiting on a person, "every product PRD is on
// mission/…: a person lands it", sending nothing: a person trimmed the form by hand. At `alone` a red check on the fleet's own mission
// pull request is the fleet's to fix, as a red check on a PRD's target pull request is (bug #3452): one `/omni:pr-care --pr <n> --once`
// job, once per head of the mission branch and three times at most, then a person, saying why. A pending check is not red, and below
// `alone` the mission waits on a person as before.

const ID = '5e2f7a1c-8b3d-4e6f-9a0b-1c2d3e4f5a6b';
const NOW = Date.parse('2027-02-03T09:00:00Z');
const BRANCH = 'mission/12-faster-quotes';
const HEAD = 'a'.repeat(40);
const p = (n: number): PrdNumber => parsePrd(n);
const pr = (n: number): PrNumber => parsePr(n);
const CARE = '/omni:pr-care --pr 60 --once';

const record = (level: MissionRecord['level']): MissionRecord => ({
  id: ID,
  workspace: 'ws-1',
  repo: 'acme/widgets',
  fleet: 'night-shift',
  number: parseIssue(12),
  title: 'Faster quotes',
  level,
  status: 'running',
  waitingOn: null,
  parallel: 1,
  scope: { prds: [p(1)], roadmaps: [] },
});
const facts = (n: number): PrdFacts => ({ prd: p(n), approval: 'standing', stage: 'open', blockers: [], territory: [`apps/area-${String(n)}/`], page: `page-${String(n)}` });

const claimed: ClaimedJob = {
  id: 'bg-1',
  kind: MISSION_KIND,
  key: `mission:${ID}`,
  subject: 'acme/widgets',
  payload: { mission: ID },
  tries: 1,
  claim: 'claim-1',
  claimedUntil: new Date(NOW + 300_000).toISOString(),
  progress: {},
  lane: `mission:${ID}`,
};

const branches: MissionBranches = { prepare: () => Promise.resolve({ ok: true, cut: false }) };

/** A commit time, `minutes` after the mission branch's first head was committed. */
const at = (minutes: number): string => new Date(NOW - 60_000 * (60 - minutes)).toISOString();

const passing = (number: number): PullRead => ({
  number,
  url: `https://github.com/acme/widgets/pull/${String(number)}`,
  title: `feat: PRD ${String(number)}`,
  state: 'open',
  draft: false,
  merged: false,
  base: BRANCH,
  defaultBranch: 'main',
  head: HEAD,
  runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null }],
  statuses: [],
  reviews: [{ body: '<!-- omni-review: 1 pass -->', commit: HEAD }],
  items: { ranks: [] },
});

/** The mission branch's checks: `test` green, `budgets` with `status` and `conclusion`. */
const budgets = (status: string, conclusion: string | null): CheckRun[] => [
  { id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null },
  { id: 2, name: 'budgets', status, conclusion, title: null },
];

/** A GitHub whose feature pull request passes the gate, whose mission pull request opens on the first join, and whose branch's checks the test sets. */
function githubOf() {
  const pulls: Record<number, PullRead> = { 41: passing(41) };
  const branch: BranchCommit[] = [];
  const mission: MissionPull[] = [];
  const head = { sha: HEAD, committedAt: at(0), runs: budgets('completed', 'success') };
  const joins: MissionJoins = {
    read: (where) => Promise.resolve({ ...(pulls[where.pr] ?? passing(where.pr)) }),
    merge: (where) => {
      const pull = pulls[where.pr];
      if (pull) pulls[where.pr] = { ...pull, merged: true, state: 'closed' };
      branch.push({ sha: String(where.pr).repeat(20).slice(0, 40), pr: where.pr });
      return Promise.resolve({ ok: true });
    },
    checks: (): Promise<BranchChecks> => Promise.resolve({ head: head.sha, runs: head.runs, statuses: [] }),
    movedAt: () => Promise.resolve(head.committedAt),
    committedAt: () => Promise.resolve(head.committedAt),
  };
  const landings: MissionLandings = {
    landings: () => Promise.resolve({ defaultBranch: 'main', pulls: mission.map((one) => ({ ...one, carried: [...one.carried] })) }),
    branch: () => Promise.resolve({ commits: branch.map((one) => ({ ...one })), link: 'Closes #{prd}' }),
    write: ({ pull, title, body }) => {
      if (pull !== null) {
        const open = mission.find((one) => one.number === pull);
        if (open) Object.assign(open, { title, body });
        return Promise.resolve({ ok: true, number: pull, url: `https://github.com/acme/widgets/pull/${String(pull)}`, created: false });
      }
      const number = pr(60 + mission.length);
      mission.push({ number, url: `https://github.com/acme/widgets/pull/${String(number)}`, open: true, merged: false, title, body, carried: [] });
      return Promise.resolve({ ok: true, number, url: `https://github.com/acme/widgets/pull/${String(number)}`, created: true });
    },
  };
  return { joins, landings, head, mission };
}

/** A mission at `level` whose one PRD ended Ready and joined, its mission pull request #60 open, then its `budgets` check ended `conclusion`. */
async function joinedThenRed(level: MissionRecord['level'], { status = 'completed', conclusion = 'failure' }: { status?: string; conclusion?: string | null } = {}) {
  const gh = githubOf();
  const fake = fakeMissionStore({ mission: record(level), facts: [facts(1)] });
  const run = () => missionHandler({ store: fake.store, branches, joins: gh.joins, landings: gh.landings, galaxyUrl: 'https://omni.example.com', refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined })(claimed);
  await run();
  fake.end(p(1), { status: 'done', outcome: 'ready', prUrl: 'https://github.com/acme/widgets/pull/41' });
  await run();
  await run();
  Object.assign(gh.head, { runs: budgets(status, conclusion) });
  await run();
  const cares = () => fake.cares().map(({ line }) => line);
  /** The fleet's job ended, and the mission branch moved to a new head whose `budgets` check ended `outcome`. */
  const pushed = async (sha: string, minutes: number, outcome: string) => {
    fake.endCare(CARE, { status: 'done' }, '13:00:00 Done: ok');
    Object.assign(gh.head, { sha, committedAt: at(minutes), runs: budgets('completed', outcome) });
    await run();
  };
  return { fake, gh, run, cares, pushed };
}

describe('a red check on the mission pull request once every PRD joined, at alone (bug #3471)', () => {
  it('mission #3319: the fleet sends one /omni:pr-care job on the mission pull request, and no person is asked yet', async () => {
    const { fake, gh, cares } = await joinedThenRed('alone');
    expect(gh.mission.map((one) => one.number)).toEqual([pr(60)]);
    expect(cares()).toEqual([CARE]);
    expect(fake.mission().status).toBe('running');
    expect(fake.events().filter((one) => one.kind === 'dispatched').map((one) => one.sentence)).toContainEqual(
      expect.stringContaining(`the mission pull request acme/widgets #60: budgets failed on its head: sent ${CARE}`),
    );
  });

  it('sends it once per head, and names the fleet’s job while it runs', async () => {
    const { fake, run, cares } = await joinedThenRed('alone');
    await run();
    expect(cares()).toEqual([CARE]);
    expect(fake.mission().waitingOn).toContain(`the fleet sent ${CARE} to follow its CI`);
  });

  it('the same check still red on the same head once the fleet’s job ended waits on a person, saying why', async () => {
    const { fake, run, cares } = await joinedThenRed('alone');
    fake.endCare(CARE, { status: 'done' }, '13:00:00 Done: ok');
    await run();
    expect(cares()).toEqual([CARE]);
    expect(fake.mission().status).toBe('waiting');
    expect(fake.mission().waitingOn).toContain(`acme/widgets #60: budgets still fails on its head once the fleet's ${CARE} ended: fix it by hand`);
  });

  it('a new head that fails again goes to the fleet again, three times at most, then waits on a person', async () => {
    const { fake, cares, pushed } = await joinedThenRed('alone');
    await pushed('b'.repeat(40), 10, 'failure');
    await pushed('c'.repeat(40), 20, 'failure');
    expect(cares()).toEqual([CARE, CARE, CARE]);
    await pushed('d'.repeat(40), 30, 'failure');
    expect(cares()).toEqual([CARE, CARE, CARE]);
    expect(fake.mission().waitingOn).toContain(`acme/widgets #60: budgets still fails after the fleet's 3 tries: fix it by hand`);
  });

  it('a check still running is not red: nothing is sent', async () => {
    const { cares } = await joinedThenRed('alone', { status: 'in_progress', conclusion: null });
    expect(cares()).toEqual([]);
  });

  it('below alone, the mission waits on a person to land it, as before, and sends nothing', async () => {
    const { fake, cares } = await joinedThenRed('own-branch');
    expect(cares()).toEqual([]);
    expect(fake.mission().status).toBe('waiting');
  });
});

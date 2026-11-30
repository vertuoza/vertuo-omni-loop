import { describe, expect, it } from 'vitest';
import { parseIssue, parsePr, parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import type { ClaimedJob } from '../jobs/ledger.ts';
import type { MissionBranches } from './branch.ts';
import type { PullRead } from './gate.ts';
import { MISSION_KIND, missionHandler } from './job.ts';
import type { MissionJoins } from './join.ts';
import { fakeMissionStore } from './store.fake.ts';
import type { MissionRecord } from './store.ts';

// Bug #3404: at `alone`, a mission's product PRD whose build ended ready went straight to the join, whose merge gate asks for the
// Reviewer's pass on each target pull request (PRD omni-loop-21, spec section 2: "the merge gate that exists today: green checks, the
// Reviewer's pass, no open high or human-action item"). No Reviewer was ever sent for a product PRD, so it waited for good: mission
// #3319 read "PRD omni-loop-28 waits to join mission/3319-…: … #3303: the Reviewer has not reviewed it" on a green, ready pull request.
// A product PRD's build that ended ready is handed to the Reviewer (`/omni:review <key>-<n>`), as a repository PRD's build sent for
// review is, without a new build and without a repair.

const ID = '0b7c1f6e-3a52-4d8e-9f10-2c4b6a8d0e28';
const NOW = Date.parse('2027-01-31T09:00:00Z');
const P28 = parseProductPrdId('omni-loop-28');
const BRANCH = 'mission/12-faster-quotes';
const HEAD = 'd'.repeat(40);

const record = (over: Partial<MissionRecord> = {}): MissionRecord => ({
  id: ID,
  workspace: 'ws-1',
  repo: 'acme/widgets',
  fleet: 'night-shift',
  number: parseIssue(12),
  title: 'Faster quotes',
  level: 'alone',
  status: 'running',
  waitingOn: null,
  parallel: 1,
  scope: { prds: [], roadmaps: [] },
  products: { prds: [P28], roadmaps: [] },
  ...over,
});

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

/** The target pull request as GitHub shows it: green and ready, into the mission branch, with no Reviewer review on it. */
const unreviewed = (): PullRead => ({
  number: 31,
  url: 'https://github.com/acme/widgets/pull/31',
  title: 'Part of omni-loop-28',
  state: 'open',
  draft: false,
  merged: false,
  base: BRANCH,
  defaultBranch: 'main',
  head: HEAD,
  runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null }],
  statuses: [],
  reviews: [],
  items: { ranks: [], open: [] },
});

function setup() {
  const merged: number[] = [];
  const joins: MissionJoins = {
    read: () => Promise.resolve(unreviewed()),
    merge: ({ pr }) => {
      merged.push(pr);
      return Promise.resolve({ ok: true });
    },
    targets: () => Promise.resolve([{ repo: 'acme/widgets', pr: parsePr(31) }]),
  };
  const fake = fakeMissionStore({ mission: record(), facts: [], products: [{ prd: P28, approval: 'standing', blockers: [], targets: ['acme/widgets'], items: { ranks: [], open: [] } }] });
  const run = () => missionHandler({ store: fake.store, branches, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined, joins })(claimed);
  const sentences = (kind: string) => fake.events().filter((event) => event.kind === kind).map((event) => event.sentence);
  return { fake, run, sentences, merged };
}

describe('a product PRD whose build ended ready, at alone (bug #3404)', () => {
  it('omni-loop-28: its build ended on /omni:mega-pr-care, so the next run sends the Reviewer, with no new build and no repair', async () => {
    const { fake, run, sentences, merged } = setup();
    await run();
    fake.endProduct(P28, { status: 'done', outcome: null }, `12:00:00 Done: target PRs ready\n12:00:01 /omni:mega-pr-care ${P28}`);
    await run();
    expect(sentences('dispatched').filter((one) => one.startsWith(`Sent /omni:review ${P28} `))).toHaveLength(1);
    expect(fake.mission().waitingOn ?? '').not.toContain('the Reviewer has not reviewed it');
    expect(fake.productJobs()).toHaveLength(1);
    expect(fake.repairJobs()).toEqual([]);
    expect(merged).toEqual([]);
  });
});

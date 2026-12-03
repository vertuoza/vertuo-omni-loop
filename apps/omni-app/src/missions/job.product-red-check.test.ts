import { describe, expect, it } from 'vitest';
import { parseIssue, parsePr, parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import { reviewMarker } from 'omni-loop/kit/lib/review/verdict.ts';
import type { ClaimedJob } from '../jobs/ledger.ts';
import type { MissionBranches } from './branch.ts';
import type { CheckRun, PullRead } from './gate.ts';
import { MISSION_KIND, missionHandler } from './job.ts';
import type { MissionJoins } from './join.ts';
import { fakeMissionStore } from './store.fake.ts';
import type { MissionRecord } from './store.ts';

// Bug #3452: at `alone`, a product PRD whose target pull request had every review step done, its merge review passed, waited on a
// person when one check of it failed. Mission #3319 read "PRD omni-loop-30 waits to join mission/3319-…: … #3413: check failed",
// the check red for the CI's own reason (docker could not start its database), and sent nothing. A red check on the fleet's own
// pull request is the fleet's to fix: the mission sends the PRD's build again (`/omni:ultra-yolo <key>-<n> --base-of …`), whose
// finish follows the target pull request's CI until it is green (it reads the CI page, reruns a failure that is not the code's, or
// fixes it), once per head of that pull request and three times at most (`limits.attempts`' default), and only then waits on a
// person. A check that ended cancelled or neutral keeps its rule (BL-GATE-1), and no red check is ever read green.

const ID = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const NOW = Date.parse('2027-01-31T09:00:00Z');
const P30 = parseProductPrdId('omni-loop-30');
const BRANCH = 'mission/12-faster-quotes';
const HEAD = 'd'.repeat(40);
const BUILD = `/omni:ultra-yolo ${P30} --base-of acme/widgets=${BRANCH}`;

const record = (): MissionRecord => ({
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
  products: { prds: [P30], roadmaps: [] },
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

/** A commit time, `minutes` after the first head was committed. */
const at = (minutes: number): string => new Date(NOW - 60_000 * (60 - minutes)).toISOString();

/** The target pull request's one check, `check`, ended with `conclusion`. */
const check = (conclusion: string): CheckRun[] => [
  { id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null },
  { id: 2, name: 'check', status: 'completed', conclusion, title: null },
];

/** A mission whose product PRD's build ended ready and whose target pull request the Reviewer passed on its head, its `check` ended `conclusion`. */
async function passedThenRed(conclusion = 'failure') {
  const pull = { head: HEAD, committedAt: at(0), runs: check(conclusion) };
  const reviews: { body: string; commit: string }[] = [];
  const merged: number[] = [];
  const read = (): PullRead => ({
    number: 51,
    url: 'https://github.com/acme/widgets/pull/51',
    title: `Part of ${P30}`,
    state: 'open',
    draft: false,
    merged: false,
    base: BRANCH,
    defaultBranch: 'main',
    head: pull.head,
    runs: pull.runs,
    statuses: [],
    reviews: [...reviews],
    items: { ranks: [], open: [] },
  });
  // GitHub as the mission reads it: the target pull request's head says when it was committed.
  const github = {
    read: () => Promise.resolve(read()),
    merge: ({ pr }: { pr: number }) => {
      merged.push(pr);
      return Promise.resolve({ ok: true as const });
    },
    targets: () => Promise.resolve([{ repo: 'acme/widgets', pr: parsePr(51) }]),
    movedAt: () => Promise.resolve(at(0)),
    committedAt: () => Promise.resolve(pull.committedAt),
  };
  const joins: MissionJoins = github;
  const fake = fakeMissionStore({ mission: record(), facts: [], products: [{ prd: P30, approval: 'standing', blockers: [], targets: ['acme/widgets'], items: { ranks: [], open: [] } }] });
  const run = () => missionHandler({ store: fake.store, branches, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined, joins })(claimed);
  await run();
  fake.endProduct(P30, { status: 'done', outcome: 'ready' });
  await run();
  reviews.push({ body: `${reviewMarker(1, 'pass')}\n**Round 1 of 2**`, commit: HEAD });
  fake.endProductStep(P30, { status: 'done', outcome: null }, `12:30:00 Done: ok\n12:30:01 /omni:mega-pr-care ${P30}`);
  await run();
  const cares = () => fake.cares().map(({ line }) => line);
  /** The fleet's job pushed a new head, whose `check` ended `conclusion`, and the Reviewer's merge review passed it. */
  const pushed = async (head: string, minutes: number, outcome: string) => {
    fake.endCare(BUILD, { status: 'done' }, `13:00:00 Done: ok\n13:00:01 /omni:mega-pr-care ${P30}`);
    Object.assign(pull, { head, committedAt: at(minutes), runs: check(outcome) });
    await run();
    reviews.push({ body: `${reviewMarker(1, 'pass', true)}\n**Round 1 of 2, merge review: pass**`, commit: head });
    fake.endProductStep(P30, { status: 'done', outcome: null }, `13:10:00 Done: ok\n13:10:01 /omni:mega-pr-care ${P30}`);
    await run();
  };
  return { fake, run, pull, merged, cares, pushed };
}

describe('a product PRD whose target pull request has a failed check, at alone (bug #3452)', () => {
  it('omni-loop-30: the fleet sends its build again to follow the red check, and no person is asked', async () => {
    const { fake, merged, cares } = await passedThenRed();
    expect(merged).toEqual([]);
    expect(cares()).toEqual([BUILD]);
    expect(fake.mission().status).toBe('running');
    expect(fake.events().filter((one) => one.kind === 'dispatched').map((one) => one.sentence)).toContainEqual(
      expect.stringContaining(`PRD ${P30}: acme/widgets #51: check failed on its head: sent ${BUILD}`),
    );
  });

  it('sends it once per head, and names the fleet’s job while it runs', async () => {
    const { fake, run, cares } = await passedThenRed();
    await run();
    expect(cares()).toEqual([BUILD]);
    expect(fake.mission().waitingOn).toContain(`the fleet sent ${BUILD} to follow its CI`);
  });

  it('the same check still red on the same head once the fleet’s job ended waits on a person, saying why', async () => {
    const { fake, run, cares, merged } = await passedThenRed();
    fake.endCare(BUILD, { status: 'done' }, `13:00:00 Done: ok\n13:00:01 /omni:mega-pr-care ${P30}`);
    await run();
    expect(cares()).toEqual([BUILD]);
    expect(merged).toEqual([]);
    expect(fake.mission().waitingOn).toContain(`acme/widgets #51: check still fails on its head once the fleet's ${BUILD} ended: fix it by hand`);
  });

  it('a new head that fails again goes to the fleet again, three times at most, then waits on a person', async () => {
    const { fake, run, cares, pushed } = await passedThenRed();
    await pushed('e'.repeat(40), 10, 'failure');
    expect(cares()).toEqual([BUILD, BUILD]);
    await pushed('f'.repeat(40), 20, 'failure');
    expect(cares()).toEqual([BUILD, BUILD, BUILD]);
    await pushed('a'.repeat(40), 30, 'failure');
    await run();
    expect(cares()).toEqual([BUILD, BUILD, BUILD]);
    expect(fake.mission().waitingOn).toContain(`acme/widgets #51: check still fails after the fleet's 3 tries: fix it by hand`);
  });

  it('a new head whose checks are green joins the mission branch', async () => {
    const { merged, pushed } = await passedThenRed();
    await pushed('e'.repeat(40), 10, 'success');
    expect(merged).toEqual([51]);
  });

  it('a check that ended cancelled keeps its rule: nothing is sent, and it is never read green (BL-GATE-1)', async () => {
    const { fake, merged, cares } = await passedThenRed('cancelled');
    expect(cares()).toEqual([]);
    expect(merged).toEqual([]);
    expect(fake.mission().waitingOn).toContain('check not judged');
  });
});

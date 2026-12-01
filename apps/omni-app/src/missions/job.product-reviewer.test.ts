import { describe, expect, it } from 'vitest';
import { parseIssue, parsePr, parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import { reviewMarker } from 'omni-loop/kit/lib/review/verdict.ts';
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

// ── The Reviewer's rounds of a product PRD (bug #3404) ──────────────────────────

const REVIEW = `/omni:review ${P28}`;
const FIX = `/omni:ultra-yolo-fix ${P28} --for-review --base-of acme/widgets=${BRANCH}`;
const stepKey = (step: string) => `mission:${ID}:prd:${P28}:run:1:${step}`;
const verdict = (round: number, pass: boolean) => ({ body: `${reviewMarker(round, pass ? 'pass' : 'changes')}\n**Round ${String(round)} of 2**`, commit: HEAD });

/** The mission with the target pull request's reviews as `reviews` holds them (`seeded` first), run until its build ended ready. */
async function readied(seeded: PullRead['reviews'] = []) {
  const reviews = [...seeded];
  const merged: number[] = [];
  const joins: MissionJoins = {
    read: () => Promise.resolve({ ...unreviewed(), reviews: [...reviews] }),
    merge: ({ pr }) => {
      merged.push(pr);
      return Promise.resolve({ ok: true });
    },
    targets: () => Promise.resolve([{ repo: 'acme/widgets', pr: parsePr(31) }]),
  };
  const fake = fakeMissionStore({ mission: record(), facts: [], products: [{ prd: P28, approval: 'standing', blockers: [], targets: ['acme/widgets'], items: { ranks: [], open: [] } }] });
  const run = () => missionHandler({ store: fake.store, branches, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined, joins })(claimed);
  await run();
  fake.endProduct(P28, { status: 'done', outcome: 'ready' });
  await run();
  const steps = () => fake.productSteps().map(({ key, line }) => [key, line]);
  /** The latest Reviewer step ends done on `last`, its log's last line, and the mission runs once more. */
  const ends = async (last: string) => {
    fake.endProductStep(P28, { status: 'done', outcome: null }, `12:30:00 Done: ok\n12:30:01 ${last}`);
    await run();
  };
  return { fake, run, reviews, merged, steps, ends };
}

describe("a product PRD's Reviewer rounds (bug #3404)", () => {
  it('round 1 at work holds the join; its pass joins, with no fix and no round 2', async () => {
    const { fake, run, reviews, merged, steps, ends } = await readied();
    expect(steps()).toEqual([[stepKey('review:1'), REVIEW]]);
    await run();
    expect(steps()).toHaveLength(1);
    expect(merged).toEqual([]);
    expect(fake.mission().status).toBe('running');
    reviews.push(verdict(1, true));
    await ends(`/omni:mega-pr-care ${P28}`);
    expect(merged).toEqual([31]);
    expect(steps()).toHaveLength(1);
  });

  it('round 1 asks for changes: the fix goes with --for-review and the bases, then round 2, whose pass joins', async () => {
    const { fake, reviews, merged, steps, ends } = await readied();
    reviews.push(verdict(1, false));
    await ends(`/omni:ultra-yolo-fix ${P28} --for-review`);
    expect(steps()).toEqual([
      [stepKey('review:1'), REVIEW],
      [stepKey('fix:1'), FIX],
    ]);
    await ends(`/omni:review ${P28}`);
    expect(steps().map(([key]) => key)).toEqual([stepKey('review:1'), stepKey('fix:1'), stepKey('review:2')]);
    reviews.push(verdict(2, true));
    await ends(`/omni:mega-pr-care ${P28}`);
    expect(merged).toEqual([31]);
    expect(fake.productJobs()).toHaveLength(1);
    expect(fake.repairJobs()).toEqual([]);
  });

  it('round 2 asks for changes again: a person decides its findings, and no round 3 is sent', async () => {
    const { fake, run, reviews, merged, steps, ends } = await readied();
    reviews.push(verdict(1, false));
    await ends(`/omni:ultra-yolo-fix ${P28} --for-review`);
    await ends(`/omni:review ${P28}`);
    reviews.push(verdict(2, false));
    await ends(`/omni:ultra-yolo-fix ${P28} --for-review`);
    await run();
    expect(steps()).toHaveLength(3);
    expect(merged).toEqual([]);
    expect(fake.mission().waitingOn).toContain(`PRD ${P28}: the Reviewer still asks for changes in round 2: decide its findings on its target pull requests`);
  });

  it('a Reviewer job that ended without its line goes once more as a fresh job, then to a person, spending no repair', async () => {
    const { fake, run, steps, ends } = await readied();
    await ends('Done: nothing more');
    expect(steps().map(([key]) => key)).toEqual([stepKey('review:1'), stepKey('review:1:resume:1')]);
    fake.endProductStep(P28, { status: 'failed', reason: 'exit 1' });
    await run();
    expect(steps()).toHaveLength(2);
    expect(fake.mission().waitingOn).toContain(`PRD ${P28}: round 1 of the Reviewer ended failed; take it to the mission branch by hand`);
    expect(fake.repairJobs()).toEqual([]);
  });

  // Bug #3430: a real Reviewer job ends on its hand-off, then the runner's stamped `PR: <link>` line, then a failed hook's line.
  it("round 1's changes, followed by the runner's stamped PR line, send the fix, then round 2", async () => {
    const { fake, run, reviews, steps } = await readied();
    reviews.push(verdict(1, false));
    const ended = (last: string) => `19:05:26 Step 6 is skipped for a product PRD.\n19:05:26 ${last}\n19:05:26 PR: https://github.com/acme/widgets/pull/31\nSessionEnd hook [node "x" heartbeat --end || true] failed: Hook cancelled`;
    fake.endProductStep(P28, { status: 'done', outcome: null }, ended(`/omni:ultra-yolo-fix ${P28} --for-review`));
    await run();
    expect(steps()).toEqual([
      [stepKey('review:1'), REVIEW],
      [stepKey('fix:1'), FIX],
    ]);
    fake.endProductStep(P28, { status: 'done', outcome: null }, ended(`/omni:review ${P28}`));
    await run();
    expect(steps().map(([key]) => key)).toEqual([stepKey('review:1'), stepKey('fix:1'), stepKey('review:2')]);
    expect(fake.mission().waitingOn ?? '').not.toContain('take it to the mission branch by hand');
  });

  it('a round 1 sent again on its changes, as the deployed mission did, sends the fix on the next run with no person', async () => {
    const { fake, run, reviews, steps } = await readied();
    reviews.push(verdict(1, false));
    const ended = `19:06:38 Nothing pushed since round 1.\n19:06:38 /omni:ultra-yolo-fix ${P28} --for-review\n19:06:38 PR: https://github.com/acme/widgets/pull/31`;
    fake.endProductStep(P28, { status: 'done', outcome: null }, ended);
    await fake.store.products?.send({ mission: record(), prd: P28, run: 1, line: REVIEW, toFleet: true, step: 'review:1', resume: 1 });
    fake.endProductStep(P28, { status: 'done', outcome: null }, ended);
    await run();
    expect(steps().at(-1)).toEqual([stepKey('fix:1'), FIX]);
    expect(fake.mission().waitingOn ?? '').not.toContain('take it to the mission branch by hand');
  });

  it("a Reviewer's pass already on the head joins with no Reviewer sent", async () => {
    const { merged, steps } = await readied([verdict(1, true)]);
    expect(steps()).toEqual([]);
    expect(merged).toEqual([31]);
  });
});

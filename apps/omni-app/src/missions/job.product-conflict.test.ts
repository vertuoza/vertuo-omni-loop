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

// Bug #3427: at `alone`, a product PRD whose target pull request conflicts with the mission branch, once another PRD joined it, waited
// on a person. Mission #3319 read "Waits on a person: PRD omni-loop-32 waits to join mission/3319-…: … #3351: GitHub refused the
// merge: Pull Request has merge conflicts" on a green pull request the Reviewer had passed, and sent nothing for two hours. A conflict
// with the mission branch is no product decision: the fleet sends the PRD's build again (`/omni:ultra-yolo <key>-<n> --base-of …`),
// whose finish merges the mission branch into each target and resolves it, once per head of that branch. Its merge moves the head, so
// the Reviewer's round 1 pass no longer counts (BL-GATE-1): round 2 reviews what changed since.

const ID = '0b7c1f6e-3a52-4d8e-9f10-2c4b6a8d0e32';
const NOW = Date.parse('2027-01-31T09:00:00Z');
const P32 = parseProductPrdId('omni-loop-32');
const BRANCH = 'mission/12-faster-quotes';
const HEAD = 'd'.repeat(40);
const MERGED_IN = 'e'.repeat(40);
const BUILD = `/omni:ultra-yolo ${P32} --base-of acme/widgets=${BRANCH}`;
const CONFLICT = 'GitHub refused the merge: Pull Request has merge conflicts';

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
  products: { prds: [P32], roadmaps: [] },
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

/** The mission branch's head moved at `at`: another PRD joined it. */
const moved = (minutes: number): string => new Date(NOW - 60_000 * (60 - minutes)).toISOString();

/** A mission whose product PRD's build ended ready, its target pull request green and passed by the Reviewer's round 1 on its head. */
async function conflicting() {
  const at = await built();
  at.reviews.push({ body: `${reviewMarker(1, 'pass')}\n**Round 1 of 2**`, commit: HEAD });
  at.fake.endProductStep(P32, { status: 'done', outcome: null }, `12:30:00 Done: ok\n12:30:01 /omni:mega-pr-care ${P32}`);
  await at.run();
  return at;
}

/** A mission whose product PRD's build ended ready, its target pull request green, the Reviewer's round 1 sent and at work. */
async function built() {
  const pull = { head: HEAD, conflicts: true, movedAt: moved(0) };
  const reviews: { body: string; commit: string }[] = [];
  const merged: number[] = [];
  const read = (): PullRead => ({
    number: 51,
    url: 'https://github.com/acme/widgets/pull/51',
    title: 'Part of omni-loop-32',
    state: 'open',
    draft: false,
    merged: false,
    base: BRANCH,
    defaultBranch: 'main',
    head: pull.head,
    runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null }],
    statuses: [],
    reviews: [...reviews],
    items: { ranks: [], open: [] },
  });
  // GitHub as the mission reads it: a refused merge says it is a conflict, and the mission branch says when its head last moved.
  const github = {
    read: () => Promise.resolve(read()),
    merge: ({ pr }: { pr: number }) => {
      if (pull.conflicts) return Promise.resolve({ ok: false as const, why: CONFLICT, conflict: true as const });
      merged.push(pr);
      return Promise.resolve({ ok: true as const });
    },
    targets: () => Promise.resolve([{ repo: 'acme/widgets', pr: parsePr(51) }]),
    movedAt: () => Promise.resolve(pull.movedAt),
  };
  const joins: MissionJoins = github;
  const fake = fakeMissionStore({ mission: record(), facts: [], products: [{ prd: P32, approval: 'standing', blockers: [], targets: ['acme/widgets'], items: { ranks: [], open: [] } }] });
  const run = () => missionHandler({ store: fake.store, branches, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined, joins })(claimed);
  await run();
  fake.endProduct(P32, { status: 'done', outcome: 'ready' });
  await run();
  const cares = () => fake.cares().map(({ line }) => line);
  const steps = () => fake.productSteps().map(({ key }) => key);
  return { fake, run, pull, reviews, merged, cares, steps };
}

describe('a product PRD whose target pull request conflicts with the mission branch, at alone (bug #3427)', () => {
  it('omni-loop-32: the fleet sends its build again to merge the branch in, and no person is asked', async () => {
    const { fake, merged, cares } = await conflicting();
    expect(merged).toEqual([]);
    expect(cares()).toEqual([BUILD]);
    expect(fake.mission().status).toBe('running');
    expect(fake.events().filter((one) => one.kind === 'dispatched').map((one) => one.sentence)).toContainEqual(expect.stringContaining(`sent ${BUILD}`));
  });

  it('sends it once per head of the mission branch, and names the fleet’s job while it still conflicts', async () => {
    const { fake, run, pull, cares } = await conflicting();
    await run();
    expect(cares()).toEqual([BUILD]);
    expect(fake.mission().waitingOn).toContain(`the fleet sent ${BUILD} to merge ${BRANCH} into it`);
    pull.movedAt = moved(30);
    await run();
    expect(cares()).toEqual([BUILD, BUILD]);
  });

  it("once the fleet's merge moved its head, the Reviewer's round 2 reviews it, and its pass joins", async () => {
    const { fake, run, pull, reviews, merged, steps } = await conflicting();
    pull.head = MERGED_IN;
    pull.conflicts = false;
    await run();
    expect(steps()).toEqual([`mission:${ID}:prd:${P32}:run:1:review:1`, `mission:${ID}:prd:${P32}:run:1:review:2`]);
    expect(merged).toEqual([]);
    reviews.push({ body: `${reviewMarker(2, 'pass')}\n**Round 2 of 2**`, commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, `12:50:00 Done: ok\n12:50:01 /omni:mega-pr-care ${P32}`);
    await run();
    expect(merged).toEqual([51]);
  });
});

// Bug #3434: on mission #3319, omni-loop-32's round 1 passed, the fleet's conflict merge moved the head, and round 2 found one new
// finding in that merge. The mission read round 2's changes as the ones after the fix and waited on a person, though no fix had run.
// The cap is on the fix: round 2's changes after a pass send the fix first, and a person decides once it ran, with no round 3.
describe("round 2's changes after round 1 passed, at alone (bug #3434)", () => {
  const FIX = `/omni:ultra-yolo-fix ${P32} --for-review --base-of acme/widgets=${BRANCH}`;
  const stepKey = (step: string) => `mission:${ID}:prd:${P32}:run:1:${step}`;

  /** The conflict resolved, the head moved past round 1's pass, and round 2 ended on one finding in the conflict merge. */
  async function roundTwoChanges() {
    const at = await conflicting();
    at.pull.head = MERGED_IN;
    at.pull.conflicts = false;
    await at.run();
    at.reviews.push({ body: `${reviewMarker(2, 'changes')}\n**Round 2 of 2**`, commit: MERGED_IN });
    at.fake.endProductStep(P32, { status: 'done', outcome: null }, `12:50:00 Done: ok\n12:50:01 /omni:ultra-yolo-fix ${P32} --for-review`);
    await at.run();
    return at;
  }

  it('omni-loop-32: sends the fix, and asks no person while it has not run', async () => {
    const { fake, merged } = await roundTwoChanges();
    expect(fake.productSteps().map(({ key, line }) => [key, line]).at(-1)).toEqual([stepKey('fix:1'), FIX]);
    expect(fake.mission().waitingOn ?? '').not.toContain('the Reviewer still asks for changes in round 2');
    expect(fake.mission().status).toBe('running');
    expect(merged).toEqual([]);
  });

  // Bug #3439, decided by pierrederval: once the fix ran, the Reviewer reviews it as round 3, whose pass joins.
  it('once the fix ran, sends round 3, whose pass joins', async () => {
    const { fake, run, reviews, merged } = await roundTwoChanges();
    fake.endProductStep(P32, { status: 'done', outcome: null }, `13:10:00 Done: ok\n13:10:01 /omni:review ${P32}`);
    await run();
    expect(fake.productSteps().map(({ key, line }) => [key, line])).toEqual([
      [stepKey('review:1'), `/omni:review ${P32}`],
      [stepKey('review:2'), `/omni:review ${P32}`],
      [stepKey('fix:1'), FIX],
      [stepKey('review:3'), `/omni:review ${P32}`],
    ]);
    expect(merged).toEqual([]);
    reviews.push({ body: `${reviewMarker(3, 'pass')}\n**Round 3 of 3**`, commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, `13:30:00 Done: ok\n13:30:01 /omni:mega-pr-care ${P32}`);
    await run();
    expect(merged).toEqual([51]);
  });

  it('round 3 still asks for changes: a person decides, and no round 4 is sent', async () => {
    const { fake, run, reviews, merged } = await roundTwoChanges();
    fake.endProductStep(P32, { status: 'done', outcome: null }, `13:10:00 Done: ok\n13:10:01 /omni:review ${P32}`);
    await run();
    reviews.push({ body: `${reviewMarker(3, 'changes')}\n**Round 3 of 3**`, commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, `13:30:00 Done: ok\n13:30:01 /omni:ultra-yolo-fix ${P32} --for-review`);
    await run();
    expect(fake.productSteps()).toHaveLength(4);
    expect(merged).toEqual([]);
    expect(fake.mission().waitingOn).toContain(`PRD ${P32}: the Reviewer still asks for changes in round 3, after its fix: decide its findings on its target pull requests`);
  });
});

// Bug #3445, decided by pierrederval: "conflict merge and review from it should not count as 'round' otherwise we will quickly run
// out of it". On mission #3319, omni-loop-30's round 2 passed, the fleet's conflict merge moved the head, and the mission waited on a
// person, as there was no round 3; omni-loop-32's round 3 job posted no review and the mission read it as round 3's changes. The
// review of a head a conflict merge moved past a pass is a merge review, which counts no round, and a review job that posted no
// review on the head goes once more before a person is asked.
describe('the review after a conflict merge counts no round, at alone (bug #3445)', () => {
  const FIX = `/omni:ultra-yolo-fix ${P32} --for-review --base-of acme/widgets=${BRANCH}`;
  const FIXED = 'f'.repeat(40);
  const AGAIN = 'a'.repeat(40);
  const stepKey = (step: string) => `mission:${ID}:prd:${P32}:run:1:${step}`;
  const posted = (what: string) => `12:50:00 omni review: posted ${what} on PR #51: https://github.com/acme/widgets/pull/51#pullrequestreview-9`;
  const handOff = (line: string, post: string | null = null) => `12:50:00 Done: ok\n${post === null ? '' : `${posted(post)}\n`}12:50:01 ${line}`;
  const CHANGES = `/omni:ultra-yolo-fix ${P32} --for-review`;
  const PASS = `/omni:mega-pr-care ${P32}`;

  /** Round 1 asked for changes, the fix ran, round 2 passed, and the target pull request then conflicted with the mission branch. */
  async function passedRoundTwo() {
    const at = await built();
    at.reviews.push({ body: `${reviewMarker(1, 'changes')}\n**Round 1 of 2: 1 finding**`, commit: HEAD });
    at.fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(CHANGES, 'round 1 (changes, 1 finding)'));
    await at.run();
    at.pull.head = FIXED;
    at.fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(`/omni:review ${P32}`));
    await at.run();
    at.reviews.push({ body: `${reviewMarker(2, 'pass')}\n**Round 2 of 2: pass**`, commit: FIXED });
    at.fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(PASS, 'round 2 (pass)'));
    await at.run();
    return at;
  }

  it('omni-loop-30: round 2 passed and the conflict merge moved the head: a merge review goes, no person, and its pass joins', async () => {
    const { fake, run, pull, reviews, merged, steps, cares } = await passedRoundTwo();
    expect(cares()).toEqual([BUILD]);
    pull.head = MERGED_IN;
    pull.conflicts = false;
    await run();
    expect(steps()).toEqual([stepKey('review:1'), stepKey('fix:1'), stepKey('review:2'), stepKey('review:2:merge:1')]);
    expect(fake.mission().waitingOn ?? '').not.toContain('by hand');
    expect(fake.mission().status).toBe('running');
    reviews.push({ body: '<!-- omni-review: 2 pass merge -->\n**Round 2 of 2, merge review: pass**', commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(PASS, 'round 2 merge review (pass)'));
    await run();
    expect(merged).toEqual([51]);
  });

  it('omni-loop-32: round 1 passed and the conflict merge moved the head: a merge review, whose changes send the fix, then round 2', async () => {
    const { fake, run, pull, reviews, merged, steps } = await conflicting();
    pull.head = MERGED_IN;
    pull.conflicts = false;
    await run();
    expect(steps()).toEqual([stepKey('review:1'), stepKey('review:1:merge:1')]);
    reviews.push({ body: '<!-- omni-review: 1 changes merge -->\n**Round 1 of 2, merge review: 1 finding**', commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(CHANGES, 'round 1 merge review (changes, 1 finding)'));
    await run();
    expect(fake.productSteps().map(({ key, line }) => [key, line]).at(-1)).toEqual([stepKey('fix:1'), FIX]);
    pull.head = FIXED;
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(`/omni:review ${P32}`));
    await run();
    expect(steps().at(-1)).toBe(stepKey('review:2'));
    reviews.push({ body: `${reviewMarker(2, 'pass')}\n**Round 2 of 2: pass**`, commit: FIXED });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(PASS, 'round 2 (pass)'));
    await run();
    expect(merged).toEqual([51]);
  });

  it("a merge review's changes once the fix was spent wait on a person, and a pass moved past again sends the next merge review", async () => {
    const { fake, run, pull, reviews, merged, steps } = await passedRoundTwo();
    pull.head = MERGED_IN;
    pull.conflicts = false;
    await run();
    reviews.push({ body: '<!-- omni-review: 2 pass merge -->\n**Round 2 of 2, merge review: pass**', commit: MERGED_IN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(PASS, 'round 2 merge review (pass)'));
    pull.head = AGAIN;
    await run();
    expect(steps().at(-1)).toBe(stepKey('review:2:merge:2'));
    reviews.push({ body: '<!-- omni-review: 2 changes merge -->\n**Round 2 of 2, merge review: 1 finding**', commit: AGAIN });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(CHANGES, 'round 2 merge review (changes, 1 finding)'));
    await run();
    expect(steps().at(-1)).toBe(stepKey('review:2:merge:2'));
    expect(merged).toEqual([]);
    expect(fake.mission().waitingOn).toContain(`PRD ${P32}: the Reviewer still asks for changes in its merge review after round 2: decide its findings on its target pull requests`);
  });

  it('omni-loop-32: a review job that posted no review on the head goes once more, then waits on a person', async () => {
    const { fake, run, pull, reviews, steps } = await built();
    reviews.push({ body: `${reviewMarker(1, 'changes')}\n**Round 1 of 2: 1 finding**`, commit: HEAD });
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(CHANGES, 'round 1 (changes, 1 finding)'));
    await run();
    pull.head = FIXED;
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(`/omni:review ${P32}`));
    await run();
    // A stale Reviewer skill posts nothing, yet ends on the line of findings.
    fake.endProductStep(P32, { status: 'done', outcome: null }, `09:22:26 waits on a person: decide the Reviewer's findings on acme/widgets #51\n${handOff(CHANGES)}`);
    await run();
    expect(steps()).toEqual([stepKey('review:1'), stepKey('fix:1'), stepKey('review:2'), stepKey('review:2:resume:1')]);
    expect(fake.mission().waitingOn ?? '').not.toContain('still asks for changes');
    fake.endProductStep(P32, { status: 'done', outcome: null }, handOff(CHANGES));
    await run();
    expect(steps()).toHaveLength(4);
    expect(fake.mission().waitingOn).toContain(`PRD ${P32}: round 2 of the Reviewer posted no review on its head; review it by hand`);
  });
});

// Bug #3441: on mission #3319, at `alone`, omni-loop-30's target pull request conflicted with the mission branch. The fleet sent its
// build once for the branch's head, and that job ended `held: PRD omni-loop-30 waits on PRD omni-loop-28`, though omni-loop-28 had
// joined the branch already. The branch did not move, so the conflict job was never sent again and the mission waited on a person.
// A conflict job that ended held only on PRDs now on the branch goes once more for that head; a conflict still there after that, or
// one held on a PRD off the branch, waits as before.
describe('a conflict job that ended held on PRDs on the mission branch, at alone (bug #3441)', () => {
  const P28 = parseProductPrdId('omni-loop-28');
  const P29 = parseProductPrdId('omni-loop-29');
  const P30 = parseProductPrdId('omni-loop-30');
  const BUILD30 = `/omni:ultra-yolo ${P30} --base-of acme/widgets=${BRANCH}`;
  const held = (on: string) => `06:38:00 held: PRD ${P30} waits on PRD ${on} · https://omni.example/prd/30\n06:38:00 \n06:38:00 /omni:ultra-yolo ${P30}`;

  /** omni-loop-28 joined the mission branch; omni-loop-30's target pull request conflicts with it, and the fleet sent its build once. */
  async function joinedThenConflicting() {
    const pulls = new Map([
      [52, { prd: P28, head: 'b'.repeat(40), conflicts: false }],
      [51, { prd: P30, head: HEAD, conflicts: true }],
    ]);
    const merged: number[] = [];
    const reviews = new Map<number, { body: string; commit: string }[]>([[51, []], [52, []]]);
    const read = ({ pr }: { pr: number }): PullRead => {
      const pull = pulls.get(pr);
      if (pull === undefined) throw new Error(`no pull request #${String(pr)}`);
      return {
        number: pr,
        url: `https://github.com/acme/widgets/pull/${String(pr)}`,
        title: `Part of ${pull.prd}`,
        state: merged.includes(pr) ? 'closed' : 'open',
        draft: false,
        merged: merged.includes(pr),
        base: BRANCH,
        defaultBranch: 'main',
        head: pull.head,
        runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null }],
        statuses: [],
        reviews: [...(reviews.get(pr) ?? [])],
        items: { ranks: [], open: [] },
      };
    };
    const github: MissionJoins = {
      read: (at) => Promise.resolve(read(at)),
      merge: ({ pr }) => {
        if (pulls.get(pr)?.conflicts === true) return Promise.resolve({ ok: false as const, why: CONFLICT, conflict: true as const });
        merged.push(pr);
        return Promise.resolve({ ok: true as const });
      },
      targets: ({ prd }) => Promise.resolve([{ repo: 'acme/widgets', pr: parsePr(prd === P28 ? 52 : 51) }]),
      movedAt: () => Promise.resolve(moved(0)),
    };
    const products = [P28, P30].map((prd) => ({ prd, approval: 'standing' as const, blockers: [], targets: ['acme/widgets'], items: { ranks: [], open: [] } }));
    const fake = fakeMissionStore({ mission: { ...record(), parallel: 2, products: { prds: [P28, P30], roadmaps: [] } }, facts: [], products });
    const run = () => missionHandler({ store: fake.store, branches, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined, joins: github })(claimed);
    await run();
    for (const prd of [P28, P30]) fake.endProduct(prd, { status: 'done', outcome: 'ready' });
    await run();
    for (const [pr, prd] of [[52, P28], [51, P30]] as const) {
      reviews.get(pr)?.push({ body: `${reviewMarker(1, 'pass')}\n**Round 1 of 2**`, commit: pulls.get(pr)?.head ?? '' });
      fake.endProductStep(prd, { status: 'done', outcome: null }, `12:30:00 Done: ok\n12:30:01 /omni:mega-pr-care ${prd}`);
    }
    await run();
    const cares = () => fake.cares().map(({ line }) => line);
    return { fake, run, merged, cares };
  }

  it('omni-loop-30: its conflict job ended held on omni-loop-28, on the branch: the fleet sends it again, and no person is asked', async () => {
    const { fake, run, merged, cares } = await joinedThenConflicting();
    expect(merged).toEqual([52]);
    expect(cares()).toEqual([BUILD30]);
    fake.endCare(BUILD30, { status: 'done' }, held(P28));
    await run();
    expect(cares()).toEqual([BUILD30, BUILD30]);
    expect(fake.mission().waitingOn ?? '').not.toContain('resolve it by hand');
    expect(fake.mission().status).toBe('running');
  });

  it('sends it once more only: a second held end for the same head waits on a person', async () => {
    const { fake, run, cares } = await joinedThenConflicting();
    fake.endCare(BUILD30, { status: 'done' }, held(P28));
    await run();
    fake.endCare(BUILD30, { status: 'done' }, held(P28));
    await run();
    await run();
    expect(cares()).toEqual([BUILD30, BUILD30]);
    expect(fake.mission().waitingOn).toContain('resolve it by hand');
  });

  it('a conflict job that ended held on a PRD off the branch is not sent again', async () => {
    const { fake, run, cares } = await joinedThenConflicting();
    fake.endCare(BUILD30, { status: 'done' }, held(P29));
    await run();
    expect(cares()).toEqual([BUILD30]);
    expect(fake.mission().waitingOn).toContain(`was held on PRD ${P29}, and goes again once they joined`);
  });

  it('a conflict job that ended without a held line, the conflict still there, waits on a person', async () => {
    const { fake, run, cares } = await joinedThenConflicting();
    fake.endCare(BUILD30, { status: 'done' }, `06:50:00 Done\n06:50:01 /omni:mega-pr-care ${P30}`);
    await run();
    expect(cares()).toEqual([BUILD30]);
    expect(fake.mission().waitingOn).toContain('resolve it by hand');
  });
});

import { describe, expect, it } from 'vitest';
import { parsePrd, parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import { MISSION_REPAIRS, NO_REPAIRS, type RepairRow, type RepairView } from './repair.ts';
import { productStateOf, reviewNext, withProducts, type Attempt, type ProductFact, type ProductRun, type ProductStepRun } from './supervisor.ts';

// Bug #3287, the supervisor's reading alone: a product PRD's build that ended halfway or held is sent again as its next run, within
// the resume step's cap at `alone` (a spend or rate limit counts none) and once below it, and any other end waits for a person when
// repairs are off. Bug #3302: with repairs on, a failure, a second hold or spent resumes get a repair first, within the mission's 9.

const P = parseProductPrdId('omni-loop-27');
const OTHER = parseProductPrdId('omni-loop-28');
const fact: ProductFact = { prd: P, approval: 'standing', blockers: [], targets: ['acme/widgets'] };
const where = (resumes: number | null) => ({ joined: new Set<never>(), done: new Set<never>(), branch: 'mission/12-faster-quotes', resumes });

const attempt = (over: Partial<Attempt>): Attempt => ({ id: 'job', status: 'done', outcome: null, reason: null, prUrl: null, ...over });
const build = (run: number, over: Partial<Attempt> = {}, prd = P): ProductRun => ({ prd, run, job: `job-${String(run)}`, attempts: [attempt({ id: `job-${String(run)}`, ...over })] });
const halfway = (count: number, over: Partial<Attempt> = {}): ProductRun[] => Array.from({ length: count }, (_, k) => build(k + 1, over));

describe('productStateOf, a build that ended halfway (bug #3287)', () => {
  it('at alone, sends the next run while the halfway ends number at most mandate.resumes, then a person', () => {
    expect(productStateOf(fact, halfway(3), where(3))).toEqual({ state: 'startable', run: 4 });
    expect(productStateOf(fact, halfway(4), where(3))).toEqual({ state: 'waits', why: 'PRD omni-loop-27: its build ended without its result line 4 times; take it to ready by hand and the mission joins it' });
  });

  it('with mandate.resumes 0, a person at once, saying once', () => {
    expect(productStateOf(fact, halfway(1), where(0))).toEqual({ state: 'waits', why: 'PRD omni-loop-27: its build ended without its result line once; take it to ready by hand and the mission joins it' });
  });

  it('a build that ended on a spend or rate limit counts none, up to ten builds ended halfway', () => {
    const limited = { limitedUntil: '2027-01-30T10:00:00Z' };
    expect(productStateOf(fact, halfway(9, limited), where(1))).toEqual({ state: 'startable', run: 10 });
    expect(productStateOf(fact, halfway(10, limited), where(1))).toMatchObject({ state: 'waits', why: expect.stringContaining('ended without its result line 0 times') as string });
  });

  it('below alone, once', () => {
    expect(productStateOf(fact, halfway(1), where(null))).toEqual({ state: 'startable', run: 2 });
    expect(productStateOf(fact, halfway(2), where(null))).toMatchObject({ state: 'waits', why: expect.stringContaining('its build stopped mid-way twice') as string });
  });

  it('counts only its own builds, never another product PRD\'s', () => {
    const others = [build(1, {}, OTHER), build(2, {}, OTHER)];
    expect(productStateOf(fact, [...others, build(1)], where(null))).toEqual({ state: 'startable', run: 2 });
  });
});

describe('productStateOf, any other end', () => {
  it('held once is sent again, twice a person; a hold after a halfway end is its first', () => {
    expect(productStateOf(fact, [build(1, { outcome: 'held' })], where(3))).toEqual({ state: 'startable', run: 2 });
    expect(productStateOf(fact, [build(1), build(2, { outcome: 'held' })], where(3))).toEqual({ state: 'startable', run: 3 });
    expect(productStateOf(fact, [build(1, { outcome: 'held' }), build(2, { outcome: 'held' })], where(3))).toMatchObject({ state: 'waits', why: expect.stringContaining('its build was held twice') as string });
  });

  it('Ready joins, at work runs, and a question for a person, a failure or a cancel waits for a person', () => {
    expect(productStateOf(fact, [build(1), build(2, { outcome: 'ready' })], where(3))).toMatchObject({ state: 'ready', run: { run: 2 } });
    expect(productStateOf(fact, [build(1, { status: 'running' })], where(3))).toEqual({ state: 'running' });
    expect(productStateOf(fact, [build(1, { outcome: 'answers' })], where(3))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job ended answers') as string });
    expect(productStateOf(fact, [build(1, { status: 'failed', reason: 'the runner crashed' })], where(3))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job failed: the runner crashed') as string });
    expect(productStateOf(fact, [build(1, { status: 'failed' })], where(3))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job ended failed') as string });
    expect(productStateOf(fact, [build(1, { status: 'cancelled' })], where(3))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job ended cancelled') as string });
  });
});

describe('productStateOf, with the mission\'s repairs (bug #3302, BR-PRODUCT-139)', () => {
  const on: RepairView = { ...NO_REPAIRS, budget: MISSION_REPAIRS };
  const spent = (n: number): RepairRow => ({ id: `r-${String(n)}`, prd: parsePrd(2896), fingerprint: String(n).padStart(64, 'a'), round: 1, number: 1, failedJob: `f-${String(n)}`, job: `rj-${String(n)}`, retro: null, fixPr: null, outcome: 'not fixed' });
  const withRepairs = (repairs: RepairView) => ({ ...where(3), repairs });

  it('a failure, a second hold or spent resumes send a repair, numbered after the PRD\'s last', () => {
    expect(productStateOf(fact, [build(1, { status: 'failed', reason: 'exit 1' })], withRepairs(on))).toEqual({ state: 'repairable', k: 1, failedJob: 'job-1', why: 'its job failed: exit 1' });
    expect(productStateOf(fact, [build(1, { outcome: 'held' }), build(2, { outcome: 'held' })], withRepairs(on))).toMatchObject({ state: 'repairable', k: 1, failedJob: 'job-2' });
    expect(productStateOf(fact, halfway(4), withRepairs(on))).toMatchObject({ state: 'repairable', failedJob: 'job-4' });
  });

  it('a question for a person or a cancel still waits for a person, with no repair', () => {
    expect(productStateOf(fact, [build(1, { outcome: 'human' })], withRepairs(on))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job ended human') as string });
    expect(productStateOf(fact, [build(1, { status: 'cancelled' })], withRepairs(on))).toMatchObject({ state: 'waits', why: expect.stringContaining('its job ended cancelled') as string });
  });

  it('a repair at work reads repairing; the 9 spent, by any PRD of the mission, a person with the reason', () => {
    const atWork: RepairView = { ...on, jobs: [{ prd: P, k: 1, job: 'rj', failedJob: 'job-1', attempts: [attempt({ id: 'rj', status: 'running' })] }] };
    expect(productStateOf(fact, [build(1, { status: 'failed' })], withRepairs(atWork))).toEqual({ state: 'repairing', why: 'PRD omni-loop-27: repairing (1 of 3) · 8 left in this mission' });
    const nine: RepairView = { ...on, rows: Array.from({ length: 9 }, (_, n) => spent(n + 1)) };
    expect(productStateOf(fact, [build(1, { status: 'failed', reason: 'exit 1' })], withRepairs(nine))).toEqual({
      state: 'waits',
      why: 'PRD omni-loop-27: its job failed: exit 1, and the mission spent its 9 repairs; take it to ready by hand and the mission joins it',
    });
  });
});

// Bug #3404: a product PRD whose build ended ready, held by the merge gate for the Reviewer's pass.
describe("reviewNext, a product PRD's Reviewer steps (bug #3404)", () => {
  // A step by its key's name, `review:3` and merge reviews included (bugs #3439, #3445), as the store reads it back, in the order sent.
  const step = (name: string, over: Partial<Attempt> = {}, resume = 0, run = 2, prd = P): ProductStepRun => ({ prd, run, step: name as ProductStepRun['step'], resume, job: `${name}-${String(resume)}`, attempts: [attempt({ id: `${name}-${String(resume)}`, ...over })] });

  it("sends round 1 first, under the ready build's run only, and holds while a step is at work", () => {
    expect(reviewNext(P, 2, [])).toEqual({ next: 'send', step: 'review:1', resume: 0 });
    expect(reviewNext(P, 2, [step('review:1', {}, 0, 1), step('review:1', {}, 0, 2, OTHER)])).toEqual({ next: 'send', step: 'review:1', resume: 0 });
    expect(reviewNext(P, 2, [step('review:1', { status: 'running' })])).toEqual({ next: 'running' });
  });

  it('round 1 changes sends the fix, the fix sends round 2, and round 2 changes waits for a person', () => {
    expect(reviewNext(P, 2, [step('review:1', { outcome: 'changes' })])).toEqual({ next: 'send', step: 'fix:1', resume: 0 });
    expect(reviewNext(P, 2, [step('review:1', { outcome: 'changes' }), step('fix:1', { outcome: 'review' })])).toEqual({ next: 'send', step: 'review:2', resume: 0 });
    expect(reviewNext(P, 2, [step('fix:1', { outcome: 'ready' })])).toEqual({ next: 'send', step: 'review:2', resume: 0 });
    expect(reviewNext(P, 2, [step('fix:1', { outcome: 'review' }), step('review:2', { outcome: 'changes' })])).toEqual({ next: 'waits', why: 'PRD omni-loop-27: the Reviewer still asks for changes in round 2: decide its findings on its target pull requests' });
  });

  it("a pass leaves the gate's words; any other end goes once more, then to a person; a cancel at once", () => {
    expect(reviewNext(P, 2, [step('review:2', { outcome: 'ready' })])).toEqual({ next: 'waits', why: null });
    expect(reviewNext(P, 2, [step('fix:1', { outcome: 'changes' })])).toEqual({ next: 'send', step: 'fix:1', resume: 1 });
    expect(reviewNext(P, 2, [step('review:2'), step('review:2', { outcome: null }, 1)])).toEqual({ next: 'waits', why: 'PRD omni-loop-27: round 2 of the Reviewer ended stopped; take it to the mission branch by hand' });
    expect(reviewNext(P, 2, [step('fix:1', { status: 'cancelled' })])).toEqual({ next: 'waits', why: "PRD omni-loop-27: the fix of the Reviewer's findings ended cancelled; take it to the mission branch by hand" });
  });

  // Bug #3445, decided by pierrederval: "conflict merge and review from it should not count as 'round' otherwise we will quickly run
  // out of it". A pass the fleet's conflict merge moved the head past sends a merge review in that pass's round, which counts none.
  it('a pass moved past sends a merge review of its round; its changes send the fix once, then a person; its pass joins', () => {
    const passed = step('review:1', { outcome: 'ready' });
    expect(reviewNext(P, 2, [passed], { stale: true })).toEqual({ next: 'send', step: 'review:1:merge:1', resume: 0 });
    const merge = step('review:1:merge:1', { outcome: 'changes' });
    expect(reviewNext(P, 2, [passed, merge], { stale: true })).toEqual({ next: 'send', step: 'fix:1', resume: 0 });
    expect(reviewNext(P, 2, [passed, merge, step('fix:1', { outcome: 'review' })])).toEqual({ next: 'send', step: 'review:2', resume: 0 });
    expect(reviewNext(P, 2, [passed, step('review:1:merge:1', { outcome: 'ready' })])).toEqual({ next: 'waits', why: null });
    expect(reviewNext(P, 2, [passed, step('review:1:merge:1', { outcome: 'ready' })], { stale: true })).toEqual({ next: 'send', step: 'review:1:merge:2', resume: 0 });
    const spent = [step('review:1', { outcome: 'changes' }), step('fix:1', { outcome: 'review' }), step('review:2', { outcome: 'ready' })];
    expect(reviewNext(P, 2, spent, { stale: true })).toEqual({ next: 'send', step: 'review:2:merge:1', resume: 0 });
    expect(reviewNext(P, 2, [...spent, step('review:2:merge:1', { outcome: 'changes' })])).toEqual({
      next: 'waits',
      why: 'PRD omni-loop-27: the Reviewer still asks for changes in its merge review after round 2: decide its findings on its target pull requests',
    });
    expect(reviewNext(P, 2, [...spent, step('review:2:merge:1', { status: 'running' })])).toEqual({ next: 'running' });
  });

  // Bug #3445: a review job that posted no review, while no review is on a target's head, ended on no verdict.
  it('a review job that posted no review on the head goes once more, then to a person', () => {
    const none = { outcome: 'changes', posted: null };
    const fixed = [step('review:1', { outcome: 'changes' }), step('fix:1', { outcome: 'review' })];
    expect(reviewNext(P, 2, [...fixed, step('review:2', none)], { unposted: true })).toEqual({ next: 'send', step: 'review:2', resume: 1 });
    expect(reviewNext(P, 2, [...fixed, step('review:2', none), step('review:2', none, 1)], { unposted: true })).toEqual({
      next: 'waits',
      why: 'PRD omni-loop-27: round 2 of the Reviewer posted no review on its head; review it by hand',
    });
    expect(reviewNext(P, 2, [...fixed, step('review:2', none)])).toMatchObject({ next: 'waits', why: expect.stringContaining('still asks for changes in round 2') as string });
    expect(reviewNext(P, 2, [...fixed, step('review:2', { ...none, posted: { findings: 1, url: null } })], { unposted: true })).toMatchObject({ next: 'waits' });
    // A pass moved past was posted, by this job or a send before it: a merge review, unless the job was that merge review.
    expect(reviewNext(P, 2, [step('review:1', { outcome: 'ready', posted: null })], { stale: true, unposted: true })).toEqual({ next: 'send', step: 'review:1:merge:1', resume: 0 });
    expect(reviewNext(P, 2, [step('review:1', { outcome: 'ready' }), step('review:1:merge:1', { outcome: 'ready', posted: null })], { stale: true, unposted: true })).toEqual({
      next: 'send',
      step: 'review:1:merge:1',
      resume: 1,
    });
  });

  // Bug #3439, as mission #3319 left omni-loop-32: round 2 was posted on a head moved past a round-1 pass before merge reviews
  // existed, so the fix of its findings goes to round 3 (bug #3445 keeps it: the fix sends the round after the last sent).
  it('a round 2 sent after a passed round 1 sends the fix, then round 3, whose changes wait for a person', () => {
    const passed = step('review:1', { outcome: 'ready' });
    const changes = step('review:2', { outcome: 'changes' });
    expect(reviewNext(P, 2, [passed, changes])).toEqual({ next: 'send', step: 'fix:1', resume: 0 });
    expect(reviewNext(P, 2, [passed, changes, step('fix:1', { status: 'running' })])).toEqual({ next: 'running' });
    expect(reviewNext(P, 2, [passed, changes, step('fix:1', { outcome: 'ready' })])).toEqual({ next: 'send', step: 'review:3', resume: 0 });
    const fixed = [passed, changes, step('fix:1', { outcome: 'review' })];
    expect(reviewNext(P, 2, [...fixed, step('review:3', { outcome: 'changes', posted: null })], { unposted: true })).toEqual({ next: 'send', step: 'review:3', resume: 1 });
    expect(reviewNext(P, 2, [...fixed, step('review:3', { outcome: 'changes' })])).toEqual({
      next: 'waits',
      why: 'PRD omni-loop-27: the Reviewer still asks for changes in round 3: decide its findings on its target pull requests',
    });
    expect(reviewNext(P, 2, [...fixed, step('review:3', { outcome: 'ready' })])).toEqual({ next: 'waits', why: null });
    expect(reviewNext(P, 2, [...fixed, step('review:3', { outcome: 'ready' })], { stale: true })).toEqual({ next: 'send', step: 'review:3:merge:1', resume: 0 });
  });

  it('a round 1 that asked for changes keeps its order: the fix, round 2, then a person', () => {
    const changes = step('review:1', { outcome: 'changes' });
    expect(reviewNext(P, 2, [changes, step('fix:1', { outcome: 'review' }), step('review:2', { outcome: 'changes' })])).toEqual({
      next: 'waits',
      why: 'PRD omni-loop-27: the Reviewer still asks for changes in round 2: decide its findings on its target pull requests',
    });
    expect(reviewNext(P, 2, [changes, step('fix:1', { outcome: 'review' }), step('review:2', { status: 'running' })])).toEqual({ next: 'running' });
    expect(reviewNext(P, 2, [step('review:1', { outcome: 'ready' }, 0, 2, OTHER), changes, step('fix:1', { outcome: 'review' })])).toEqual({ next: 'send', step: 'review:2', resume: 0 });
  });

  // Bug #3410: round 1 of omni-loop-28 stopped twice on an older kit's refusal of its id; a resend on the job's own kit cures it.
  it("a step that stopped on the kit's refusal goes once more than any other stop, then to a person", () => {
    const refused = { outcome: 'kit-refused' };
    expect(reviewNext(P, 2, [step('review:1', refused), step('review:1', refused, 1)])).toEqual({ next: 'send', step: 'review:1', resume: 2 });
    expect(reviewNext(P, 2, [step('review:1', {}), step('review:1', refused, 1)])).toEqual({ next: 'send', step: 'review:1', resume: 2 });
    expect(reviewNext(P, 2, [step('review:1', refused, 1), step('review:1', refused, 2)])).toEqual({ next: 'waits', why: 'PRD omni-loop-27: round 1 of the Reviewer ended stopped; take it to the mission branch by hand' });
  });
});

describe('withProducts, once every product PRD landed (bug #3473)', () => {
  const NOW = Date.parse('2027-01-22T09:00:00Z');
  const stopped = { status: 'stopped' as const, waitingOn: 'no PRD of its scope can start', nextWakeAt: null };
  const landed = { pending: false, moving: false, waits: [], delivered: true };

  it('delivers a mission whose conclusion speaks of no repository PRD left', () => {
    expect(withProducts(stopped, landed, NOW)).toEqual({ status: 'delivered', waitingOn: null, nextWakeAt: null });
    expect(withProducts({ status: 'waiting', waitingOn: 'x', nextWakeAt: 'later' }, landed, NOW)).toEqual({ status: 'delivered', waitingOn: null, nextWakeAt: null });
  });

  it('leaves a paused mission or a draft as it is', () => {
    const paused = { status: 'paused' as const, waitingOn: 'a person paused it', nextWakeAt: null };
    expect(withProducts(paused, landed, NOW)).toBe(paused);
    const draft = { status: 'draft' as const, waitingOn: null, nextWakeAt: null };
    expect(withProducts(draft, landed, NOW)).toBe(draft);
  });

  it('still waits for a person to land them while one is on the branch', () => {
    const waits = { pending: false, moving: false, waits: ['every product PRD is on mission/12-faster-quotes: a person lands it'], delivered: false };
    expect(withProducts(stopped, waits, NOW)).toEqual({ status: 'waiting', waitingOn: 'every product PRD is on mission/12-faster-quotes: a person lands it', nextWakeAt: new Date(NOW + 60_000).toISOString() });
  });
});

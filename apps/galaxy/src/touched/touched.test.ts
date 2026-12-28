import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Priority } from '@omni/github';
import { UNREAD, type GithubSummary } from '../dossier/github/summary';
import type { DossierRef } from '../dossier/github/reader';
import { fakeSnapshotStore, type FakeSnapshotStore } from '../dossier/snapshot/store.fake';
import type { SnapshotDeps } from '../dossier/snapshot/snapshot';
import { STAGE_SIGNATURE_HEADER } from '../stages/event/event';
import type { FixRef } from '../dossier/github/reader';
import { parseIssue, parsePr, parsePrd, type PrdNumber } from 'omni-loop/kit/lib/ids.ts';
import { MAX_REFRESHES, parseTouch, receiveTouch, refreshAfterTouch, topicOfBranch, type TouchedDeps, type TouchedSnapshot } from './touched';

vi.mock('server-only', () => ({}));

// Webhooks say what changed (PRD 902, s3): omni-app forwards a touch, galaxy marks the dossiers it names
// stale and refreshes them under the lease, with one follow-up read for the touches that land meanwhile.

const SECRET = 'stage-secret';
const WS = 'ws-acme';
const REPO = 'Acme/Widgets';
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

const summary = (prd: PrdNumber, more: Partial<GithubSummary> = {}): GithubSummary => ({
  repo: REPO, prd, folder: `0${prd}-topic`, topic: 'topic',
  issue: { number: parseIssue(prd), url: `https://github.com/${REPO}/issues/${prd}`, state: 'open' },
  phase0: null, feature: null, retro: null, mergedSlices: 0,
  ...more,
});

/** The keys the database generates from a stored summary (dossier_github's prd, issue and pulls, #2970). */
const keysOf = (dossierId: string, kept: GithubSummary): TouchedSnapshot => ({
  dossierId, repo: kept.repo, prd: kept.prd,
  issue: kept.issue && kept.issue !== UNREAD ? kept.issue.number : null,
  pulls: [kept.phase0, kept.feature, kept.retro].flatMap((part) => (part && part !== UNREAD ? [part.number] : [])),
});

const pull = (number: number) => ({ number: parsePr(number), url: `https://github.com/${REPO}/pull/${number}`, state: 'open' as const, draft: true });

/** A clock that moves one second each time it is read. */
function clock(start = Date.parse('2026-10-05T09:30:00Z')) {
  let at = start;
  return () => { at += 1000; return at; };
}

type Reads = { priority: Priority; ref: DossierRef }[];

function setup({ topics = new Map<string, PrdNumber>(), workspaces = [WS], read }: {
  topics?: Map<string, PrdNumber>; workspaces?: string[];
  /** What GitHub answers for a PRD; PRD 902's summary with as many merged slices as reads so far by default. */
  read?: (prd: PrdNumber) => GithubSummary | null;
} = {}) {
  const store = fakeSnapshotStore();
  const reads: Reads = [];
  const later: (() => Promise<void>)[] = [];
  const log = vi.fn();
  const note = vi.fn();
  let gate: Promise<void> | null = null;
  const snapshot: SnapshotDeps & { store: FakeSnapshotStore } = {
    store,
    reader: {
      summary: async (ref, { priority }) => {
        reads.push({ ref, priority });
        if (gate) await gate;
        return read ? read(ref.prd) : summary(ref.prd, { mergedSlices: reads.length });
      },
      forget: () => {},
    },
    pausedUntil: () => Promise.resolve(null),
    now: clock(),
    later: (task) => { later.push(task); },
    log,
  };
  const deps: TouchedDeps = {
    secret: SECRET,
    workspacesOf: (repository) => Promise.resolve(repository.toLowerCase() === REPO.toLowerCase() ? workspaces : []),
    prdByTopic: (_workspace, _repository, topic) => Promise.resolve(topics.get(topic) ?? null),
    snapshotsOf: (workspace) => Promise.resolve([...store.rows].filter(([, row]) => row.workspaceId === workspace)
      .map(([dossierId, row]) => keysOf(dossierId, row.summary))),
    snapshot,
    log,
    note,
  };
  const keep = (id: string, value: GithubSummary, more: { staleSince?: string | null; refreshingUntil?: string | null } = {}) => {
    store.rows.set(id, { workspaceId: WS, summary: value, readAt: '2026-10-05T09:00:00Z', staleSince: null, refreshingUntil: null, ...more });
  };
  const post = (payload: unknown, signature?: string | null) => {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const headers = new Headers();
    if (signature !== null) headers.set(STAGE_SIGNATURE_HEADER, signature ?? sign(body));
    return receiveTouch({ body, headers }, deps);
  };
  const runLater = async () => { for (const task of later.splice(0)) await task(); };
  const hold = () => {
    let open = () => {};
    gate = new Promise((resolve) => { open = resolve; });
    return () => { gate = null; open(); };
  };
  return { store, reads, later, log, note, deps, keep, post, runLater, hold };
}

describe('parseTouch', () => {
  it('reads a touch: a repository, and any of an issue, a pull request and a branch', () => {
    expect(parseTouch({ repository: REPO, issue: 902 })).toEqual({ repository: REPO, issue: 902 });
    expect(parseTouch({ repository: REPO, pr: 12, branch: 'feat/x--s1' })).toEqual({ repository: REPO, pr: 12, branch: 'feat/x--s1' });
  });

  it('reads the PRDs a push changed together', () => {
    expect(parseTouch({ repository: REPO, issues: [902, 903], branch: 'main' })).toEqual({ repository: REPO, issues: [902, 903], branch: 'main' });
  });

  it('refuses anything else', () => {
    for (const bad of [{ repository: REPO, issues: [] }, { repository: REPO, issues: [0] }, null, {}, { repository: 'widgets' }, { repository: REPO, pr: 0 }, { repository: REPO, issue: 'x' }, { repository: REPO, branch: '' }]) {
      expect(parseTouch(bad)).toBeNull();
    }
  });
});

describe('topicOfBranch', () => {
  it('reads the topic of a feature, slice, phase-0 or retro branch, by the kit\'s shapes', () => {
    expect(topicOfBranch('feat/github-budget')).toBe('github-budget');
    expect(topicOfBranch('feat/github-budget--s3')).toBe('github-budget');
    expect(topicOfBranch('docs/phase-0-github-budget')).toBe('github-budget');
    expect(topicOfBranch('docs/retro-github-budget')).toBe('github-budget');
  });

  it('reads none from any other branch', () => {
    expect(topicOfBranch('main')).toBeNull();
    expect(topicOfBranch('fix/typo')).toBeNull();
    expect(topicOfBranch('feat/a/b')).toBeNull();
  });
});

describe('POST /api/github/touched', () => {
  it('refuses a bad or missing signature, and a missing secret, with 401: nothing is marked', async () => {
    const { post, keep, store, deps } = setup();
    keep('d1', summary(parsePrd(902)));
    expect((await post({ repository: REPO, issue: 902 }, 'sha256=00')).status).toBe(401);
    expect((await post({ repository: REPO, issue: 902 }, null)).status).toBe(401);
    expect((await post({ repository: REPO, issue: 902 }, sign('{}', 'other'))).status).toBe(401);
    const body = JSON.stringify({ repository: REPO, issue: 902 });
    expect((await receiveTouch({ body, headers: new Headers({ [STAGE_SIGNATURE_HEADER]: sign(body) }) }, { ...deps, secret: undefined })).status).toBe(401);
    expect(store.rows.get('d1')?.staleSince).toBeNull();
  });

  it('answers 400 to a signed body that is not a touch', async () => {
    const { post } = setup();
    expect((await post('not json')).status).toBe(400);
    expect((await post({ repository: 'nope' })).status).toBe(400);
  });

  it('answers an unknown repository 202, and logs it', async () => {
    const { post, note, later } = setup();
    const reply = await post({ repository: 'other/repo', issue: 1 });
    expect(reply).toEqual({ status: 202, body: { stale: 0 } });
    expect(note).toHaveBeenCalledWith(expect.objectContaining({ repo: 'other/repo' }));
    expect(later).toEqual([]);
  });

  it('answers a touch that matches no dossier 202, and logs it', async () => {
    const { post, keep, note, store } = setup();
    keep('d1', summary(parsePrd(902)));
    expect((await post({ repository: REPO, issue: 5 })).status).toBe(202);
    expect(JSON.stringify(note.mock.calls)).toContain('matched no dossier');
    expect(store.rows.get('d1')?.staleSince).toBeNull();
  });

  it('reads no snapshot for a touch that names no PRD, pull request or issue (#1854)', async () => {
    const { post, keep, deps } = setup();
    keep('d1', summary(parsePrd(902)));
    const read = vi.spyOn(deps, 'snapshotsOf');
    expect((await post({ repository: REPO, branch: 'main' })).status).toBe(202);
    expect((await post({ repository: REPO, branch: 'feat/no-such-topic' })).status).toBe(202);
    expect(read).not.toHaveBeenCalled();
  });

  it('asks the store for the touched repository\'s snapshots only (#1854)', async () => {
    const { post, keep, deps } = setup();
    keep('d1', summary(parsePrd(902)));
    const read = vi.spyOn(deps, 'snapshotsOf');
    await post({ repository: REPO, issue: 902 });
    expect(read).toHaveBeenCalledWith(WS, REPO);
  });

  it('writes a touch that matches no dossier as an info line, never an error (#1864)', async () => {
    const { post, keep, log, note } = setup();
    keep('d1', summary(parsePrd(902)));
    expect((await post({ repository: REPO, pr: 1856, branch: 'chore/galaxy-season-timings' })).status).toBe(202);
    expect((await post({ repository: 'other/repo', issue: 1 })).status).toBe(202);
    expect(log).not.toHaveBeenCalled();
    expect(note.mock.calls).toEqual([
      [{ event: 'touch', outcome: 'ok', status: 202, repo: REPO, message: `${REPO} pull request #1856 on chore/galaxy-season-timings matched no dossier` }],
      [{ event: 'touch', outcome: 'ok', status: 202, repo: 'other/repo', message: 'other/repo issue #1 matched no dossier' }],
    ]);
  });

  it('marks stale the dossier of the PRD issue it names, and refreshes it after the response', async () => {
    const { post, keep, store, reads, runLater } = setup();
    keep('d1', summary(parsePrd(902)));
    keep('d2', summary(parsePrd(903)));
    const reply = await post({ repository: REPO, issue: 902 });
    expect(reply).toEqual({ status: 200, body: { ok: true, stale: 1 } });
    expect(store.rows.get('d1')?.staleSince).not.toBeNull();
    expect(store.rows.get('d2')?.staleSince).toBeNull();
    expect(reads).toEqual([]);
    await runLater();
    expect(reads.map((r) => [r.ref.id, r.priority])).toEqual([['d1', 'background']]);
    expect(store.rows.get('d1')).toMatchObject({ staleSince: null, refreshingUntil: null });
  });

  it('marks stale the dossier whose snapshot holds the pull request it names', async () => {
    const { post, keep, store } = setup();
    keep('d1', summary(parsePrd(902), { feature: pull(903) }));
    keep('d2', summary(parsePrd(904), { phase0: pull(905) }));
    keep('d3', summary(parsePrd(906), { retro: pull(907) }));
    await post({ repository: REPO, pr: 905 });
    expect([...store.rows].filter(([, row]) => row.staleSince !== null).map(([id]) => id)).toEqual(['d2']);
    await post({ repository: 'acme/widgets', pr: 903 });
    await post({ repository: REPO, pr: 907 });
    expect([...store.rows].filter(([, row]) => row.staleSince !== null).map(([id]) => id)).toEqual(['d1', 'd2', 'd3']);
  });

  it('marks stale the dossier of the PRD its branch\'s topic names, through prd_topics', async () => {
    const { post, keep, store } = setup({ topics: new Map([['github-budget', parsePrd(902)]]) });
    keep('d1', summary(parsePrd(902)));
    keep('d2', summary(parsePrd(903)));
    expect((await post({ repository: REPO, pr: 1081, branch: 'feat/github-budget--s3' })).status).toBe(200);
    expect(store.rows.get('d1')?.staleSince).not.toBeNull();
    expect(store.rows.get('d2')?.staleSince).toBeNull();
  });

  it('leaves another repository\'s snapshot alone, even with the same numbers', async () => {
    const { post, keep, store } = setup();
    keep('d1', { ...summary(parsePrd(902)), repo: 'acme/gadgets' });
    expect((await post({ repository: REPO, issue: 902 })).status).toBe(202);
    expect(store.rows.get('d1')?.staleSince).toBeNull();
  });

  it('keeps the first stale mark of a dossier no refresh holds', async () => {
    const { post, keep, store } = setup();
    keep('d1', summary(parsePrd(902)), { staleSince: '2026-10-05T09:10:00Z' });
    await post({ repository: REPO, issue: 902 });
    expect(store.rows.get('d1')?.staleSince).toBe('2026-10-05T09:10:00Z');
  });
});

// A push that removed every shipped PRD folder started 173 refreshes at once and stalled the database for
// minutes: past MAX_REFRESHES, a touch only marks, and the 15-minute sync refreshes a few at a time.
describe('a touch that names many PRDs', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => i + 1);
  const keepMany = (t: ReturnType<typeof setup>, count: number) => { for (const n of many(count)) t.keep(`d${String(n)}`, summary(parsePrd(n))); };
  const staleOf = (t: ReturnType<typeof setup>) => [...t.store.rows.values()].filter((row) => row.staleSince !== null).length;

  it('refreshes each after the response, up to MAX_REFRESHES of them', async () => {
    const t = setup();
    keepMany(t, MAX_REFRESHES + 1);
    expect(await t.post({ repository: REPO, issues: many(MAX_REFRESHES), branch: 'main' })).toEqual({ status: 200, body: { ok: true, stale: MAX_REFRESHES } });
    await t.runLater();
    expect(t.reads.map((r) => r.ref.prd)).toEqual(many(MAX_REFRESHES));
    expect(staleOf(t)).toBe(0);
  });

  it('past it, marks them all stale in one call and starts no refresh', async () => {
    const t = setup();
    keepMany(t, 173);
    const all = vi.spyOn(t.store, 'touchAll');
    const one = vi.spyOn(t.store, 'markStale');
    expect(await t.post({ repository: REPO, issues: many(173), branch: 'main' })).toEqual({ status: 200, body: { ok: true, stale: 173 } });
    expect(t.later).toEqual([]);
    expect(staleOf(t)).toBe(173);
    expect(all).toHaveBeenCalledTimes(1);
    expect(one).not.toHaveBeenCalled();
    expect(JSON.stringify(t.note.mock.calls)).toContain('173 dossiers marked stale, left to the sync');
  });

  it('counts the dossiers matched, not the PRDs named', async () => {
    const t = setup();
    keepMany(t, 1);
    expect((await t.post({ repository: REPO, issues: many(50) })).body).toEqual({ ok: true, stale: 1 });
    await t.runLater();
    expect(t.reads).toHaveLength(1);
  });

  it('reads the repository\'s snapshots once, whatever the number of PRDs', async () => {
    const t = setup();
    keepMany(t, 20);
    const read = vi.spyOn(t.deps, 'snapshotsOf');
    await t.post({ repository: REPO, issues: many(20) });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('leaves the mark of a dossier being read past that read\'s start, so its end does not clear it', async () => {
    const t = setup();
    keepMany(t, 10);
    t.keep('d1', summary(parsePrd(1)), { staleSince: '2026-10-05T09:10:00Z', refreshingUntil: '2026-10-05T09:31:00Z' });
    await t.post({ repository: REPO, issues: many(10) });
    await t.store.current('d1', '2026-10-05T09:30:00.000Z');
    expect(t.store.rows.get('d1')?.staleSince).not.toBeNull();
  });

  it('looks up a concept for each issue of a few, and for none of many', async () => {
    const t = setup();
    const asked: number[] = [];
    t.deps.conceptOf = (_workspace, _repository, issue) => { asked.push(issue); return Promise.resolve(null); };
    t.deps.refreshConcept = () => Promise.resolve();
    await t.post({ repository: REPO, issues: many(2) });
    expect(asked).toEqual([1, 2]);
    await t.post({ repository: REPO, issues: many(MAX_REFRESHES + 1) });
    expect(asked).toEqual([1, 2]);
  });

  it('answers 500 when the marks cannot be written', async () => {
    const t = setup();
    keepMany(t, 10);
    t.store.touchAll = () => Promise.reject(new Error('the database said no'));
    expect((await t.post({ repository: REPO, issues: many(10) })).status).toBe(500);
    expect(t.log).toHaveBeenCalledWith(expect.stringContaining('the database said no'));
  });
});

describe('touches during a refresh (acceptance 7)', () => {
  it('lead to exactly one follow-up read once the refresh ends', async () => {
    const { post, keep, store, reads, later, hold } = setup();
    keep('d1', summary(parsePrd(902)));
    await post({ repository: REPO, issue: 902 });
    const first = later.splice(0);
    expect(first).toHaveLength(1);

    const open = hold();
    const running = first[0]?.();
    await vi.waitFor(() => { expect(reads).toHaveLength(1); });

    // Three touches land while the first read runs: each is marked, and each refresh finds the lease held.
    for (let i = 0; i < 3; i += 1) await post({ repository: REPO, issue: 902 });
    await Promise.all(later.splice(0).map((task) => task()));
    expect(reads).toHaveLength(1);

    open();
    await running;
    expect(reads).toHaveLength(2);
    expect(store.rows.get('d1')).toMatchObject({ staleSince: null, refreshingUntil: null });
    expect(store.rows.get('d1')?.summary.mergedSlices).toBe(2);
  });

  it('a burst with no refresh running costs one read, and no follow-up', async () => {
    const { post, keep, reads, runLater } = setup();
    keep('d1', summary(parsePrd(902)));
    for (let i = 0; i < 5; i += 1) await post({ repository: REPO, issue: 902 });
    await runLater();
    expect(reads).toHaveLength(1);
  });

  it('a refresh that fails keeps the snapshot and leaves it stale, with no follow-up', async () => {
    const { keep, store, deps } = setup();
    keep('d1', summary(parsePrd(902), { mergedSlices: 7 }), { staleSince: '2026-10-05T09:10:00Z' });
    const reads: string[] = [];
    const snapshot = { ...deps.snapshot, reader: { summary: () => { reads.push('read'); return Promise.resolve(null); }, forget: () => {} } };
    await refreshAfterTouch({ id: 'd1', workspace_id: WS, home_repo: REPO, prd: parsePrd(902) }, snapshot);
    expect(reads).toHaveLength(1);
    expect(store.rows.get('d1')).toMatchObject({ staleSince: '2026-10-05T09:10:00Z' });
    expect(store.rows.get('d1')?.summary.mergedSlices).toBe(7);
  });

  it('a refresh after the dossier was already read again does nothing', async () => {
    const { keep, reads, deps } = setup();
    keep('d1', summary(parsePrd(902)));
    await refreshAfterTouch({ id: 'd1', workspace_id: WS, home_repo: REPO, prd: parsePrd(902) }, deps.snapshot);
    expect(reads).toEqual([]);
  });
});

// PRD 2270 (s1): once a touch's read ends, the page decides whether the PRD continues: every asked item
// answered, it asks the runners to queue its fix, which they do at most once.
describe('a touch whose read finds every asked item answered (PRD 2270)', () => {
  const item = (id: string) => ({ id, rank: 'high' as const, question: 'Q?', decision: 'D.', options: [], personSteps: null });
  const reply = (number: number, id: string, more: { counted?: boolean; held?: boolean } = {}) =>
    ({ number, id, text: 'B because it is cheaper', by: 'paula', at: null, url: null, counted: true, door: 'github' as const, ...more });
  /** PRD 902's summary with two asked items, `answered` of them with a counted reply. */
  const asked = (prd: PrdNumber, pending: ReturnType<typeof reply>[]) => summary(prd, {
    feature: pull(903), mergedSlices: 2, outbox: { open: [item('a'), item('b')], settled: [] },
    replies: { numbering: [{ number: 1, id: 'a' }, { number: 2, id: 'b' }], pending },
  });
  const ANSWERED = [reply(1, 'a'), reply(2, 'b')];

  function continuing(read: (prd: PrdNumber) => GithubSummary | null) {
    const t = setup({ read });
    const asks: { workspace: string; repository: string; prd: PrdNumber; answered: number }[] = [];
    t.deps.continueAnswered = ({ workspace, repository, prd, stand }) => {
      asks.push({ workspace, repository, prd, answered: stand.answered });
      return Promise.resolve(asks.length === 1 ? 'fix-job' : null);
    };
    return { ...t, asks };
  }

  it('asks once, after the read, to continue the PRD, and notes the fix queued', async () => {
    const { post, keep, asks, note, runLater } = continuing((prd) => asked(prd, ANSWERED));
    keep('d1', summary(parsePrd(902)));
    await post({ repository: REPO, pr: 903, issue: 902 });
    expect(asks).toEqual([]);
    await runLater();
    expect(asks).toEqual([{ workspace: WS, repository: REPO, prd: 902, answered: 2 }]);
    expect(JSON.stringify(note.mock.calls)).toContain('/omni:yolo-fix 902 queued as job fix-job');
  });

  it('asks nothing while an asked item waits for a counted reply: none, held, or from someone GitHub does not list', async () => {
    for (const pending of [[], [reply(1, 'a')], [reply(1, 'a'), reply(2, 'b', { held: true })], [reply(1, 'a'), reply(2, 'b', { counted: false })]]) {
      const { post, keep, asks, runLater } = continuing((prd) => asked(prd, pending));
      keep('d1', summary(parsePrd(902)));
      await post({ repository: REPO, issue: 902 });
      await runLater();
      expect(asks).toEqual([]);
    }
  });

  it('asks nothing when the read failed, or left the outbox or the replies unread', async () => {
    for (const read of [() => null, (prd: PrdNumber) => ({ ...asked(prd, ANSWERED), replies: UNREAD }), (prd: PrdNumber) => ({ ...asked(prd, ANSWERED), outbox: UNREAD })]) {
      const { post, keep, asks, runLater } = continuing(read);
      keep('d1', summary(parsePrd(902)));
      await post({ repository: REPO, issue: 902 });
      await runLater();
      expect(asks).toEqual([]);
    }
  });

  it('decides once for a burst of touches: only the refresh that read decides', async () => {
    const { post, keep, asks, reads, runLater } = continuing((prd) => asked(prd, ANSWERED));
    keep('d1', summary(parsePrd(902)));
    for (let i = 0; i < 5; i += 1) await post({ repository: REPO, issue: 902 });
    await runLater();
    expect(reads).toHaveLength(1);
    expect(asks).toHaveLength(1);
  });

  it('decides nothing when the dossier was touched again while it read: the follow-up\'s touch decides', async () => {
    const t = continuing((prd) => asked(prd, ANSWERED));
    t.keep('d1', summary(parsePrd(902)));
    await t.post({ repository: REPO, issue: 902 });
    const first = t.later.splice(0);
    const open = t.hold();
    const running = first[0]?.();
    await vi.waitFor(() => { expect(t.reads).toHaveLength(1); });
    await t.post({ repository: REPO, issue: 902 });
    open();
    await running;
    // The follow-up read ran, and the snapshot is current: one decision, after it.
    expect(t.reads).toHaveLength(2);
    expect(t.asks).toHaveLength(1);
  });

  it('logs a continuation that fails, and nothing more', async () => {
    const { post, keep, deps, log, runLater } = continuing((prd) => asked(prd, ANSWERED));
    deps.continueAnswered = () => Promise.reject(new Error('the database said no'));
    keep('d1', summary(parsePrd(902)));
    await post({ repository: REPO, issue: 902 });
    await runLater();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('the database said no'));
  });

  it('decides nothing without the runners: a deployment with no continuation', async () => {
    const { post, keep, deps, reads, runLater } = continuing((prd) => asked(prd, ANSWERED));
    delete deps.continueAnswered;
    keep('d1', summary(parsePrd(902)));
    await post({ repository: REPO, issue: 902 });
    await runLater();
    expect(reads).toHaveLength(1);
  });
});

describe('an issues touch for a concept (PRD 2213, s2)', () => {
  const concept: FixRef = { id: 'c1', workspace_id: 'w-acme', home_repo: REPO, prd: parseIssue(1269) };
  const withConcepts = () => {
    const t = setup();
    const refreshed: string[] = [];
    t.deps.conceptOf = (_workspace, _repository, issue) => Promise.resolve(issue === 1269 ? concept : null);
    t.deps.refreshConcept = (workspace, c) => { refreshed.push(`${workspace}:${c.id}`); return Promise.resolve(); };
    return { ...t, refreshed };
  };
  const body = (issue: number) => ({ repository: REPO, issue });

  it('refreshes that concept\'s facts after the response, and answers 200', async () => {
    const { post, refreshed, runLater } = withConcepts();
    expect(await post(body(1269))).toEqual({ status: 200, body: { ok: true, stale: 0 } });
    expect(refreshed).toEqual([]);
    await runLater();
    expect(refreshed).toEqual([`${WS}:c1`]);
  });

  it('does what it did for any other issue: no concept refreshed', async () => {
    const { post, refreshed, runLater } = withConcepts();
    expect((await post(body(77))).status).toBe(202);
    await runLater();
    expect(refreshed).toEqual([]);
  });

  it('logs a refresh that fails, and nothing more', async () => {
    const { post, deps, log, runLater } = withConcepts();
    deps.refreshConcept = () => Promise.reject(new Error('GitHub said no'));
    await post(body(1269));
    await runLater();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('GitHub said no'));
  });

  it('refreshes nothing for a touch with no issue', async () => {
    const { post, refreshed, runLater } = withConcepts();
    await post({ repository: REPO, branch: 'feat/x' });
    await runLater();
    expect(refreshed).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { parseIssue, parsePr, parseProductPrdId, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { reviewMarker } from 'omni-loop/kit/lib/review/verdict.ts';
import type { ClaimedJob } from '../jobs/ledger.ts';
import type { MissionBranches } from './branch.ts';
import type { PullRead } from './gate.ts';
import { MISSION_KIND, missionHandler } from './job.ts';
import type { MissionJoins, TargetPull } from './join.ts';
import type { MissionLandings, MissionPull } from './landing.ts';
import { fakeMissionStore } from './store.fake.ts';
import type { MissionRecord, StoredProduct } from './store.ts';

// Bug #3473: a mission whose scope is product PRDs, every one of them on the mission branch, waits for a person to land it. Once a
// person merged the mission pull request of every repository a PRD's plan names, carrying its target pull requests, the run records
// that PRD's `prd-merged`, once, and the mission is delivered when every product PRD landed.

const ID = '0b7c1f6e-3a52-4d8e-9f10-2c4b6a8d0e11';
const NOW = Date.parse('2027-01-22T09:00:00Z');
const BRANCH = 'mission/12-faster-quotes';
const HEAD = 'b'.repeat(40);
const P15 = parseProductPrdId('demo-15');
const P16 = parseProductPrdId('demo-16');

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
  parallel: 2,
  scope: { prds: [], roadmaps: [] },
  products: { prds: [P15, P16], roadmaps: [] },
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

/** demo-15 in two repositories, demo-16 in one. */
const products = (): StoredProduct[] => [
  { prd: P15, approval: 'standing', blockers: [], targets: ['acme/widgets', 'acme/api'], items: { ranks: [], open: [] } },
  { prd: P16, approval: 'standing', blockers: [], targets: ['acme/api'], items: { ranks: [], open: [] } },
];

const TARGETS: Record<string, TargetPull[]> = {
  [P15]: [{ repo: 'acme/widgets', pr: parsePr(31) }, { repo: 'acme/api', pr: parsePr(32) }],
  [P16]: [{ repo: 'acme/api', pr: parsePr(41) }],
};

const targetPull = (pr: number, merged: boolean): PullRead => ({
  number: pr,
  url: `https://github.com/acme/x/pull/${String(pr)}`,
  title: `Part of ${String(pr)}`,
  state: merged ? 'closed' : 'open',
  draft: false,
  merged,
  base: BRANCH,
  defaultBranch: 'main',
  head: HEAD,
  runs: [{ id: 1, name: 'test', status: 'completed', conclusion: 'success', title: null }],
  statuses: [],
  reviews: [{ body: `${reviewMarker(1, 'pass')}\n**Round 1 of 2: pass**`, commit: HEAD }],
  items: { ranks: [] },
});

/** A GitHub whose target pull requests pass the gate, each squash-merged onto its repository's mission branch, and whose mission pull requests a person merges. */
function githubOf() {
  const merged = new Set<string>();
  const onBranch: Record<string, PrNumber[]> = {};
  const missions: Record<string, MissionPull[]> = {};
  let next = 60;
  const joins: MissionJoins = {
    read: ({ repo, pr }) => Promise.resolve(targetPull(pr, merged.has(`${repo}#${String(pr)}`))),
    merge: ({ repo, pr }) => {
      merged.add(`${repo}#${String(pr)}`);
      (onBranch[repo] ??= []).push(pr);
      return Promise.resolve({ ok: true });
    },
    targets: ({ prd }) => Promise.resolve(TARGETS[prd] ?? []),
  };
  const landings: MissionLandings = {
    landings: ({ repo }) => Promise.resolve({ defaultBranch: 'main', pulls: [...(missions[repo] ?? [])].reverse().map((one) => ({ ...one, carried: [...one.carried] })) }),
    branch: () => Promise.resolve({ commits: [], link: null }),
    write: ({ repo, pull, title, body }) => {
      const url = (n: number): string => `https://github.com/${repo}/pull/${String(n)}`;
      if (pull !== null) return Promise.resolve({ ok: true, number: pull, url: url(pull), created: false });
      const number = parsePr(next++);
      (missions[repo] ??= []).push({ number, url: url(number), open: true, merged: false, title, body, carried: [] });
      return Promise.resolve({ ok: true, number, url: url(number), created: true });
    },
  };
  /** A person squash-merges the open mission pull request of `repo`: it carries every commit on its branch. */
  const land = (repo: string): void => {
    const open = (missions[repo] ?? []).find((one) => one.open);
    if (open === undefined) throw new Error(`no open mission pull request in ${repo}`);
    Object.assign(open, { open: false, merged: true, carried: [...(onBranch[repo] ?? [])] });
    onBranch[repo] = [];
  };
  return { joins, landings, land, missions };
}

function setup() {
  const fake = fakeMissionStore({ mission: record(), facts: [], products: products() });
  const gh = githubOf();
  const branches: MissionBranches = { prepare: () => Promise.resolve({ ok: true, cut: true }) };
  const run = () => missionHandler({ store: fake.store, branches, joins: gh.joins, landings: gh.landings, refresh: () => Promise.resolve('again'), now: () => NOW, log: () => undefined })(claimed);
  const merges = () => fake.events().filter((event) => event.kind === 'prd-merged');
  /** Both product PRDs built, ended Ready and joined their mission branches. */
  const joinedAll = async () => {
    await run();
    fake.endProduct(P15, { status: 'done', outcome: 'ready' });
    fake.endProduct(P16, { status: 'done', outcome: 'ready' });
    await run();
  };
  return { fake, gh, run, merges, joinedAll };
}

describe('a product-PRD mission whose mission pull requests a person merged (bug #3473)', () => {
  it('waits for a person to land it while every product PRD is on the branch and no mission pull request is merged', async () => {
    const { fake, run, merges, joinedAll } = setup();
    await joinedAll();
    await run();
    expect(fake.mission()).toMatchObject({ status: 'waiting', waitingOn: `every product PRD is on ${BRANCH}: a person lands it` });
    expect(merges()).toEqual([]);
  });

  it('records each product PRD landed, once, linking the mission pull request, and is delivered once every one landed', async () => {
    const { fake, gh, run, merges, joinedAll } = setup();
    await joinedAll();
    await run();
    gh.land('acme/widgets');
    gh.land('acme/api');
    await run();
    expect(merges().map(({ prd, link, sentence }) => ({ prd, link, sentence }))).toEqual([
      { prd: P15, link: 'https://github.com/acme/widgets/pull/60', sentence: 'PRD demo-15 landed on the default branch with #60, acme/api #61: shipped.' },
      { prd: P16, link: 'https://github.com/acme/api/pull/61', sentence: 'PRD demo-16 landed on the default branch with acme/api #61: shipped.' },
    ]);
    expect(fake.mission()).toMatchObject({ status: 'delivered', waitingOn: null });
    expect(fake.events().filter((event) => event.kind === 'delivered')).toHaveLength(1);
    await run();
    expect(merges()).toHaveLength(2);
  });

  it('lands, once, only the PRDs whose every repository landed them; one with a repository not landed yet stays on its branch', async () => {
    const { fake, gh, run, merges, joinedAll } = setup();
    await joinedAll();
    await run();
    gh.land('acme/api');
    await run();
    await run();
    expect(merges().map(({ prd, sentence }) => ({ prd, sentence }))).toEqual([{ prd: P16, sentence: 'PRD demo-16 landed on the default branch with acme/api #61: shipped.' }]);
    expect(fake.mission()).toMatchObject({ status: 'waiting', waitingOn: `every product PRD is on ${BRANCH}: a person lands it` });
  });
});

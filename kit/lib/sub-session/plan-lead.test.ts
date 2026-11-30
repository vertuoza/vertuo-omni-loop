// The lead's planning round (PRD omni-loop-37 s3) against a fake opener: one planner per target in the
// lead's clone, caps from the agent cap, the round over only once every part is in, the fall-back to
// the lead on a missing part or a silent transcript, no timer once a person took a planner over, the
// exchange bounded by the attempts limit, and the clone a planner may open in.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { firstMessage } from './opener.ts';
import type { Opener, OpenerKind, SubSessionStart, TranscriptLine } from './opener.ts';
import {
  briefPath,
  briefTargets,
  cloneRefusal,
  nextExchange,
  planMessage,
  plannersRefusal,
  readExchange,
  runPlanRound,
  writeExchange,
} from './plan-lead.ts';
import type { PlanRepo, PlanRound } from './plan-lead.ts';
import { NO_RULES, partPath, writePart } from './plan-part.ts';
import type { PlanPart } from './plan-part.ts';

const PRD = parseProductPrdId('omni-loop-37');
const MINUTE = 60_000;

const partOf = (repo: string, questions: PlanPart['questions'] = []): PlanPart => ({
  prd: PRD,
  repo,
  role: 'app',
  readAt: 'a'.repeat(40),
  knowledge: 'own',
  slices: [{ id: parseSliceId('s1'), title: 'one', territory: ['src/a.ts'], tests: [], doneWhen: ['done'], tier: 'build', blockedBy: [], rules: NO_RULES }],
  conventions: [],
  provides: [],
  needs: [],
  questions,
});

/** A fake opener: records each start, keeps a transcript per planner, and lets a test write in it. */
function fakeOpener(kind: OpenerKind = 'tmux') {
  const starts: SubSessionStart[] = [];
  const transcripts = new Map<string, TranscriptLine[]>();
  const opener: Opener = {
    kind,
    open(start) {
      starts.push(start);
      transcripts.set(start.repo, [{ at: 0, from: { lead: true }, text: firstMessage(start) }]);
      return Promise.resolve({ id: start.repo, opener: kind, folder: start.folder });
    },
    transcript: (handle) => Promise.resolve(transcripts.get(handle.id) ?? []),
    sent: () => Promise.resolve(true),
  };
  const write = (repo: string, line: Omit<TranscriptLine, 'at'>) => transcripts.get(repo)?.push({ at: 0, ...line });
  return { opener, starts, write };
}

/** A clock the fake sleep moves; `steps[i]` runs after the i-th wait. */
function clock(steps: (() => void)[] = []) {
  let time = 0;
  let waits = 0;
  return {
    now: () => time,
    sleep: (ms: number) => {
      time += ms;
      steps[waits]?.();
      waits += 1;
      if (waits > 500) throw new Error('the lead never ended');
      return Promise.resolve();
    },
  };
}

/** A planning round in a scratch folder: each target's clone made on disk, its brief written. */
function roundOf(repos: string[], over: Partial<PlanRound> = {}) {
  const base = mkdtempSync(join(tmpdir(), 'omni-plan-lead-'));
  const briefs = join(base, 'briefs');
  const planRepos: PlanRepo[] = repos.map((repo) => {
    const checkout = join(base, 'targets', `${repo.split('/')[1] ?? repo}@omni-loop-37`);
    mkdirSync(checkout, { recursive: true });
    const brief = briefPath(briefs, repo);
    mkdirSync(join(brief, '..'), { recursive: true });
    writeFileSync(brief, `# ${repo}\n`);
    return { repo, checkout, kit: '/kit/omni.mjs', brief, part: partPath(briefs, repo) };
  });
  const round: PlanRound = { prd: PRD, repos: planRepos, cap: 3, staleMs: 30 * MINUTE, pollMs: MINUTE, exchange: null, ...over };
  return { base, briefs, round };
}

describe('runPlanRound', () => {
  it('AC-1: opens one planner per target in the lead’s clone, caps within the agent cap, and ends only once both parts are in', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const [api, web] = round.repos;
    if (api === undefined || web === undefined) throw new Error('two targets');
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => { writePart(api.part, partOf('acme/api')); }, () => undefined, () => { writePart(web.part, partOf('acme/web')); }]);
    const endings = await runPlanRound(round, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(fake.starts.map(({ repo, cap, folder, checkout }) => ({ repo, cap, inClone: folder === checkout }))).toEqual([
      { repo: 'acme/api', cap: 2, inClone: true },
      { repo: 'acme/web', cap: 1, inClone: true },
    ]);
    expect(fake.starts.reduce((sum, start) => sum + start.cap, 0)).toBeLessThanOrEqual(round.cap);
    expect(fake.starts.map((start) => start.folder)).toEqual([api.checkout, web.checkout]);
    expect(lines).toEqual([
      'planning · acme/api: planner opened in tmux',
      'planning · acme/web: planner opened in tmux',
      'acme/api: part in',
      'acme/web: part in',
    ]);
    expect(time.now()).toBe(3 * MINUTE);
    expect(endings).toEqual([
      { repo: 'acme/api', by: 'planner', takenOverBy: null, why: null, questions: 0 },
      { repo: 'acme/web', by: 'planner', takenOverBy: null, why: null, questions: 0 },
    ]);
  });

  it('sends each planner the /omni:plan --only line with its brief, and says it commits nothing', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const fake = fakeOpener();
    const time = clock([() => { for (const repo of round.repos) writePart(repo.part, partOf(repo.repo)); }]);
    await runPlanRound(round, { opener: fake.opener, now: time.now, sleep: time.sleep, print: () => undefined });
    const [api] = round.repos;
    const message = firstMessage(fake.starts[0] ?? ({} as SubSessionStart));
    expect(message.split('\n')).toEqual([
      'PRD omni-loop-37 · planning acme/api · cap 2',
      `/omni:plan --only acme/api --brief ${api?.brief ?? ''}`,
      `I plan this repository and commit, branch, install and push nothing; the lead waits for my part at ${api?.part ?? ''}; type here to take over`,
    ]);
  });

  it('counts the questions a part asks the lead', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const fake = fakeOpener();
    const [api, web] = round.repos;
    const time = clock([() => {
      writePart(api?.part ?? '', partOf('acme/api', [{ contract: 'gantt api', question: 'paginate?' }]));
      writePart(web?.part ?? '', partOf('acme/web'));
    }]);
    const lines: string[] = [];
    const endings = await runPlanRound(round, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(lines).toContain('acme/api: part in · 1 question for the lead');
    expect(endings.map((one) => one.questions)).toEqual([1, 0]);
  });

  it('AC-6: a planner silent past the stale limit falls back to the lead, said in one line', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const [, web] = round.repos;
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => { writePart(web?.part ?? '', partOf('acme/web')); }]);
    const endings = await runPlanRound({ ...round, pollMs: 10 * MINUTE }, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(lines.at(-1)).toBe('acme/api: the lead plans it · silent for 40 min');
    expect(endings[0]).toEqual({ repo: 'acme/api', by: 'lead', takenOverBy: null, why: 'silent for 40 min', questions: 0 });
  });

  it('AC-6: a planner that ended without a part falls back to the lead', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const fake = fakeOpener('headless');
    const lines: string[] = [];
    const time = clock();
    const endings = await runPlanRound(round, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended: () => Promise.resolve(true) });
    expect(lines.slice(-2)).toEqual(['acme/api: the lead plans it · it ended without a part', 'acme/web: the lead plans it · it ended without a part']);
    expect(endings.map((one) => one.by)).toEqual(['lead', 'lead']);
  });

  it('AC-6: a part for another repository does not read, and the lead plans it', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const [api, web] = round.repos;
    const fake = fakeOpener('headless');
    const lines: string[] = [];
    const time = clock([() => {
      writePart(api?.part ?? '', partOf('acme/web'));
      writePart(web?.part ?? '', partOf('acme/web'));
    }]);
    const endings = await runPlanRound(round, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended: () => Promise.resolve(true) });
    expect(lines).toContain('acme/api: the lead plans it · its part is PRD omni-loop-37 acme/web');
    expect(endings.map((one) => one.by)).toEqual(['lead', 'planner']);
  });

  it('AC-6: a planner a person took over has no timer', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const [api, web] = round.repos;
    const fake = fakeOpener();
    const lines: string[] = [];
    const steps = [() => { fake.write('acme/api', { from: { person: 'pierre' }, text: 'let me look' }); writePart(web?.part ?? '', partOf('acme/web')); }];
    for (let i = 0; i < 9; i += 1) steps.push(() => undefined);
    steps.push(() => { writePart(api?.part ?? '', partOf('acme/api')); });
    const time = clock(steps);
    const endings = await runPlanRound({ ...round, pollMs: 10 * MINUTE }, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(time.now()).toBe(110 * MINUTE);
    expect(lines).toContain('acme/api: taken over by pierre');
    expect(endings[0]).toEqual({ repo: 'acme/api', by: 'planner', takenOverBy: 'pierre', why: null, questions: 0 });
  });

  it('falls back to the lead for a clone that is not there, and opens the others', async () => {
    const { round } = roundOf(['acme/api', 'acme/web']);
    const [api, web] = round.repos;
    if (api === undefined || web === undefined) throw new Error('two targets');
    const gone = join(api.checkout, '..', 'gone@omni-loop-37');
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => { writePart(web.part, partOf('acme/web')); }]);
    const endings = await runPlanRound({ ...round, repos: [{ ...api, checkout: gone }, web] }, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(fake.starts.map((start) => [start.repo, start.cap])).toEqual([['acme/web', 1]]);
    expect(lines[0]).toBe(`acme/api: the lead plans it · not opened: ${gone} does not exist`);
    expect(endings.map((one) => one.by)).toEqual(['lead', 'planner']);
  });

  it('AC-5: forgets the part of an earlier round before the planner opens again, and waits for the new one', async () => {
    const { round } = roundOf(['acme/api']);
    const [api] = round.repos;
    if (api === undefined) throw new Error('one target');
    writePart(api.part, partOf('acme/api', [{ contract: 'gantt api', question: 'paginate?' }]));
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => undefined, () => { writePart(api.part, partOf('acme/api')); }]);
    const exchange = { round: 1, of: 3, answer: '/b/answer.md' };
    const endings = await runPlanRound({ ...round, exchange }, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(time.now()).toBe(2 * MINUTE);
    expect(endings.map((one) => one.questions)).toEqual([0]);
    expect(firstMessage(fake.starts[0] ?? ({} as SubSessionStart))).toContain('exchange 1 of 3');
  });

  it('AC-5: a reopened planner gets the lead’s answer and the round it is in', () => {
    const message = planMessage({ prd: PRD, repo: 'acme/api', cap: 3, brief: '/b/brief.md', part: '/b/part.json', exchange: { round: 2, of: 3, answer: '/b/answer.md' } });
    expect(message.split('\n')).toEqual([
      'PRD omni-loop-37 · planning acme/api · cap 3 · exchange 2 of 3',
      '/omni:plan --only acme/api --brief /b/brief.md',
      "the lead's answer to your questions is in /b/answer.md: read it, then write your part again",
      'I plan this repository and commit, branch, install and push nothing; the lead waits for my part at /b/part.json; type here to take over',
    ]);
  });
});

describe('the exchange', () => {
  it('AC-5: reopens a planner while the attempts last, then the lead decides', () => {
    expect(nextExchange(0, 3)).toEqual({ reopen: 1 });
    expect(nextExchange(2, 3)).toEqual({ reopen: 3 });
    expect(nextExchange(3, 3)).toEqual({ decide: 3 });
  });

  it('keeps the rounds of each repository on its own', () => {
    const dir = mkdtempSync(join(tmpdir(), 'omni-exchange-'));
    expect(readExchange(dir, 'acme/api')).toBe(0);
    writeExchange(dir, 'acme/api', 2);
    expect(readExchange(dir, 'acme/api')).toBe(2);
    expect(readExchange(dir, 'acme/web')).toBe(0);
    mkdirSync(join(dir, 'acme__web'));
    writeFileSync(join(dir, 'acme__web', 'exchange.json'), 'not json');
    expect(readExchange(dir, 'acme/web')).toBe(0);
  });
});

describe('briefTargets', () => {
  it('reads the targets from the briefs, in name order; a folder with no brief names none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'omni-briefs-'));
    for (const repo of ['acme/web', 'acme/api']) {
      mkdirSync(join(briefPath(dir, repo), '..'), { recursive: true });
      writeFileSync(briefPath(dir, repo), 'brief');
    }
    mkdirSync(join(dir, 'acme__empty'));
    writeFileSync(join(dir, 'notes.md'), 'x');
    expect(briefTargets(dir)).toEqual(['acme/api', 'acme/web']);
  });
});

describe('plannersRefusal', () => {
  const on = { flag: 'on' as const, from: 'product' as const, why: null };
  it('AC-2: refuses with the flag off, or one target; opens from two', () => {
    expect(plannersRefusal({ flag: 'off', from: 'workspace', why: null }, ['acme/api', 'acme/web'], 'tmux')).toBe('sub-sessions off (workspace)');
    expect(plannersRefusal({ flag: 'off', from: null, why: 'unreachable' }, ['acme/api', 'acme/web'], 'tmux')).toBe('sub-sessions off · unreachable');
    expect(plannersRefusal(on, ['acme/api'], 'tmux')).toBe('1 target repository: planners open from two');
    expect(plannersRefusal(on, ['acme/api', 'acme/web'], 'tmux')).toBeNull();
  });

  it('refuses on a runner, until the runner clone folder is fixed', () => {
    expect(plannersRefusal(on, ['acme/api', 'acme/web'], 'runner')).toBe('a runner lead: planners are child jobs once the runner clone folder is fixed (omni-loop-36/s11-01)');
  });
});

describe('cloneRefusal', () => {
  const git = (cwd: string, args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  /** A clone with `main` and `next` on its remote `origin`, detached at `main`. */
  function clone() {
    const dir = mkdtempSync(join(tmpdir(), 'omni-clone-'));
    const run = (...args: string[]) => git(dir, args);
    run('init', '-q', '-b', 'main');
    run('-c', 'user.email=a@b.c', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'one');
    run('update-ref', 'refs/remotes/origin/main', 'HEAD');
    run('-c', 'user.email=a@b.c', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'two');
    run('update-ref', 'refs/remotes/origin/next', 'HEAD');
    run('remote', 'add', 'origin', 'https://example.invalid/acme/api.git');
    run('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    return { dir, run };
  }

  it('passes a clone detached at the default branch, or at the --base-of branch', () => {
    const { dir, run } = clone();
    run('switch', '-q', '--detach', 'origin/main');
    expect(cloneRefusal(dir, null, git)).toBeNull();
    expect(cloneRefusal(dir, 'next', git)).toBe(`${dir} is detached at ${run('rev-parse', '--short=7', 'origin/main').trim()}, not at origin/next: run git -C ${dir} switch --detach origin/next`);
    run('switch', '-q', '--detach', 'origin/next');
    expect(cloneRefusal(dir, 'next', git)).toBeNull();
  });

  it('refuses a clone on a branch, one that is not there, and a base that is not fetched', () => {
    const { dir } = clone();
    expect(cloneRefusal(dir, null, git)).toBe(`${dir} is on main, not detached at origin/main: run git -C ${dir} switch --detach origin/main`);
    expect(cloneRefusal(join(dir, 'gone'), null, git)).toBe(`no clone at ${join(dir, 'gone')}`);
    expect(cloneRefusal(dir, 'later', git)).toBe(`origin/later is not fetched in ${dir}: run git -C ${dir} fetch origin later`);
  });
});

// The lead's wave (PRD omni-loop-36 s6) against a fake opener: sub-sessions opened inside their
// checkout only, caps from the agent cap, results merged once every one wrote its own, failures on a
// missing result or a silent transcript, and the take-over rule.
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import type { SliceId } from '../ids.ts';
import { openerEnvOf, runLeadWave, slicesLine, waveResultDir } from './lead.ts';
import type { LeadRepo, LeadWave } from './lead.ts';
import { firstMessage } from './opener.ts';
import type { Opener, OpenerKind, SubSessionHandle, SubSessionStart, TranscriptLine } from './opener.ts';
import { resultPath, writeResult } from './result.ts';
import type { SubSessionResult } from './result.ts';

const PRD = parseProductPrdId('omni-loop-36');
const ids = (...names: string[]): SliceId[] => names.map((name) => parseSliceId(name));
const MINUTE = 60_000;

/** A fake opener: records each start, keeps a transcript per sub-session, and lets a test script what happens. */
function fakeOpener(kind: OpenerKind = 'tmux') {
  const starts: SubSessionStart[] = [];
  const transcripts = new Map<string, TranscriptLine[]>();
  const refuse = new Map<string, string>();
  const opener: Opener = {
    kind,
    open(start) {
      const why = refuse.get(start.repo);
      if (why !== undefined) return Promise.resolve({ refused: why });
      starts.push(start);
      transcripts.set(start.repo, [{ at: 0, from: { lead: true }, text: firstMessage(start) }]);
      return Promise.resolve({ id: start.repo, opener: kind, folder: start.folder });
    },
    transcript: (handle: SubSessionHandle) => Promise.resolve(transcripts.get(handle.id) ?? []),
    sent: (handle, message) => Promise.resolve((transcripts.get(handle.id) ?? []).some((line) => line.text === message)),
  };
  const write = (repo: string, line: Omit<TranscriptLine, 'at'>) => transcripts.get(repo)?.push({ at: 0, ...line });
  return { opener, starts, refuse, write };
}

/** A wave in a scratch folder: each repository's checkout made on disk, its folder the checkout itself. */
function waveOf(repos: Record<string, string[]>, over: Partial<LeadWave> = {}) {
  const base = mkdtempSync(join(tmpdir(), 'omni-lead-'));
  const leadRepos: LeadRepo[] = Object.entries(repos).map(([repo, slices]) => {
    const checkout = join(base, 'targets', `${repo.split('/')[1] ?? repo}@omni-loop-36`);
    mkdirSync(checkout, { recursive: true });
    return { repo, slices: ids(...slices), checkout, folder: checkout, kit: '/kit/omni.mjs' };
  });
  const wave: LeadWave = { prd: PRD, wave: 2, repos: leadRepos, cap: 3, resultDir: waveResultDir(PRD, 2, base), staleMs: 60 * MINUTE, pollMs: MINUTE, ...over };
  return { base, wave };
}

const resultOf = (repo: string, slices: SubSessionResult['slices']): SubSessionResult => ({ prd: PRD, wave: 2, repo, slices });
const merged = (slice: string) => ({ slice: parseSliceId(slice), status: 'merged' as const, reason: null, out: `/out/${slice}` });

/**
 * A clock the fake sleep moves, and a script run after each wait: `steps[i]` runs after the i-th
 * wait, so a test writes a result, or a person's line, at a moment of its choosing.
 */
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
    waits: () => waits,
  };
}

describe('runLeadWave', () => {
  it('AC-3: opens one sub-session per repository with slices, caps adding up to at most the agent cap, and merges once both wrote', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1', 's2'], 'acme/web': ['s3'], 'acme/docs': [] });
    const fake = fakeOpener();
    const lines: string[] = [];
    const write = (repo: string, result: SubSessionResult) => () => { writeResult(resultPath(wave.resultDir, repo), result); };
    const time = clock([
      write('acme/api', resultOf('acme/api', [merged('s1'), { slice: parseSliceId('s2'), status: 'open', reason: 'gate', out: null }])),
      () => undefined,
      write('acme/web', resultOf('acme/web', [merged('s3')])),
    ]);
    const { result, endings } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });

    expect(fake.starts.map((start) => start.repo)).toEqual(['acme/api', 'acme/web']);
    expect(fake.starts.reduce((sum, start) => sum + start.cap, 0)).toBeLessThanOrEqual(3);
    expect(fake.starts.every((start) => start.cap >= 1)).toBe(true);
    expect(time.waits()).toBe(3);
    expect(result.repos).toEqual(['acme/api', 'acme/web']);
    expect(result.merged.map((one) => one.slice)).toEqual(['s1', 's3']);
    expect(result.open).toEqual([{ repo: 'acme/api', slice: 's2', reason: 'gate', out: null }]);
    expect(endings.map((one) => one.state)).toEqual(['done', 'done']);
    expect(lines).toEqual([
      'wave 2 · acme/api: sub-session opened in tmux',
      'wave 2 · acme/web: sub-session opened in tmux',
      'acme/api: s1 merged, s2 left open (gate)',
      'acme/api: done',
      'acme/web: s3 merged',
      'acme/web: done',
    ]);
  });

  it('starts each sub-session in its folder with the slices, the kit and the first message the lead sends', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] });
    const fake = fakeOpener('warp');
    const time = clock([() => { writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')])); }]);
    await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: () => undefined });
    const [start] = fake.starts;
    expect(start).toEqual({ prd: PRD, wave: 2, repo: 'acme/api', slices: ['s1'], cap: 3, folder: wave.repos[0]?.folder, checkout: wave.repos[0]?.checkout, kit: '/kit/omni.mjs' });
  });

  it('makes the repositories past the cap wait, and opens the next one with the share a finished one freed', async () => {
    const { wave } = waveOf({ 'acme/a': ['s1'], 'acme/b': ['s2'], 'acme/c': ['s3'] }, { cap: 2 });
    const fake = fakeOpener();
    const lines: string[] = [];
    const write = (repo: string, slice: string) => () => { writeResult(resultPath(wave.resultDir, repo), resultOf(repo, [merged(slice)])); };
    const time = clock([write('acme/a', 's1'), write('acme/b', 's2'), write('acme/c', 's3')]);
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(fake.starts.map((start) => [start.repo, start.cap])).toEqual([['acme/a', 1], ['acme/b', 1], ['acme/c', 1]]);
    expect(lines.indexOf('wave 2 · acme/c: sub-session opened in tmux')).toBeGreaterThan(lines.indexOf('acme/a: done'));
    expect(result.repos).toEqual(['acme/a', 'acme/b', 'acme/c']);
  });

  it('AC-10: refuses a folder outside the checkout, opens nothing there, and fails its slices', async () => {
    const { base, wave } = waveOf({ 'acme/api': ['s1'], 'acme/web': ['s2'] });
    const [api, web] = wave.repos;
    if (api === undefined || web === undefined) throw new Error('two repositories');
    const outside = { ...wave, repos: [{ ...api, folder: base }, { ...web, folder: join(web.checkout, '..') }] };
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock();
    const { result, endings } = await runLeadWave(outside, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(fake.starts).toEqual([]);
    expect(lines).toEqual([
      `acme/api: not opened: ${base} is not inside acme/api's checkout`,
      `acme/web: not opened: ${join(web.checkout, '..')} is not inside acme/web's checkout`,
    ]);
    expect(result.failed.map((one) => one.slice)).toEqual(['s1', 's2']);
    expect(endings.map((one) => one.state)).toEqual(['not opened', 'not opened']);
  });

  it('opens a folder inside the checkout, and refuses a checkout that is not there', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'], 'acme/web': ['s2'] });
    const [api, web] = wave.repos;
    if (api === undefined || web === undefined) throw new Error('two repositories');
    const inner = join(api.checkout, 'kit');
    mkdirSync(inner);
    const gone = join(web.checkout, 'gone');
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => { writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')])); }]);
    await runLeadWave({ ...wave, repos: [{ ...api, folder: inner }, { ...web, folder: gone }] }, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(fake.starts.map((start) => start.folder)).toEqual([inner]);
    expect(lines).toContain(`acme/web: not opened: ${gone} does not exist`);
  });

  it('names an opener that refuses, and fails that repository only', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'], 'acme/web': ['s2'] });
    const fake = fakeOpener();
    fake.refuse.set('acme/web', 'tmux is not running');
    const lines: string[] = [];
    const time = clock([() => { writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')])); }]);
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    expect(lines).toContain('acme/web: not opened: tmux is not running');
    expect(result.merged.map((one) => one.slice)).toEqual(['s1']);
    expect(result.failed).toEqual([{ repo: 'acme/web', slice: 's2', reason: 'acme/web: not opened: tmux is not running', out: null }]);
  });

  it('AC-6: fails a sub-session silent past the stale limit, its slices counted as failed', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1', 's2'] }, { staleMs: 30 * MINUTE, pollMs: 10 * MINUTE });
    const fake = fakeOpener();
    const lines: string[] = [];
    const time = clock([() => fake.write('acme/api', { from: { agent: true }, text: 'claiming s1' })]);
    const { result, endings } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line) });
    // A line at 10 min keeps it alive; silent from then, it fails at the first look past 40 min.
    expect(time.now()).toBe(50 * MINUTE);
    expect(lines.at(-1)).toBe('acme/api: failed · silent for 40 min');
    expect(result.failed.map((one) => one.slice)).toEqual(['s1', 's2']);
    expect(endings).toEqual([{ repo: 'acme/api', state: 'failed', takenOverBy: null, why: 'silent for 40 min' }]);
  });

  it('AC-6: fails a sub-session that ended with no result file, as soon as its opener says so', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] });
    const fake = fakeOpener('headless');
    const lines: string[] = [];
    const time = clock();
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended: () => Promise.resolve(true) });
    expect(time.waits()).toBe(1);
    expect(lines.at(-1)).toBe('acme/api: failed · it ended without a result file');
    expect(result.failed).toEqual([{ repo: 'acme/api', slice: 's1', reason: 'it ended without a result file', out: null }]);
  });

  it('says what a sub-session that ended with no result file last wrote, in one line', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] });
    const fake = fakeOpener('headless');
    const lines: string[] = [];
    const time = clock([() => {
      fake.write('acme/api', { from: { agent: true }, text: '\nFailed to authenticate: OAuth session expired and could not be refreshed\nmore' });
      fake.write('acme/api', { from: { agent: true }, text: 'tool: Bash' });
    }]);
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended: () => Promise.resolve(true) });
    const why = 'it ended without a result file, after it wrote: Failed to authenticate: OAuth session expired and could not be refreshed';
    expect(lines.at(-1)).toBe(`acme/api: failed · ${why}`);
    expect(result.failed).toEqual([{ repo: 'acme/api', slice: 's1', reason: why, out: null }]);
  });

  it('fails one that ended on a result file that does not read, saying why', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] });
    const fake = fakeOpener('headless');
    const lines: string[] = [];
    const time = clock();
    mkdirSync(join(wave.resultDir, 'acme__api'), { recursive: true });
    const ended = () => {
      writeResult(resultPath(wave.resultDir, 'acme/api'), { ...resultOf('acme/api', [merged('s1')]), wave: 3 });
      return Promise.resolve(true);
    };
    await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended });
    expect(lines.at(-1)).toBe('acme/api: failed · its result file is PRD omni-loop-36 wave 3 acme/api');
  });

  it('takes the result of one that wrote it just before it ended', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] });
    const fake = fakeOpener('headless');
    const time = clock();
    const ended = () => {
      writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')]));
      return Promise.resolve(true);
    };
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: () => undefined, ended });
    expect(result.merged.map((one) => one.slice)).toEqual(['s1']);
  });

  it('never reads a result file left by an earlier run', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] }, { staleMs: MINUTE });
    writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')]));
    const fake = fakeOpener();
    const time = clock();
    const { result } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: () => undefined });
    expect(result.merged).toEqual([]);
    expect(result.failed.map((one) => one.slice)).toEqual(['s1']);
  });

  it('AC-5: a person who types marks it taken over, stops its timer, and the lead waits for its result whatever its opener says', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] }, { staleMs: 30 * MINUTE, pollMs: 10 * MINUTE });
    const fake = fakeOpener('t3');
    const lines: string[] = [];
    const steps: (() => void)[] = [() => fake.write('acme/api', { from: { person: 'octocat' }, text: 'let me fix s1 myself' })];
    for (let i = 0; i < 20; i += 1) steps.push(() => undefined);
    steps.push(() => { writeResult(resultPath(wave.resultDir, 'acme/api'), resultOf('acme/api', [merged('s1')])); });
    const time = clock(steps);
    const { result, endings } = await runLeadWave(wave, { opener: fake.opener, now: time.now, sleep: time.sleep, print: (line) => lines.push(line), ended: () => Promise.resolve(true) });
    expect(time.now()).toBe(220 * MINUTE);
    expect(lines).toEqual(['wave 2 · acme/api: sub-session opened in t3', 'acme/api: taken over by octocat', 'acme/api: s1 merged', 'acme/api: done']);
    expect(result.merged.map((one) => one.slice)).toEqual(['s1']);
    expect(endings).toEqual([{ repo: 'acme/api', state: 'done', takenOverBy: 'octocat', why: null }]);
  });

  it('counts a transcript that does not read as no new line', async () => {
    const { wave } = waveOf({ 'acme/api': ['s1'] }, { staleMs: 15 * MINUTE, pollMs: 10 * MINUTE });
    const fake = fakeOpener();
    const opener: Opener = { ...fake.opener, transcript: () => Promise.reject(new Error('gone')) };
    const time = clock();
    const { endings } = await runLeadWave(wave, { opener, now: time.now, sleep: time.sleep, print: () => undefined });
    expect(endings[0]?.why).toBe('silent for 20 min');
  });
});

describe('slicesLine', () => {
  it('names each slice by its ending, with its reason', () => {
    expect(slicesLine(resultOf('acme/api', [merged('s3'), { slice: parseSliceId('s4'), status: 'open', reason: 'gate', out: null }, { slice: parseSliceId('s5'), status: 'failed', reason: 'red', out: null }]))).toBe(
      's3 merged, s4 left open (gate), s5 failed (red)',
    );
  });
});

describe('waveResultDir', () => {
  it('is one folder per PRD and wave, the same for the lead and every sub-session', () => {
    expect(waveResultDir(PRD, 2, '/scratch')).toBe('/scratch/omni-sub-sessions/omni-loop-36/wave-2');
  });
});

describe('openerEnvOf', () => {
  it('reads the runner job, the terminal program and tmux from the environment handed in, blank as unset', () => {
    expect(openerEnvOf({ OMNI_JOB: ' job-7 ', TERM_PROGRAM: 'WarpTerminal', TMUX: '/tmp/tmux,1,0' })).toEqual({ job: 'job-7', t3Thread: null, termProgram: 'WarpTerminal', tmux: '/tmp/tmux,1,0' });
    expect(openerEnvOf({ TERM_PROGRAM: '  ', TMUX: '' })).toEqual({ job: null, t3Thread: null, termProgram: null, tmux: null });
  });
});

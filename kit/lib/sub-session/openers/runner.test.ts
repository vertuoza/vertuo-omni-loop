// The runner opener (PRD omni-loop-36, s7), against a fake runner API and a fake fallback: no test
// reaches the Omni page or starts Claude. On a runner the lead's sub-session is a child job of the
// lead's own job, on the target repository; its log is its transcript; its result comes back as record
// lines in that log; and when no slot takes it within 10 minutes the lead cancels it and builds that
// repository's part itself.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../../ids.ts';
import type { JobLinesRead } from '../../runner/api.ts';
import { readResult, resultPath } from '../result.ts';
import type { SubSessionResult } from '../result.ts';
import type { Opener, SubSessionHandle, SubSessionStart } from '../opener.ts';
import { childLine, endedOf, resultFromLines, resultRecordLines, runnerOpener, TAKE_MS } from './runner.ts';
import type { RunnerChildren } from './runner.ts';

const CHECKOUT = '/work/plan/.claude/worktrees/targets/widgets@omni-loop-36';
const LEAD_JOB = 'lead-job-1';
const CHILD_JOB = 'child-job-9';

const prd = parseProductPrdId('omni-loop-36');
const slices = [parseSliceId('s3'), parseSliceId('s4')];
const start = (over: Partial<SubSessionStart> = {}): SubSessionStart => ({ prd, wave: 2, repo: 'acme/widgets', slices, cap: 2, folder: CHECKOUT, checkout: CHECKOUT, kit: '/opt/omni/omni.mjs', ...over });

const RESULT: SubSessionResult = {
  prd,
  wave: 2,
  repo: 'acme/widgets',
  slices: [
    { slice: parseSliceId('s3'), status: 'merged', reason: null, out: '/tmp/out-s3' },
    { slice: parseSliceId('s4'), status: 'open', reason: 'the gate held it: '.padEnd(900, 'x'), out: null },
  ],
};

type Status = JobLinesRead['status'];

/** A fake runner API: the child it queued, its status and its lines, and whether a cancel is refused. */
function fakeChildren({ cancelRefused = false }: { cancelRefused?: boolean } = {}) {
  const sent: { line: string; repo: string; parent: string }[] = [];
  const cancelled: string[] = [];
  const state = { status: 'queued' as Status, lines: [] as string[] };
  const children: RunnerChildren = {
    send(request) {
      sent.push(request);
      return Promise.resolve({ id: CHILD_JOB });
    },
    lines(job, after) {
      expect(job).toBe(CHILD_JOB);
      const rest = state.lines.slice(after).slice(0, 2).map((text, index) => ({ seq: after + index + 1, text }));
      return Promise.resolve({ status: state.status, lines: rest, more: after + rest.length < state.lines.length, line: null, reason: null, logTail: null });
    },
    cancel(job) {
      if (cancelRefused) return Promise.reject(new Error('Only the sender or an owner cancels a job.'));
      cancelled.push(job);
      state.status = 'cancelled';
      return Promise.resolve();
    },
  };
  return { children, sent, cancelled, state };
}

/** A fake fallback opener: the starts it was handed, and the transcript it reads. */
function fakeFallback(refused: string | null = null) {
  const opened: SubSessionStart[] = [];
  const state = { ended: false };
  const opener: Opener = {
    ended: () => Promise.resolve(state.ended),
    kind: 'headless',
    open(given) {
      opened.push(given);
      return Promise.resolve(refused === null ? { id: 'local-1', opener: 'headless', folder: given.folder } : { refused });
    },
    transcript: () => Promise.resolve([{ at: 0, from: { agent: true }, text: 'built here' }]),
    sent: () => Promise.resolve(false),
  };
  return { opener, opened, state };
}

function build({ cancelRefused = false, fallbackRefused = null as string | null } = {}) {
  const fake = fakeChildren({ cancelRefused });
  const fallback = fakeFallback(fallbackRefused);
  const clock = { now: 1_000 };
  const printed: string[] = [];
  const results = mkdtempSync(join(tmpdir(), 'omni-runner-opener-'));
  const opener = runnerOpener({
    children: fake.children,
    parent: LEAD_JOB,
    fallback: fallback.opener,
    resultDir: () => results,
    now: () => clock.now,
    print: (line) => { printed.push(line); },
  });
  return { fake, fallback, clock, printed, results, opener };
}

const opened = async (opener: Opener, given: SubSessionStart = start()): Promise<SubSessionHandle> => {
  const handle = await opener.open(given);
  if ('refused' in handle) throw new Error(handle.refused);
  return handle;
};

describe('the runner opener', () => {
  it('AC-4: on a runner the sub-session is a child job of the lead\'s job, its line the repository\'s part of the wave', async () => {
    const { fake, opener } = build();
    const handle = await opened(opener);
    expect(opener.kind).toBe('runner');
    expect(handle).toEqual({ id: CHILD_JOB, opener: 'runner', folder: CHECKOUT });
    expect(fake.sent).toEqual([{ line: '/omni:ultra-wave omni-loop-36 --only acme/widgets --cap 2', repo: 'acme/widgets', parent: LEAD_JOB }]);
    expect(childLine(start())).toBe('/omni:ultra-wave omni-loop-36 --only acme/widgets --cap 2');
  });

  it('AC-10: the child job names the target repository, never the plan repository, and a folder outside the target\'s checkout opens nothing', async () => {
    const { fake, opener } = build();
    await opened(opener, start({ repo: 'acme/gadgets', folder: '/work/plan/.claude/worktrees/targets/gadgets@omni-loop-36', checkout: '/work/plan/.claude/worktrees/targets/gadgets@omni-loop-36' }));
    expect(fake.sent.map((one) => one.repo)).toEqual(['acme/gadgets']);
    const refused = await opener.open(start({ folder: '/work/plan' }));
    expect(refused).toEqual({ refused: "acme/widgets: not opened: /work/plan is not inside acme/widgets's checkout" });
    expect(fake.sent).toHaveLength(1);
  });

  it('refuses in one line when the page refuses the child job', async () => {
    const { fake, opener } = build();
    fake.children.send = () => Promise.reject(new Error('This repository is not in your workspace.'));
    expect(await opener.open(start())).toEqual({ refused: 'acme/widgets: not opened in runner: This repository is not in your workspace.' });
  });

  it('follows the child job\'s log as its transcript, every page of it, the lead\'s line first', async () => {
    const { fake, opener } = build();
    const handle = await opened(opener);
    fake.state.status = 'running';
    fake.state.lines = ['10:00:01 Reading the board.', '10:00:02 Bash: omni board omni-loop-36', '10:00:03 Agent: s3'];
    const lines = await opener.transcript(handle);
    expect(lines.map((line) => [line.from, line.text])).toEqual([
      [{ lead: true }, '/omni:ultra-wave omni-loop-36 --only acme/widgets --cap 2'],
      [{ agent: true }, '10:00:01 Reading the board.'],
      [{ agent: true }, '10:00:02 Bash: omni board omni-loop-36'],
      [{ agent: true }, '10:00:03 Agent: s3'],
    ]);
    fake.state.lines.push('10:00:04 s3 merged');
    expect(await opener.transcript(handle)).toHaveLength(5);
    expect(await opener.sent(handle, '/omni:ultra-wave omni-loop-36 --only acme/widgets --cap 2')).toBe(true);
    expect(await opener.sent(handle, 'hold s4')).toBe(false);
  });

  it('writes the result the child printed as record lines to the file the lead reads', async () => {
    const { fake, opener, results } = build();
    const handle = await opened(opener);
    const records = resultRecordLines(RESULT);
    expect(records.length).toBeGreaterThan(1);
    for (const record of records) expect(record.length).toBeLessThanOrEqual(480);
    fake.state.status = 'running';
    fake.state.lines = ['10:00:01 Reading the board.', `10:09:00 Bash: echo '${records[0] ?? ''}'`];
    await opener.transcript(handle);
    expect(readResult(resultPath(results, 'acme/widgets'))).toEqual({ missing: true });
    fake.state.lines.push(...records.slice(1).map((record) => `10:09:01 ${record}`));
    await opener.transcript(handle);
    expect(readResult(resultPath(results, 'acme/widgets'))).toEqual({ result: RESULT });
  });

  it('reads a child job that ended as ended, once its last lines are read', async () => {
    const { fake, opener, results } = build();
    const handle = await opened(opener);
    const ended = endedOf(opener);
    expect(ended).toBeDefined();
    fake.state.status = 'running';
    expect(await ended?.(handle)).toBe(false);
    fake.state.status = 'done';
    fake.state.lines = resultRecordLines(RESULT);
    expect(await ended?.(handle)).toBe(true);
    expect(readResult(resultPath(results, 'acme/widgets'))).toEqual({ result: RESULT });
    fake.state.status = 'failed';
    expect(await ended?.(handle)).toBe(true);
  });

  it('AC-7: when no slot takes the child within 10 minutes, the lead cancels it and builds that repository\'s part itself', async () => {
    const { fake, fallback, clock, printed, opener } = build();
    const handle = await opened(opener);
    clock.now += TAKE_MS;
    await opener.transcript(handle);
    expect(fake.cancelled).toEqual([]);
    clock.now += 1;
    const lines = await opener.transcript(handle);
    expect(fake.cancelled).toEqual([CHILD_JOB]);
    expect(fallback.opened).toEqual([start()]);
    expect(printed).toEqual([`acme/widgets: no runner took its child job ${CHILD_JOB} in 10 min; cancelled, building it here`]);
    expect(lines.at(-1)?.text).toBe('built here');
    expect(await endedOf(opener)?.(handle)).toBe(false);
    await opener.transcript(handle);
    expect(fake.cancelled).toHaveLength(1);
    expect(fallback.opened).toHaveLength(1);
  });

  it('a part built here has ended once its own session did', async () => {
    const { fallback, clock, opener } = build();
    const handle = await opened(opener);
    clock.now += TAKE_MS + 1;
    await opener.transcript(handle);
    expect(await endedOf(opener)?.(handle)).toBe(false);
    fallback.state.ended = true;
    expect(await endedOf(opener)?.(handle)).toBe(true);
  });

  it('keeps following a child a slot took, however long it queued first', async () => {
    const { fake, fallback, clock, opener } = build();
    const handle = await opened(opener);
    fake.state.status = 'claimed';
    clock.now += TAKE_MS * 3;
    await opener.transcript(handle);
    expect(fake.cancelled).toEqual([]);
    expect(fallback.opened).toEqual([]);
  });

  it('builds nothing here when the cancel is refused, so one repository is never built twice', async () => {
    const { fallback, clock, printed, opener } = build({ cancelRefused: true });
    const handle = await opened(opener);
    clock.now += TAKE_MS + 1;
    await opener.transcript(handle);
    await opener.transcript(handle);
    expect(fallback.opened).toEqual([]);
    expect(printed).toEqual([`acme/widgets: no runner took its child job ${CHILD_JOB} in 10 min, and its cancel was refused (Only the sender or an owner cancels a job.); still waiting for it`]);
    expect(await endedOf(opener)?.(handle)).toBe(false);
  });

  it('ends the sub-session when building it here is refused too', async () => {
    const { clock, printed, opener } = build({ fallbackRefused: 'acme/widgets: not opened in headless: claude: could not be started' });
    const handle = await opened(opener);
    clock.now += TAKE_MS + 1;
    await opener.transcript(handle);
    expect(printed.at(-1)).toBe('acme/widgets: not built here either: acme/widgets: not opened in headless: claude: could not be started');
    expect(await endedOf(opener)?.(handle)).toBe(true);
  });
});

describe('the result as record lines', () => {
  it('round-trips, in any order, found anywhere on a line', () => {
    const records = resultRecordLines(RESULT);
    const shuffled = [...records].reverse().map((record, index) => `10:00:0${String(index)} Bash: echo '${record}'`);
    expect(resultFromLines(['noise', ...shuffled])).toEqual(JSON.stringify(RESULT));
  });

  it('reads nothing until every part arrived', () => {
    const records = resultRecordLines(RESULT);
    expect(resultFromLines(records.slice(1))).toBeNull();
    expect(resultFromLines([])).toBeNull();
  });

  it('keeps the newest result when the child printed two', () => {
    const second: SubSessionResult = { ...RESULT, slices: [{ slice: parseSliceId('s3'), status: 'merged', reason: null, out: null }] };
    expect(resultFromLines([...resultRecordLines(RESULT), ...resultRecordLines(second)])).toEqual(JSON.stringify(second));
  });

  it('a result file the child never printed is never written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'omni-runner-none-'));
    expect(() => readFileSync(resultPath(dir, 'acme/widgets'), 'utf8')).toThrow();
  });
});

/**
 * **Level B of a bug fix's proof ladder: the red and the green seen in CI** (PRD 2578, slice s1).
 *
 * `omni bug ci <n>` reads the checks of two commits through `gh`: the reproduction commit (red) and the
 * fix commit (green). This module is the pure rule over what it read. The red is proven when a job
 * failed on the reproduction commit and the runner that wrote its log reports the named test failed on
 * its own, on an assertion or an error its body threw (`./runners.ts`, PRD 3606): a failure before the
 * assertion, or a log no runner reads, is a reason, never a red. The green is proven when that same job
 * passed on the fix commit. The two excerpts (`red.txt` and `green.txt`, the inputs of `omni bug film`) are the
 * log lines around the test, without their colour sequences (#3636), masked as every excerpt the kit writes
 * (L-GDPR-2), then the run's link.
 * Anything else is one line saying why, never a guess.
 */
import type { PrNumber } from '../ids.ts';
import { maskSecrets } from '../openrouter.ts';
import { readGreen, readRed, uncoloured } from './runners.ts';
import type { GreenReading } from './runners.ts';

/** One job of a run, as `gh run view --json jobs` lists it, with its `log` when the caller loaded it. */
export type CiJob = { name: string; status: string; conclusion: string; url: string; log: string };

/** The jobs of every run of one commit. */
export type CiSide = { sha: string; jobs: readonly CiJob[] };

export type CiProof = { ok: true; red: string; green: string } | { ok: false; line: string };

const BEFORE = 5;
const AFTER = 14;
const TAIL = 20;
const SHORT = 7;
/** The prefix `gh run view --log` puts on every line: job, step and timestamp. */
const GH_PREFIX = /^[^\t\n]*\t[^\t\n]*\t\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/;

const short = (sha: string): string => sha.slice(0, SHORT);

/** Whether every job of the side finished, and there is at least one: a commit with no run yet is not finished. */
export function finished(side: CiSide): boolean {
  return side.jobs.length > 0 && side.jobs.every((job) => job.status === 'completed');
}

const failed = (job: CiJob): boolean => job.conclusion === 'failure';
const skipped = (job: CiJob): boolean => job.conclusion === 'skipped';
/** A job a CI's `cancel-in-progress` cancelled (or a person did): neither red nor green, so never read as either. */
const cancelled = (job: CiJob): boolean => job.conclusion === 'cancelled';

/** Level B's reason when a cancelled run hides whether the reproduction's test fails. */
export const CANCELLED_LINE = 'the reproduction run was cancelled';

/** Whether the side holds a cancelled job and no failed one: a run worth rerunning (the fix's push cancelled it). */
export const needsRerun = (side: CiSide): boolean => finished(side) && side.jobs.some(cancelled) && !side.jobs.some(failed);

/**
 * The lines of `log` without gh's prefix and without their colour sequences, the real ones or the `^[` text gh
 * prints in their place (#3636), the empty ones at the end dropped.
 */
function logLines(log: string): string[] {
  const lines = log
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => uncoloured(line.replace(GH_PREFIX, '')));
  while (lines.length > 0 && (lines.at(-1) ?? '').trim() === '') lines.pop();
  return lines;
}

/** The log lines around the first one naming `test` (the log's tail when none does), masked. */
function around(log: string, test: string): string[] {
  const lines = logLines(log);
  const at = lines.findIndex((line) => line.includes(test));
  const from = at === -1 ? Math.max(0, lines.length - TAIL) : Math.max(0, at - BEFORE);
  const to = at === -1 ? lines.length : at + AFTER + 1;
  return lines.slice(from, to).map((line) => maskSecrets(line));
}

/** One excerpt file: what the job was, the log lines, the run's link. */
function excerpt(pr: PrNumber, side: CiSide, job: CiJob, test: string): string {
  return `${[`#${pr} · ${short(side.sha)} · job ${job.name}`, ...around(job.log, test), `Run: ${job.url}`].join('\n')}\n`;
}

/**
 * The job that proves the red: failed on the reproduction commit, its runner reporting the named test
 * failed on its own (`./runners.ts`, PRD 3606); else why not. A failure before the assertion, then a log
 * no runner reads, come before the other reasons: each names what the log showed of the test. A cancelled
 * run comes before a skipped job: it hides whether the test fails, and a CI may skip a job on every pull
 * request (a deploy job), which would send the person to a condition that is not the cause (#3579).
 */
function redJob(side: CiSide, test: string): { job: CiJob } | { line: string } {
  const read = side.jobs.filter(failed).map((job) => ({ job, reading: readRed(logLines(job.log), test) }));
  const red = read.find(({ reading }) => reading.kind === 'red');
  if (red) return { job: red.job };
  for (const { reading } of read) {
    if (reading.kind === 'before') return { line: `the named test failed before its assertion on ${short(side.sha)}: ${reading.class}` };
  }
  const unread = read.find(({ reading }) => reading.kind === 'unknown');
  if (unread) return { line: `no known test runner in the failed log of ${unread.job.name}` };
  if (side.jobs.some(cancelled)) return { line: CANCELLED_LINE };
  const idle = side.jobs.find(skipped);
  if (idle) return { line: `job ${idle.name} skipped` };
  if (side.jobs.some(failed)) return { line: `no failed log names ${test}` };
  return { line: allGreen(side, test) };
}

/** The reading that says the most: the test passed, else it did not run, else the logs list no tests. */
const ORDER: readonly GreenReading[] = ['passed', 'did not run', 'unlisted'];

/** The line of a commit where every check passed (PRD 3606): whether the named test passed, did not run, or cannot be told. */
function allGreen(side: CiSide, test: string): string {
  const readings = side.jobs.filter((job) => job.conclusion === 'success').map((job) => readGreen(logLines(job.log), test));
  const reading = ORDER.find((candidate) => readings.includes(candidate)) ?? 'unlisted';
  if (reading === 'passed') return `the named test passed on ${short(side.sha)}`;
  if (reading === 'did not run') return `the named test did not run on ${short(side.sha)}`;
  return `every check passed on ${short(side.sha)}: the logs do not list the tests that passed`;
}

/** The same job on the fix commit when it passed; else why not. */
function greenJob(side: CiSide, name: string): { job: CiJob } | { line: string } {
  const job = side.jobs.find((candidate) => candidate.name === name && candidate.conclusion === 'success');
  if (job) return { job };
  const other = side.jobs.find((candidate) => candidate.name === name);
  if (!other) return { line: `job ${name} did not run on ${short(side.sha)}` };
  return { line: skipped(other) ? `job ${name} skipped` : `job ${name} did not pass on ${short(side.sha)}` };
}

/**
 * The proof of two finished sides: the two excerpts, or the one line saying why there is none.
 * `pr` is the pull request the runs belong to, named in each excerpt's first line.
 */
export function proveCi({ pr, test, reproduction, fix }: { pr: PrNumber; test: string; reproduction: CiSide; fix: CiSide }): CiProof {
  const red = redJob(reproduction, test);
  if ('line' in red) return { ok: false, line: red.line };
  const green = greenJob(fix, red.job.name);
  if ('line' in green) return { ok: false, line: green.line };
  return { ok: true, red: excerpt(pr, reproduction, red.job, test), green: excerpt(pr, fix, green.job, test) };
}

/**
 * The line `omni bug ci --once` prints when a side has not finished (PRD 3480): `waiting:` and the short
 * sha of each side not finished, or null when every side has.
 */
export function waitingLine(sides: readonly CiSide[]): string | null {
  const open = sides.filter((side) => !finished(side));
  return open.length === 0 ? null : `waiting: ${open.map((side) => short(side.sha)).join(' ')}`;
}

/** The red alone (`--fix none`): the excerpt of the reproduction commit's job, or the one line saying why there is none. */
export function proveRed({ pr, test, reproduction }: { pr: PrNumber; test: string; reproduction: CiSide }): { ok: true; red: string } | { ok: false; line: string } {
  const red = redJob(reproduction, test);
  return 'line' in red ? { ok: false, line: red.line } : { ok: true, red: excerpt(pr, reproduction, red.job, test) };
}

/**
 * The names of the jobs whose logs a side needs: the ones that failed (the red may be in them), or, when
 * none failed, the ones that passed (the named test may be listed in them, PRD 3606).
 */
export function logNames(side: CiSide): string[] {
  const names = side.jobs.filter(failed).map((job) => job.name);
  return names.length > 0 ? names : side.jobs.filter((job) => job.conclusion === 'success').map((job) => job.name);
}

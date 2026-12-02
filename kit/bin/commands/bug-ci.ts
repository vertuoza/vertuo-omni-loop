// `omni bug ci <n> --pr <pr> --reproduction <sha> --fix <sha> --test <name> --out <dir> [--wait <minutes>] [--once]`
// — level B of a bug fix's proof ladder (PRD 2578): the red and the green read from CI. It reads, through
// `gh` and nothing else (never an edit of a CI file, never a change of the pull request's draft state),
// the runs of the reproduction commit and of the fix commit, waits until both finished (`--wait`, 30
// minutes by default, polled every 30 seconds), then applies `../../lib/bug/ci.ts`. It writes `red.txt`
// and `green.txt` in `--out` — the log lines around the test, masked, and the run's link — which
// `omni bug film` turns into the GIF, and prints the folder's path. Otherwise it prints why on one line
// to stderr and exits 1: `job <name> skipped`, `no failed log names <test>`, `every check passed on
// <commit>`, `the runs did not finish within <wait>`, or `gh failed: <its last line>`. With `--once` it reads the runs once and, when a side has not finished, prints `waiting: <short sha>…` to
// stdout and exits 3 without sleeping; `--fix none` reads the reproduction's side alone and writes `red.txt` only
// (PRD 3480). Exit 2: a usage error.
import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { failedNames, proveCi, proveRed, waitingLine } from '../../lib/bug/ci.ts';
import type { CiJob, CiSide } from '../../lib/bug/ci.ts';
import { PrNumberSchema, type PrNumber } from '../../lib/ids.ts';
import { errorMessage, issueArg, parseArgs, positiveInt, println, usageError } from '../args.ts';
import type { Exec, FreeIo } from '../io.ts';

const USAGE = 'usage: omni bug ci <n> --pr <pr> --reproduction <sha> --fix <sha> --test <name> --out <dir> [--wait <minutes>] [--once]';
const DEFAULT_WAIT = 30;
const POLL_MS = 30_000;
const GH_ERROR = 'GhError';

const RunsSchema = z.array(z.object({ databaseId: z.number() }));
const JobsSchema = z.object({
  jobs: z.array(z.object({ databaseId: z.number(), name: z.string(), status: z.string(), conclusion: z.string().nullable(), url: z.string() })),
});

/** What a test injects: the clock and the sleep. */
type CiOptions = { sleep?: ((ms: number) => Promise<void>) | undefined; now?: (() => number) | undefined };

/** `fix` is null for `--fix none`: the reproduction's side alone. `once` reads the runs once and never waits (PRD 3480). */
type Ask = { pr: PrNumber; reproduction: string; fix: string | null; test: string; out: string; waitMinutes: number; once: boolean };

/** `--wait` as minutes: the default when absent, else a number, or a usage error. */
function minutes(value: string | undefined): number {
  if (value === undefined) return DEFAULT_WAIT;
  const count = Number(value);
  if (Number.isFinite(count) && count >= 0) return count;
  throw usageError(`omni bug ci: --wait ${value} is not a number of minutes.`);
}

/** The request in `args`, or a usage error. */
function askOf(args: string[]): Ask {
  const { positional, flags } = parseArgs('bug ci', args, { values: ['pr', 'reproduction', 'fix', 'test', 'out', 'wait'], booleans: ['once'] });
  if (positional.length !== 1) throw usageError(USAGE);
  issueArg('bug ci', '<n>', positional[0]);
  const pr = PrNumberSchema.parse(positiveInt('bug ci', '--pr', flags.pr));
  const { reproduction = '', fix = '', test = '', out = '' } = flags;
  if ([reproduction, fix, test, out].includes('')) throw usageError(`${USAGE} (--reproduction, --fix, --test and --out are needed)`);
  return { pr, reproduction, fix: fix === 'none' ? null : fix, test, out, waitMinutes: minutes(flags.wait), once: flags.once === true };
}

/** The last line gh wrote when it failed, from its error. */
function ghReason(error: unknown): string {
  const written: unknown = error instanceof Error && 'stderr' in error ? error.stderr : undefined;
  const text = typeof written === 'string' ? written : errorMessage(error);
  return text.trim().split('\n').at(-1)?.trim() || 'no output';
}

/** What `gh` printed for `args`, or the error `ci` prints as `gh failed: <its last line>`. */
function gh(exec: Exec, cwd: string, args: string[]): string {
  try {
    return exec('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw Object.assign(new Error(`gh failed: ${ghReason(error)}`), { name: GH_ERROR });
  }
}

/**
 * The full sha `sha` names in this checkout, or `sha` as given when git cannot name it (a commit not
 * fetched here). `gh run list --commit` matches a full sha only, so a short one found no run (#3052).
 */
function fullSha(exec: Exec, cwd: string, sha: string): string {
  try {
    return exec('git', ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || sha;
  } catch {
    return sha;
  }
}

type IdJob = CiJob & { id: number };

/** The jobs of every run of `sha`, without their logs. */
function jobsOf(exec: Exec, cwd: string, sha: string): IdJob[] {
  const runs = RunsSchema.parse(JSON.parse(gh(exec, cwd, ['run', 'list', '--commit', sha, '--json', 'databaseId', '--limit', '50'])));
  return runs.flatMap(({ databaseId }) =>
    JobsSchema.parse(JSON.parse(gh(exec, cwd, ['run', 'view', String(databaseId), '--json', 'jobs']))).jobs.map((job) => ({
      name: job.name,
      status: job.status,
      conclusion: job.conclusion ?? '',
      url: job.url,
      log: '',
      id: job.databaseId,
    })),
  );
}

/** `jobs` with the log of every one whose name is in `names`. */
function withLogs(exec: Exec, cwd: string, jobs: IdJob[], names: readonly string[]): CiJob[] {
  return jobs.map(({ id, ...job }) => (names.includes(job.name) ? { ...job, log: gh(exec, cwd, ['run', 'view', '--job', String(id), '--log']) } : job));
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Sides = { reproduction: IdJob[]; fix: IdJob[] | null };

/** The jobs of each side `ask` names, read once. */
function readSides(exec: Exec, cwd: string, ask: Ask): Sides {
  return { reproduction: jobsOf(exec, cwd, ask.reproduction), fix: ask.fix === null ? null : jobsOf(exec, cwd, ask.fix) };
}

/** The line naming each side not finished, or null when every side has. */
function waitingOf(ask: Ask, sides: Sides): string | null {
  const read: CiSide[] = [{ sha: ask.reproduction, jobs: sides.reproduction }];
  if (ask.fix !== null && sides.fix !== null) read.push({ sha: ask.fix, jobs: sides.fix });
  return waitingLine(read);
}

/** Every side `ask` names, once each has finished; else the line saying why not (`--once`: which side waits; else the wait ran out). */
async function finishedSides(exec: Exec, cwd: string, ask: Ask, { sleep = wait, now = Date.now }: CiOptions): Promise<Sides | string> {
  const deadline = now() + ask.waitMinutes * 60_000;
  for (;;) {
    const sides = readSides(exec, cwd, ask);
    const waiting = waitingOf(ask, sides);
    if (waiting === null) return sides;
    if (ask.once) return waiting;
    if (now() >= deadline) return `the runs did not finish within ${ask.waitMinutes} minutes`;
    await sleep(POLL_MS);
  }
}

/** The files of the proof (`red.txt`, and `green.txt` with a fix), or the one line saying why there is none. */
function proofFiles(exec: Exec, cwd: string, ask: Ask, sides: Sides): { files: Record<string, string> } | { line: string } {
  const names = failedNames({ sha: ask.reproduction, jobs: sides.reproduction });
  const reproduction: CiSide = { sha: ask.reproduction, jobs: withLogs(exec, cwd, sides.reproduction, names) };
  if (ask.fix === null || sides.fix === null) {
    const proof = proveRed({ pr: ask.pr, test: ask.test, reproduction });
    return proof.ok ? { files: { 'red.txt': proof.red } } : proof;
  }
  const fix: CiSide = { sha: ask.fix, jobs: withLogs(exec, cwd, sides.fix, names) };
  const proof = proveCi({ pr: ask.pr, test: ask.test, reproduction, fix });
  return proof.ok ? { files: { 'red.txt': proof.red, 'green.txt': proof.green } } : proof;
}

/** Reads the runs and writes the proof; the exit code. */
async function prove(ask: Ask, io: FreeIo & CiOptions): Promise<number> {
  const { cwd, stdout, stderr, exec } = io;
  const sides = await finishedSides(exec, cwd, ask, io);
  if (typeof sides === 'string') {
    // `--once` prints the park on stdout and exits 3; a wait that ran out is level B's reason on stderr.
    println(ask.once ? stdout : stderr, sides);
    return ask.once ? 3 : 1;
  }
  const proof = proofFiles(exec, cwd, ask, sides);
  if ('line' in proof) {
    println(stderr, proof.line);
    return 1;
  }
  const out = isAbsolute(ask.out) ? ask.out : join(cwd, ask.out);
  mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(proof.files)) writeFileSync(join(out, name), text);
  println(stdout, out);
  return 0;
}

/** Runs `omni bug ci`; the exit code. */
export async function ci(args: string[], io: FreeIo & CiOptions): Promise<number> {
  const { cwd, stderr, exec } = io;
  const given = askOf(args);
  const ask = { ...given, reproduction: fullSha(exec, cwd, given.reproduction), fix: given.fix === null ? null : fullSha(exec, cwd, given.fix) };
  try {
    return await prove(ask, io);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      println(stderr, 'gh failed: its answer was not the JSON asked for');
      return 1;
    }
    if (error instanceof Error && error.name === GH_ERROR) {
      println(stderr, error.message);
      return 1;
    }
    throw error;
  }
}

// The worker (PRD 2676 s1, spec "The worker"): `runDue` claims the jobs due, one at a time, for a time budget
// of 240 seconds, runs each through the handler of its kind and records how its try ended:
//
//   the job                                        the outcome
//   finished                                       done
//   nothing to do                                  skipped, with why
//   threw, tries left                              retry, waiting 1, then 5, then 30 minutes, then 2 hours
//   threw on its last try (its own, 5 by default)  failed, with the error
//   read more than a snapshot may hold             failed at once: the same commit is as large on every try
//   GitHub's budget for the installation is low    waiting, 15 minutes later, its try given back
//   asked to run again later (PRD omni-loop-3 s1)  later, at its date, with the progress its next run reads, its
//                                                  try given back; the ledger fails its 21st
//
// An error is kept as its first line, cut to 500 characters, as today's knowledge pack logs it (L-GDPR-2): never a
// stack, never a token a later line might hold. A kind with no handler here (a deploy landed between two tries)
// is an error like any other. A job may run twice and must be harmless if it does: a claim that runs out while
// the job runs is claimed again by the next worker, whose finish is the one kept (`stale` for this one).
//
// A claim the database refuses is thrown to the caller; a finish it refuses is logged and the run goes on: the
// claim runs out and the job is due again.
//
// A kind may have a failure hook (PRD 2688 s1, spec "Failure, never stuck"): it runs once, when the last try
// threw (or one over the snapshot's bound) and the ledger kept the job `failed`, never on a finish refused,
// overtaken (`stale`) or queued again by a refresh that came while it ran. A hook that throws is logged, and the run goes on.
//
// A run lives inside a function the host stops at its own time (bug #2756): `endsAt` says when. It claims no job
// once less than 20 seconds of the function are left, and a job still running 5 seconds before the end is given
// back, `waiting` a minute with its try kept, so the finish lands before the function is stopped and the job is
// never lost to a claim that runs out. A job given back is run whole again, or from its saved steps: the handler
// left behind is never awaited, and its later saves are refused as `stale`.
//
// A handler is given the job's saved steps (PRD omni-loop-4 s1, ../saved-step.ts `jobSteps`): a step that
// finished on an earlier try, or an earlier run, gives its saved value back without running; any other is
// saved once it ends, and the worker renews the job's claim, for its lease, after each saved step and every
// minute while a step runs. A ledger without saved steps (a test's) gives each run steps of its own.
import { GithubDeferred, GithubPaused } from '@omni/github';
import { noteTo } from '../run-log/run-log.ts';
import { jobSteps, memorySteps, type StepRun } from '../saved-step.ts';
import { SnapshotBoundError } from '../snapshot/snapshot.ts';
import type { ClaimedJob, FinishAnswer, JobFields, JobLedger, JobOutcome } from './ledger.ts';

/** How long a run claims jobs for. */
export const TIME_BUDGET_MS = 240_000;
/** How long a claim holds a job: past it, the try is lost and the job due again. */
export const LEASE_SECONDS = 300;
/** How much of its function a run keeps for a job's finish: a job still running then is given back. */
export const FINISH_MARGIN_MS = 5_000;
/** How much of its function must be left for a run to claim a job. */
export const CLAIM_LEFT_MS = 20_000;
/** Why a job still running near its function's end was given back. */
export const CUT_SHORT = 'its run was cut short: the function running it was about to stop, so its try was given back';
/** A job's tries when it carries none: the 5th that throws is failed. */
const MAX_TRIES = 5;
/** The wait after the 1st, 2nd, 3rd and 4th try that threw. */
const RETRY_MINUTES = Object.freeze([1, 5, 30, 120]);
/** The wait when GitHub's budget is low. */
const WAIT_MINUTES = 15;
/** The wait of a job given back because its function was about to stop. */
const CUT_SHORT_WAIT_MINUTES = 1;

const MINUTE = 60_000;
const MAX_REASON = 500;

/**
 * How a handler says the job ended: done; nothing to do and why; or run me again at `at`, reading `progress`
 * (`job.progress` on that run: its own counters, small, never a token nor a person's words). Anything else it
 * throws.
 */
export type JobResult = { outcome: 'done' } | { outcome: 'skipped'; reason: string } | { outcome: 'later'; at: Date; progress: JobFields };
/** What the worker gives a handler beside its job: the job's saved steps, for `savedStep`. */
export type JobRun = { step: StepRun };
/** Runs a job. The worker always gives it its run; a test calling it directly may not. */
export type JobHandler = (job: ClaimedJob, run?: JobRun) => Promise<JobResult>;
/** What a kind does once its job ended failed: the job, and the error's first line as the ledger kept it. */
export type FailureHook = (job: ClaimedJob, reason: string) => Promise<void>;

/** What one run did: the jobs it ran, by how they ended; `stale` counts the finishes a newer claim overtook. */
export type RunSummary = { ran: number; stale: number } & Record<JobOutcome, number>;

type Settled = { outcome: JobOutcome; reason: string | null; retryAt: string | null; progress?: JobFields };

/** Why the ledger failed a job that asked to run later once too often (background_job_finish()). */
const TOO_MANY_LATERS = 'it asked to run later more than 20 times';

/**
 * Runs the jobs due until none is or the time budget is spent; what it did. `handlers` maps a kind to the
 * handler that runs its jobs, `failures` a kind to the hook run once its job ended failed.
 */
export async function runDue({
  ledger,
  handlers,
  failures = {},
  clock = Date.now,
  budgetMs = TIME_BUDGET_MS,
  leaseSeconds = LEASE_SECONDS,
  endsAt = Number.POSITIVE_INFINITY,
  log = noteTo('jobs'),
}: {
  ledger: JobLedger;
  handlers: Readonly<Partial<Record<string, JobHandler>>>;
  failures?: Readonly<Partial<Record<string, FailureHook>>>;
  clock?: () => number;
  budgetMs?: number;
  leaseSeconds?: number;
  /** When the function running this run is stopped, in ms since the epoch; none: it is never stopped (a test's). */
  endsAt?: number;
  log?: (line: string) => void;
}): Promise<RunSummary> {
  const summary: RunSummary = { ran: 0, done: 0, skipped: 0, retry: 0, waiting: 0, later: 0, failed: 0, stale: 0 };
  const run: RunOf = { ledger, handlers, failures, clock, leaseSeconds, endsAt, log, summary };
  const start = clock();
  while (clock() - start < budgetMs && endsAt - clock() >= CLAIM_LEFT_MS) {
    const [job] = await ledger.claim({ limit: 1, leaseSeconds });
    if (!job) break;
    if ((await runOne(job, run)) === 'cut short') break;
  }
  return summary;
}

/** What a run runs each job with, and the summary it counts it in. */
type RunOf = {
  ledger: JobLedger;
  handlers: Readonly<Partial<Record<string, JobHandler>>>;
  failures: Readonly<Partial<Record<string, FailureHook>>>;
  clock: () => number;
  leaseSeconds: number;
  endsAt: number;
  log: (line: string) => void;
  summary: RunSummary;
};

/** Runs one claimed job and records how its try ended; `cut short` when its function was about to stop first. */
async function runOne(job: ClaimedJob, { ledger, handlers, failures, clock, leaseSeconds, endsAt, log, summary }: RunOf): Promise<'ran' | 'cut short'> {
  const settling = settle(job, handlers[job.kind], { step: stepsOf(ledger, job, leaseSeconds, log) }, clock);
  const settled = (await within(settling, endsAt - FINISH_MARGIN_MS - clock())) ?? cutShort(clock);
  summary.ran += 1;
  const kept = await keep(ledger, job, settled, log);
  // A `later` the ledger failed (its 21st) counts, and is hooked, as the failure it became.
  const ended = settled.outcome === 'later' && kept === 'failed' ? { ...settled, outcome: 'failed' as const, reason: TOO_MANY_LATERS } : settled;
  if (kept === 'stale') summary.stale += 1;
  else if (kept !== null) summary[ended.outcome] += 1;
  if (ended !== settled) log(`job ${job.kind} ${job.key}: failed: ${TOO_MANY_LATERS}`);
  if (kept === 'failed') await failed(job, ended.reason, failures[job.kind], log);
  return settled.reason === CUT_SHORT ? 'cut short' : 'ran';
}

/** A job given back because its function was about to stop: waiting a minute, its try kept. */
const cutShort = (clock: () => number): Settled => ({ outcome: 'waiting', reason: CUT_SHORT, retryAt: later(clock, CUT_SHORT_WAIT_MINUTES) });

/** What `settling` settles to, or null when it has not within `ms` (none left: at once; unbounded: always awaited). */
async function within(settling: Promise<Settled>, ms: number): Promise<Settled | null> {
  if (ms === Number.POSITIVE_INFINITY) return settling;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cut = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
    }, Math.max(0, ms));
  });
  try {
    return await Promise.race([settling, cut]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs the kind's failure hook, if it has one; a hook that throws is logged. */
async function failed(job: ClaimedJob, reason: string | null, hook: FailureHook | undefined, log: (line: string) => void): Promise<void> {
  if (!hook) return;
  try {
    await hook(job, reason ?? 'it failed on its last try');
  } catch (error) {
    log(`job ${job.kind} ${job.key}: its failure hook threw: ${firstLine(error instanceof Error ? error.message : String(error))}`);
  }
}

/** The saved steps of the job: on the ledger, renewing its claim for `leaseSeconds`; else for this run only. */
function stepsOf(ledger: JobLedger, job: ClaimedJob, leaseSeconds: number, log: (line: string) => void): StepRun {
  const { save, stepsOf: read, renew } = ledger;
  if (!save || !read || !renew) return memorySteps();
  return jobSteps({ ledger: { save, stepsOf: read, renew }, job: { id: job.id, claim: job.claim }, leaseSeconds, log });
}

/** Runs the job and reads how its try ended. */
async function settle(job: ClaimedJob, handler: JobHandler | undefined, run: JobRun, clock: () => number): Promise<Settled> {
  try {
    if (!handler) throw new Error(`no handler runs jobs of kind ${job.kind} here`);
    return settledOf(await handler(job, run));
  } catch (error) {
    const reason = firstLine(error instanceof Error ? error.message : String(error));
    const budget = budgetRefusal(error);
    if (budget) return { outcome: 'waiting', reason: firstLine(budget.message), retryAt: later(clock, WAIT_MINUTES) };
    const wait = RETRY_MINUTES[job.tries - 1];
    if (error instanceof SnapshotBoundError || job.tries >= (job.maxTries ?? MAX_TRIES) || wait === undefined) return { outcome: 'failed', reason, retryAt: null };
    return { outcome: 'retry', reason, retryAt: later(clock, wait) };
  }
}

/** How a try that returned ended. */
function settledOf(result: JobResult): Settled {
  if (result.outcome === 'done') return { outcome: 'done', reason: null, retryAt: null };
  if (result.outcome === 'later') return { outcome: 'later', reason: null, retryAt: result.at.toISOString(), progress: result.progress };
  return { outcome: 'skipped', reason: firstLine(result.reason), retryAt: null };
}

/** Records the try; the ledger's answer, or null when it refused (logged). */
async function keep(ledger: JobLedger, job: ClaimedJob, settled: Settled, log: (line: string) => void): Promise<FinishAnswer | null> {
  const name = `job ${job.kind} ${job.key}`;
  let answer: FinishAnswer;
  try {
    answer = await ledger.finish({ id: job.id, claim: job.claim, ...settled });
  } catch (error) {
    log(`${name}: its ${settled.outcome} was not kept: ${firstLine(error instanceof Error ? error.message : String(error))}`);
    return null;
  }
  if (answer === 'stale') log(`${name}: its claim was taken over, so its ${settled.outcome} was not kept`);
  else if (settled.outcome === 'skipped') log(`${name}: skipped: ${settled.reason ?? ''}`);
  else if (settled.outcome !== 'done' && settled.outcome !== 'later') log(`${name}: ${settled.outcome} on try ${String(job.tries)}: ${settled.reason ?? ''}`);
  return answer;
}

/** The budget's refusal behind `error`, however deep Octokit wrapped it; null when there is none. */
function budgetRefusal(error: unknown): GithubDeferred | GithubPaused | null {
  for (let cause = error, depth = 0; cause instanceof Error && depth < 4; cause = cause.cause, depth += 1) {
    if (cause instanceof GithubDeferred || cause instanceof GithubPaused) return cause;
  }
  return null;
}

/** A message as kept: its first line with words, trimmed, cut to 500 characters. */
function firstLine(message: string): string {
  const line = message.split('\n').map((one) => one.trim()).find((one) => one.length > 0);
  return line ? line.slice(0, MAX_REASON) : 'it threw with no message';
}

const later = (clock: () => number, minutes: number) => new Date(clock() + minutes * MINUTE).toISOString();

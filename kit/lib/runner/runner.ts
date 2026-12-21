// `omni runner`'s loop (PRD 1830, "omni runner"): register with the Omni app, keep one `next` open per
// free slot, and run each job it hands over — in a worktree `~/wt/<repo>-job-<id>` on its own branch
// `agent/job-<id>`, in a tmux session `job-<id>`, logged to `~/logs/job-<id>.log` — sending its log
// tail every few seconds until it ends, is cancelled or runs past the timeout. Then the worktree goes,
// the branch too unless it was pushed, and `git worktree prune` runs in the checkout (PRD 1911).
//
// Once registered, it samples its machine every 15 s and sends the sample to the app (PRD 2102,
// `health.ts`). A report the app refuses or never answers within 20 s prints one line, and nothing else
// changes: the runner keeps taking and running jobs.
//
// Tokens (PRD 2102, `tokens.ts`): each health report carries the machine's tokens of the last 5 h and
// of today, and each job's report the tokens of its worktree and every folder below it, counted from
// Claude's transcripts. A job report carries them only once the health route has answered 2xx (an
// older app's strict job contract would refuse them), and a job report the app refuses for them is
// sent again without, and the runner stops sending them. A count that cannot be read is left out.
//
// A sample under pressure (memory, disk or load past the runner's limits) pauses the runner: it prints
// `paused: <reason>` and its free slots open no new `next`. A slot already waiting on `next` keeps its
// hold and runs the job it gets, and a running job is never touched. Two quiet samples in a row resume
// it: it prints `resumed` and the free slots open their `next` again. Each report carries the reason
// (`paused`, `null` when running) and the limits. The pause is decided here, whatever the app answers.
//
// A sweep (`sweep.ts`) runs once the runner has registered, then every hour while it runs: it removes
// the worktrees, unpushed branches and old logs (`--keep-logs` days) of jobs no slot holds.
//
// A runner that runs from a clone of the kit (`kit-checkout.ts`, bug #3620) runs each job on the Omni plugin
// of the omni its repository pins, and, when told to exit for an update, looks at each sweep whether
// `origin/main` carries a newer release: then it drains, taking no more jobs while its running jobs end and
// its health reports go on, and exits with `UPDATE_EXIT`, for its supervisor to pull, install and start it
// again. It never pulls its own code.
//
// Nothing is removed before it is saved (PRD 2809, s2, `checkpoint.ts`): at a job's end, and before the sweep
// removes a stranded folder, the work its worktrees hold that origin lacks goes into one git bundle beside the
// folder, and the folder is kept for it, 7 days at most and within `--keep-budget` (5 GB unless given), the
// oldest kept folder removed first. With no such work the folder goes as before.
//
// A save leaves the runner (PRD 2809, s4, s5): once made, it is sent to the app (`sendSave`), its bundle to the private
// bucket and its manifest recorded, or recorded kept on this runner when the bundle cannot leave; each sweep sends again
// the kept saves that never reached the app. A resume's claim carries its chain's saves (`resume.ts`): before its session
// starts they are fetched into the checkout as `omni-checkpoint/<branch>`, the note `~/logs/job-<id>.resume.md` says what
// came back and what stayed behind, and the session's prompt, after the job's line, points at it. Every claimed job keeps
// its chain beside its log (`job-<id>.chain.json`). A job the app refused a report of as lost, whose skill resumes, under its
// third attempt, releases no claim at its end, nor at the sweep that finds it stranded: its resume takes them over. Any
// other job of a chain releases the claims of the chain's earlier jobs with its own. The sweep also
// updates the Omni plugin, and before each job the runner brings the plugin up to the omni the job's
// repository pins, or fails the job with the reason before Claude starts (`plugin.ts`, PRD 2100).
//
// Each report also carries the log's lines after the job's cursor (PRD 1904, "Only the new lines are
// sent"): the cursor is the last line the app accepted, and moves only when it answers, so a report
// that fails sends the same lines again. One report carries at most 2,000 lines and 256 KB; the rest
// waits for the next tick, and once the job ends `finish()` sends every line left before its status.
//
// The app unreachable: every call is tried again after 5 s, doubling up to 60 s, and the running jobs
// keep going. The sign-in refused: the runner stops taking jobs and ends on one line. Stopped
// (Ctrl-C): it stops taking jobs and waits for the running ones.
//
// Each job's session gets `OMNI_JOB`, `OMNI_RUNNER` and `OMNI_UNATTENDED` (PRD 2175), so a claim it
// makes names its job. Once a job ends, done, failed, timed out or cancelled, the runner releases the
// claims it still holds (`release.ts`), and the job's last report carries `released` and
// `releaseError`. A job no slot holds whose worktree the sweep finds was marked lost by the app: its
// claims are released too, reason `runner lost`, and a report carrying only what was released follows
// when there is something to say. An app that refuses those two fields gets the report again without
// them.
//
// A repository's own skill (PRD 2313): a job carries the skills its repository's owner allowed, read when
// it was claimed, and its line is checked against them before anything is made. Once its worktree is cut
// from `origin/<default branch>`, the skill's `.claude/skills/<name>/SKILL.md` must be there, or the job
// fails `refused: /<name> is not on <default branch>` before Claude starts. Such a job has no outcome: it
// ends done or failed from its exit code alone.
//
// A job as a GitHub App (PRD 2433): a runner given `githubToken`, the command that prints a job's token,
// registers with `githubApp: true`. A job whose claim carries `github` starts as that app (`github-app.ts`):
// its identity, git over HTTPS, a `gh` first on its `PATH` and a `gh` sign-in of its own (`GH_CONFIG_DIR`,
// bug 2914), with the token in `~/logs/job-<id>.github` (`github-token.ts`) and in no variable. Every line, log
// tail and report the runner sends reads `***` for every token the job had, and the file goes once the job is
// reported. A job whose app cannot be set up ends
// `failed`, `github app: <why>`, before its session starts: it never runs as a person. A job with no `github` (PRD 2573)
// ends `failed`, `github app: the job came without its App`, before its session starts, whatever the server sent.
//
// Its token lasts an hour (PRD 2433, s3): at every look at the running job the runner keeps it current
// (`github-refresh.ts`), asking the app for a fresh one with less than 5 minutes left and again every minute
// while that fails. A job whose token expires with no fresh one is stopped and ends `failed`,
// `github app: <why>`. Its claims are released with the job's token too, and with no token a job that ran as an
// app is released by no one: never as the machine's account.
//
// A job's parts (PRD 2537, s3): its process keeps one part per account it ran on in `~/logs/job-<id>.parts.json`
// (`turnover.ts`), and every report carries them. An app that refuses a report for them gets it again without,
// and no later report carries any. A job its turnover gave up on (no account left) fails with turnover's reason
// in place of its exit code. A job may turn over to any account of the file, so every account's secret is
// masked in what it sends.
//
// The Supervisor's seat (PRD omni-loop-34, s4, `supervisor.ts`): once registered, and before any slot opens its `next`,
// the runner asks the app whether its workspace placed the seat on it, then again every minute. While it holds the seat,
// the runner runs the seat's loop beside its slots and its last slot opens no `next`, so it runs one job fewer (a job
// that slot already holds runs to its end). The seat thinks with Claude Code on the first Claude account of the runner
// that is not out, never on a job's. An app without the Supervisor's routes holds no seat here: every slot takes jobs.
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExecText } from '../context.ts';
import type { IssueNumber, PrdNumber } from '../ids.ts';
import { runnerJobVariables, runnerSenderVariables } from '../env/read.ts';
import { runningBundle } from '../init/bundle.ts';
import { RunnerRefused, RunnerUnreachable } from './api.ts';
import type { AccountReport, HealthLimits, HealthReport, JobUpdate, RunnerApi, RunnerJob, Updated } from './api.ts';
import { accountsReport, DEFAULT_LIMITS, machineReads, nextPause, noTokensPause, pressure, sample } from './health.ts';
import { DESIGN_RECHECK_MS, designHolds, designReady, designReads, designWired, heldBack, newDesignGate } from './design-ready.ts';
import type { DesignGate, DesignHold, DesignReads } from './design-ready.ts';
import type { CpuTimes, MachineReads, PauseState } from './health.ts';
import type { MergedCount } from './follow.ts';
import { githubJobEnv, installGhShim } from './github-app.ts';
import { keepGithubToken } from './github-refresh.ts';
import type { RefreshOptions } from './github-refresh.ts';
import { accountBook, accountsStateFile, agentAccountOf, chooseAccount, FALLBACK_ACCOUNT, DEFAULT_HANDOFF, readSecret } from './accounts.ts';
import type { AccountBook, Accounts } from './accounts.ts';
import { agentNamed } from './agents/index.ts';
import { forgetGithubToken, githubCliDir, githubTokenFile, jobTokens, maskTokens, readGithubToken, saveGithubToken } from './github-token.ts';
import { checkRunnerLine, missionRefusal } from './line.ts';
import { tokenSource } from './tokens.ts';
import type { TokenSource } from './tokens.ts';
import { bugFixReading, fixIssueOf, fixOutcome, handOffPrd, lastPullRequest, linesAfter, logTail, reportBatch, runOutcome, ultraOutcome } from './log.ts';
import type { BugFixReading, HandOffSkill, RunOutcome } from './log.ts';
import { pluginKeeper } from './plugin.ts';
import type { PluginKeeper } from './plugin.ts';
import { newerRelease, pinnedPlugin } from './kit-checkout.ts';
import type { NewerRelease } from './kit-checkout.ts';
import { handoffPath, partsPath, readParts } from './turnover.ts';
import type { JobLimit } from './turnover.ts';
import { MAX_RELEASE_ERROR, MAX_RELEASED, notReleased } from './release.ts';
import type { Released, Releaser } from './release.ts';
import { KEEP_BUDGET_GB, saveJob, savedLine, savesIn, sendSave } from './checkpoint.ts';
import type { Author, LocalSave, Sent } from './checkpoint.ts';
import { CHECKPOINT_BYTES_MAX } from './checkpoint.manifest.ts';
import { handFleetMessages } from './fleet-messages.ts';
import { chainCarriesOn, chainOf, keepChain, lostWords, readChain, restoreSaves, resumedLine, resumeNote, resumeNotePath, resumePointer } from './resume.ts';
import type { Chain } from './resume.ts';
import { dropJobBranch, forgottenLine, keepWithin, pruneWorktrees, strandedJobs, sweep, sweptLine } from './sweep.ts';
import { keepSeat, seatHere } from './supervisor.ts';
import { claudeThinker } from './supervisor-think.ts';
import type { Think } from './supervisor-think.ts';
import type { Terminal } from './terminal.ts';

/** Where the runner prints: `process.stdout`, or a test's buffer. */
export type Out = { write(text: string): unknown };

/** How long the runner waits between two looks at a running job. */
const TICK_MS = 5000;
/** The first wait after the app did not answer, doubled each time up to 60 s. */
const BACKOFF = { firstMs: 5000, maxMs: 60_000 };
/** How many times a job's last status is sent before the runner gives up on it. */
const FINAL_TRIES = 8;
/** How long the runner waits between two health samples (PRD 2102). */
const HEALTH_EVERY_MS = 15_000;
/** How long the runner waits between two sweeps. */
const SWEEP_MS = 60 * 60 * 1000;
/** How many days a stopped job's logs are kept, unless `--keep-logs` says otherwise. */
export const KEEP_LOGS_DAYS = 14;
const GB = 1024 ** 3;

/** Waits `ms`, or less when `signal` aborts. */
const sleepFor = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    if (signal?.aborted) done();
  });

export type RunnerOptions = {
  name: string;
  slots: number;
  timeoutMs: number;
  version: string | null;
  /** The checkouts the runner holds, by `owner/name`. */
  checkouts: ReadonlyMap<string, string>;
  api: RunnerApi;
  terminal: Terminal;
  exec: ExecText;
  /** Where `wt/` and `logs/` live: the person's home. */
  home: string;
  /** The command that runs a job inside its session, before its own flags. */
  wrapper: readonly string[];
  /** The variables every job's session gets, beside the sender's. */
  env: Readonly<Record<string, string>>;
  print(line: string): void;
  /** Aborted to stop the runner: it takes no more jobs and waits for the running ones. */
  stop: AbortSignal;
  now?: (() => number) | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  tickMs?: number | undefined;
  backoff?: { firstMs: number; maxMs: number } | undefined;
  /** How many days a stopped job's logs are kept: `KEEP_LOGS_DAYS` unless given. */
  keepLogsDays?: number | undefined;
  /** The disk the kept saves may take, in bytes (PRD 2809, s2): `KEEP_BUDGET_GB` unless given. */
  keepBudgetBytes?: number | undefined;
  /** The machine's reads the health samples are taken from: the real machine unless given. */
  machine?: MachineReads | undefined;
  /** The limits the runner pauses at: `DEFAULT_LIMITS` unless given. */
  limits?: HealthLimits | undefined;
  /** Where the token counts are read from: Claude's transcripts under the home, unless given. */
  tokens?: TokenSource | undefined;
  /** Releases the claims of a job that ended (PRD 2175): none are released unless given. */
  release?: Releaser | undefined;
  /**
   * The command that prints a job's GitHub App token (`omni runner github-token`), before its own flags (PRD 2433).
   * A runner given one registers as able to run a job as an app; without one a job that carries an app fails.
   */
  githubToken?: readonly string[] | undefined;
  /** The Omni page, kept in each app job's token file for `omni runner github-token` to ask a fresh token of (PRD 2433, s3). */
  askUrl?: string | undefined;
  /** The PRD's slices merged of all, read in the job's worktree when a job ended `stopped` (PRD 2375): never read unless given. */
  slices?: ((prd: PrdNumber, cwd: string) => Promise<MergedCount>) | undefined;
  /**
   * `omni bug <issue>` run in the job's worktree when a `/omni:bug-fix` job ended `pr-opened`: `ok`, or the `not ok`
   * lines it printed; `null` when it could not run. Never run unless given.
   */
  bugCheck?: ((issue: IssueNumber, cwd: string) => Promise<BugCheck>) | undefined;
  /** The accounts file's accounts (PRD 2537): the one fallback account (no file) unless given. */
  accounts?: Accounts | undefined;
  /** The states of the accounts, kept across restarts: `accounts-state.json` under the home unless given. */
  accountBook?: AccountBook | undefined;
  /** How the Supervisor's seat thinks (PRD omni-loop-34): Claude Code on the runner's first ready Claude account unless given. */
  seatThink?: Think | undefined;
  /** How often a runner with no seat asks whether one was placed on it: every minute unless given. */
  seatPollMs?: number | undefined;
  /** How often the seat takes a routine look: every 2 minutes unless given. */
  seatLookMs?: number | undefined;
  /** The design gate's reads (PRD omni-loop-38): the config at origin after a fetch and `omni design doctor --fleet --json`, unless given. */
  design?: DesignReads | undefined;
  /** The clone of the kit the runner runs from (bug #3620): `null` or none for a runner that runs from no clone. */
  kit?: string | null | undefined;
  /** Whether a newer release on the kit's `origin/main` drains the runner, then exits it with `UPDATE_EXIT`. */
  exitForUpdate?: boolean | undefined;
  /** Whether the kit's `origin/main` carries a newer release (`kit-checkout.ts`), unless given. */
  newerRelease?: (() => NewerRelease) | undefined;
};

/** One runner's state while it runs: its options with their defaults, and whether it was refused. */
type Loop = RunnerOptions & {
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  tickMs: number;
  firstMs: number;
  maxMs: number;
  /** Aborted once the runner is stopped or refused, or has drained for an update: everything ends. */
  halt: AbortSignal;
  /** Aborted once the runner halts or drains: the free slots take no more jobs. */
  taking: AbortSignal;
  /** The release the runner drains for, once it does (bug #3620). */
  update: string | null;
  drain(version: string): void;
  /** Ends what still runs once every slot has drained. */
  drained(): void;
  /** The last reason an update was held back, printed once. */
  held: string | null;
  refuse(error: RunnerRefused): void;
  refused(): string | null;
  running: number;
  /** The ids of the jobs a slot holds: the sweep leaves everything of theirs alone. */
  jobs: Set<string>;
  /** The running jobs the app refused a report of as lost (PRD 2809): resumed elsewhere, so their chain keeps their claims. */
  lost: Set<string>;
  /** The Omni plugin's care: the check before each job, and the update of the sweep. */
  plugin: PluginKeeper;
  limits: HealthLimits;
  /** Whether the machine is under pressure, and why: free slots open no `next` while it is. */
  pause: PauseState;
  /** The free slots waiting for the pause to end, woken on resume or once the runner halts. */
  waiting: Set<() => void>;
  /** The token counts' source. */
  counts: TokenSource;
  /** Whether job reports may carry tokens: once the health route answered 2xx, until an app refuses them. */
  tokensOk: boolean;
  /** Whether an app refused a report for its tokens: none is sent after. */
  tokensOff: boolean;
  /** Why every account is out (PRD 2537): `no tokens left until 18:00`, `null` while one is not. Free slots open no `next` while it holds. */
  noTokens: string | null;
  /** Whether this runner holds the Supervisor's seat (PRD omni-loop-34): its last slot opens no `next` while it does. */
  seated: boolean;
  /** Whether an app refused a health report for its accounts: none is sent after. */
  accountsOff: boolean;
  /** Whether an app refused a report for a job's parts (PRD 2537): none is sent after. */
  partsOff: boolean;
  /** The runner's accounts and their states. */
  accounts: Accounts;
  book: AccountBook;
  /** The account each running job started on, and the secret values its run holds, masked in everything sent. */
  chosen: Map<string, string>;
  secrets: Map<string, string[]>;
  /** The design gate (PRD omni-loop-38): the repositories wired to a design system, their doctors' verdicts and the ones running. */
  gate: DesignGate;
  /** Its reads. */
  designReads: DesignReads;
  /** The gate's pass in flight, `null` between two; and when the last one started. */
  designPass: Promise<void> | null;
  designAt: number | null;
  /** The repositories the app holds back for this runner: those of its last health report it answered 2xx. */
  designAcked: ReadonlySet<string>;
  /** Whether an app refused a health report for its design holds: none is sent after, and only the job's own check holds a repository back. */
  designOff: boolean;
  /** Ends the reporter's wait at once, so the holds a pass changed go out now rather than 15 s later. */
  nudge: AbortController;
};

/** A job's live lines: its log, and how many of its lines the app has accepted. */
type Live = { log: string; cursor: number };

/** `update` with the next lines of `live` after its cursor, when there are any. */
function withLines(update: JobUpdate, live: Live, lines: readonly string[]): JobUpdate {
  return lines.length === 0 ? update : { ...update, from: live.cursor + 1, lines: [...lines] };
}

/** Where a job runs and what it writes, and the repository's own skill it runs (`null` for a fixed skill). */
type Place = { checkout: string; worktree: string; session: string; line: string; log: string; exit: string; skill: string | null };

const QUIET: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };

const readText = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

/**
 * The exit code a job wrote, as text, or `null` while its exit file is missing or still empty (bug 3546): writing it
 * creates the file empty before the code goes in, and a look between the two must wait for the next one.
 */
const writtenExit = (path: string): string | null => {
  const text = readText(path);
  return text.trim() === '' ? null : text;
};

/** A job's log as the runner sends it (PRD 2433): every GitHub token the job had, past ones too, reads `***`, before any line is cut or counted. */
const readLog = (loop: Loop, job: string, path: string): string => maskTokens(readText(path), maskedOf(loop, job));

/** Everything that must never leave this machine in what a job sends: its GitHub tokens and its account's secret. */
const maskedOf = (loop: Loop, job: string): string[] => [...jobTokens(loop.home, job), ...(loop.secrets.get(job) ?? [])];

/** The accounts and their book: the options', else the one fallback account and the book kept under the home. */
function accountsOf({ accounts, accountBook: book, home, now }: RunnerOptions): { accounts: Accounts; book: AccountBook } {
  return {
    accounts: accounts ?? { file: false, accounts: [FALLBACK_ACCOUNT], handoff: DEFAULT_HANDOFF },
    book: book ?? accountBook({ file: accountsStateFile(home), now }),
  };
}

/** Where the plugins of each pinned omni are kept, outside every worktree (bug #3620). */
const pluginCache = (home: string): string => join(home, '.cache', 'omni', 'plugins');

/** The plugin keeper: with a clone of the kit, each job runs the plugin of the omni its repository pins. */
function keeperOf(options: RunnerOptions): PluginKeeper {
  const { exec, kit, home } = options;
  const pluginOf = kit === null || kit === undefined ? null : (version: string) => pinnedPlugin({ exec, kit, cache: pluginCache(home), version });
  return pluginKeeper({ exec, running: { version: options.version }, bundle: runningBundle(), print: (line) => { options.print(line); }, pluginOf });
}

function loopOf(options: RunnerOptions): Loop {
  const refusal = new AbortController();
  const draining = new AbortController();
  const drained = new AbortController();
  let refused: string | null = null;
  const { firstMs, maxMs } = options.backoff ?? BACKOFF;
  const halt = AbortSignal.any([options.stop, refusal.signal, drained.signal]);
  const loop: Loop = {
    ...options,
    now: options.now ?? Date.now,
    sleep: options.sleep ?? sleepFor,
    tickMs: options.tickMs ?? TICK_MS,
    firstMs,
    maxMs,
    halt,
    taking: AbortSignal.any([halt, draining.signal]),
    update: null,
    drain(version) {
      loop.update ??= version;
      draining.abort();
      wake(loop);
    },
    held: null,
    drained: () => {
      drained.abort();
    },
    refuse(error) {
      refused ??= error.message;
      refusal.abort();
    },
    refused: () => refused,
    running: 0,
    jobs: new Set(),
    lost: new Set(),
    plugin: keeperOf(options),
    limits: options.limits ?? DEFAULT_LIMITS,
    pause: { reason: null, quiet: 0 },
    waiting: new Set(),
    noTokens: null,
    seated: false,
    accountsOff: false,
    counts: options.tokens ?? tokenSource({ projects: join(options.home, '.claude', 'projects'), now: options.now ?? Date.now }),
    tokensOk: false,
    tokensOff: false,
    partsOff: false,
    ...accountsOf(options),
    chosen: new Map(),
    secrets: new Map(),
    gate: newDesignGate(),
    designReads: options.design ?? designReads(options.exec, omniOf(options.wrapper)),
    designPass: null,
    designAt: null,
    designAcked: new Set(),
    designOff: false,
    nudge: new AbortController(),
  };
  return loop;
}

/** Wakes every free slot waiting for the pause to end. */
function wake(loop: Loop): void {
  for (const resume of loop.waiting) resume();
  loop.waiting.clear();
}

/**
 * Whether a free slot waits for the app to hold back what the design gate holds back (PRD omni-loop-38): a repository whose
 * doctor runs or is red, which no health report the app answered carries yet. Never once the app refused the holds.
 */
function designWaits(loop: Loop): boolean {
  return !loop.designOff && designHolds(loop.gate).some((hold) => !loop.designAcked.has(hold.repo));
}

/** Waits while the runner is paused, and the seat's slot while the seat is here: whether a free slot may open its `next`, `false` once the runner halts or drains. */
async function unpaused(loop: Loop, seats: boolean): Promise<boolean> {
  while ((loop.pause.reason !== null || loop.noTokens !== null || (seats && loop.seated) || designWaits(loop)) && !loop.taking.aborted) {
    await new Promise<void>((resolve) => {
      loop.waiting.add(resolve);
    });
  }
  return !loop.taking.aborted;
}

/** Waits before the next try, after the app did not answer: answers the wait after this one. */
async function backOff(loop: Loop, delay: number, error: RunnerUnreachable, signal?: AbortSignal): Promise<number> {
  loop.print(`the app is unreachable (${error.message}): trying again in ${String(Math.round(delay / 1000))} s`);
  await loop.sleep(delay, signal);
  return Math.min(delay * 2, loop.maxMs);
}

/** Registers, trying again while the app does not answer: the runner's id, or `null` when stopped or refused. */
async function register(loop: Loop): Promise<string | null> {
  let delay = loop.firstMs;
  const repos = [...loop.checkouts.keys()];
  while (!loop.halt.aborted) {
    try {
      return (await loop.api.register({ name: loop.name, slots: loop.slots, repos, version: loop.version ?? 'unknown', githubApp: loop.githubToken !== undefined })).id;
    } catch (error) {
      if (error instanceof RunnerRefused) loop.refuse(error);
      else if (error instanceof RunnerUnreachable) delay = await backOff(loop, delay, error, loop.halt);
      else throw error;
    }
  }
  return null;
}

/**
 * Sends a job's report. One that carries tokens and is refused is sent again without them, and no later
 * report carries any: an app older than PRD 2102 refuses a field it does not know. A refusal that
 * carries none, or a second one, is the app's answer as it stands.
 */
async function sendCounted(loop: Loop, job: string, update: JobUpdate): Promise<Updated> {
  const { tokens, ...plain } = update;
  if (tokens === undefined) return loop.api.update(job, update);
  if (!loop.tokensOk) return loop.api.update(job, plain);
  try {
    return await loop.api.update(job, update);
  } catch (error) {
    if (!(error instanceof RunnerRefused)) throw error;
    loop.tokensOk = false;
    loop.tokensOff = true;
    return loop.api.update(job, plain);
  }
}

/** `update` with every GitHub token the job had, past ones too, replaced by `***` in each text it carries (PRD 2433, L-GDPR-2). */
function hideTokens(loop: Loop, job: string, update: JobUpdate): JobUpdate {
  const tokens = maskedOf(loop, job);
  if (tokens.length === 0) return update;
  const hide = (text: string): string => maskTokens(text, tokens);
  const hidden: JobUpdate = { ...update };
  for (const key of ['logTail', 'prUrl', 'reason', 'releaseError'] as const) {
    const text = update[key];
    if (typeof text === 'string') hidden[key] = hide(text);
  }
  if (update.lines !== undefined) hidden.lines = update.lines.map(hide);
  return hidden;
}

/**
 * Sends a job's report. One that carries what was released, an outcome, or a bug fix's pull requests or follow-ups, and
 * is refused is sent again without them: an app older than PRD 2175, 2223, 2375, 2425, 2508 or 3480 refuses a field it
 * does not know, or an outcome word it has no value for, and the job's status must still reach it.
 */
async function sendNewer(loop: Loop, job: string, update: JobUpdate): Promise<Updated> {
  const { released, releaseError, outcome, slicesMerged, slicesTotal, fixedBy, prs, followUps, ciWait, ...rest } = update;
  const newer = [released, releaseError, outcome, slicesMerged, slicesTotal, fixedBy, prs, followUps, ciWait];
  if (newer.every((field) => field === undefined)) return sendCounted(loop, job, update);
  try {
    return await sendCounted(loop, job, update);
  } catch (error) {
    if (!(error instanceof RunnerRefused)) throw error;
    // An app from before PRD 2508 refuses `followUps` alone: the fields of PRD 2425 and the others are tried again first.
    if (followUps === undefined) return sendCounted(loop, job, rest);
    const withoutFollowUps: JobUpdate = { ...update };
    delete withoutFollowUps.followUps;
    try {
      return await sendCounted(loop, job, withoutFollowUps);
    } catch (again) {
      if (!(again instanceof RunnerRefused)) throw again;
      return sendCounted(loop, job, rest);
    }
  }
}

/**
 * Sends a job's report, every token and secret it had masked. One that carries the job's parts (PRD 2537) and is
 * refused is sent again without them, and no later report carries any: an app older than PRD 2537 refuses a field
 * it does not know, and the job's status must still reach it.
 */
async function sendUpdate(loop: Loop, job: string, raw: JobUpdate): Promise<Updated> {
  const update = hideTokens(loop, job, raw);
  const { parts, ...unparted } = update;
  if (parts === undefined) return sendNewer(loop, job, update);
  if (loop.partsOff) return sendNewer(loop, job, unparted);
  try {
    return await sendNewer(loop, job, update);
  } catch (error) {
    if (!(error instanceof RunnerRefused)) throw error;
    loop.partsOff = true;
    return sendNewer(loop, job, unparted);
  }
}

/** The log of the job `job` on this machine. */
const logOf = (loop: Loop, job: string): string => join(loop.home, 'logs', `job-${job}.log`);

/** `update` with the job's parts as its process last wrote them (PRD 2537), unless an app refused them once. */
function withParts(loop: Loop, update: JobUpdate, job: string): JobUpdate {
  if (loop.partsOff) return update;
  const parts = readParts(partsPath(logOf(loop, job)))?.parts ?? [];
  return parts.length === 0 ? update : { ...update, parts };
}

/** `update` with the tokens of the worktree and every folder below it, when reports may carry them and they can be read. */
function withTokens(loop: Loop, update: JobUpdate, worktree: string): JobUpdate {
  if (!loop.tokensOk) return update;
  const tokens = loop.counts.job(worktree);
  return tokens === null ? update : { ...update, tokens };
}

/** `withTokens` for the report that ends a job: a run whose tokens cannot be read ends with `null`, so the app keeps none (PRD 3001, AC-8). */
function withEndTokens(loop: Loop, update: JobUpdate, worktree: string): JobUpdate {
  const counted = withTokens(loop, update, worktree);
  return loop.tokensOk && counted.tokens === undefined ? { ...counted, tokens: null } : counted;
}

/**
 * Sends a running job's status, with the lines after the cursor: a cancel waiting comes back true, and so does a job the
 * app ended meanwhile, which is noted when the app says its runner lost it (PRD 2809). The cursor moves only once the app
 * answers. The app not answering is no cancel.
 */
async function tick(loop: Loop, job: string, update: JobUpdate, live?: Live, log = ''): Promise<boolean> {
  const lines = live ? reportBatch(linesAfter(log, live.cursor, { ended: false })) : [];
  try {
    const { cancel, ended } = await sendUpdate(loop, job, live ? withLines(update, live, lines) : update);
    if (live) live.cursor += lines.length;
    if (ended !== undefined && lostWords(ended)) loop.lost.add(job);
    return cancel;
  } catch (error) {
    if (error instanceof RunnerRefused) loop.refuse(error);
    else if (!(error instanceof RunnerUnreachable)) throw error;
    return false;
  }
}

/** Sends one of a job's last reports, trying again while the app does not answer: whether it went. */
async function sendLast(loop: Loop, job: string, update: JobUpdate): Promise<boolean> {
  let wait = loop.firstMs;
  for (let tries = 1; tries <= FINAL_TRIES; tries += 1) {
    try {
      await sendUpdate(loop, job, update);
      return true;
    } catch (error) {
      if (error instanceof RunnerRefused) {
        loop.refuse(error);
        return false;
      }
      if (!(error instanceof RunnerUnreachable) || tries === FINAL_TRIES) return false;
      wait = await backOff(loop, wait, error);
    }
  }
  return false;
}

/**
 * Sends every line of the job's log left after the cursor, the last one too, in as many reports as
 * it takes, then its last status, which carries the last of them.
 */
async function finish(loop: Loop, job: string, update: JobUpdate, live: Live | null): Promise<void> {
  if (live === null) {
    await sendLast(loop, job, update);
    return;
  }
  const log = readLog(loop, job, live.log);
  const left = linesAfter(log, live.cursor, { ended: true });
  for (;;) {
    const lines = reportBatch(left);
    const last = lines.length === left.length;
    const report = last ? update : { status: 'running' as const, logTail: logTail(log) };
    if (!(await sendLast(loop, job, withLines(report, live, lines))) || last) return;
    live.cursor += lines.length;
    left.splice(0, lines.length);
  }
}

/** The branch the checkout's `origin` starts from: its `HEAD`, else `main`. */
function defaultBranch(exec: ExecText, checkout: string): string {
  try {
    return exec('git', ['-C', checkout, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], QUIET).trim().replace(/^origin\//, '');
  } catch {
    // No `origin/HEAD` recorded: ask the remote.
  }
  try {
    const out = exec('git', ['-C', checkout, 'ls-remote', '--symref', 'origin', 'HEAD'], QUIET);
    return /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(out)?.[1] ?? 'main';
  } catch {
    return 'main';
  }
}

/** The worktree a job runs in: `~/wt/<repo>-job-<id>`. */
function worktreeOf(loop: Loop, job: RunnerJob): string {
  return join(loop.home, 'wt', `${job.repo.split('/').at(-1) ?? job.repo}-job-${job.id}`);
}

/** Where `job` runs, or the status it ends on before it runs: a line refused (a repository's own skill
 * the job does not carry included, PRD 2313; a PM skill on a job of no mission at `alone`, PRD 2896), a repository not held. */
function placeOf(loop: Loop, job: RunnerJob): Place | JobUpdate {
  const line = checkRunnerLine(job.line, job.allowedSkills);
  if (!line.ok) return { status: 'failed', reason: `refused: ${line.reason}` };
  const forMission = line.kind === 'omni' ? missionRefusal(line.skill, job.mission ?? null) : null;
  if (forMission !== null) return { status: 'failed', reason: `refused: ${forMission}` };
  const checkout = loop.checkouts.get(job.repo);
  if (checkout === undefined) return { status: 'failed', reason: `${job.repo} is not held by this runner` };
  const logs = join(loop.home, 'logs');
  return {
    checkout,
    worktree: worktreeOf(loop, job),
    session: `job-${job.id}`,
    line: join(logs, `job-${job.id}.line`),
    log: join(logs, `job-${job.id}.log`),
    exit: join(logs, `job-${job.id}.exit`),
    skill: line.kind === 'repository' ? line.skill : null,
  };
}

/** Fetches, then adds the job's worktree on its own branch from the default branch: the branch, or `null` when it failed. */
function makeWorktree(loop: Loop, job: RunnerJob, place: Place): string | null {
  try {
    loop.exec('git', ['-C', place.checkout, 'fetch', 'origin'], QUIET);
    const base = defaultBranch(loop.exec, place.checkout);
    mkdirSync(join(loop.home, 'wt'), { recursive: true });
    loop.exec('git', ['-C', place.checkout, 'worktree', 'add', '--no-track', '-b', `agent/job-${job.id}`, place.worktree, `origin/${base}`], QUIET);
    return base;
  } catch {
    return null;
  }
}

/** The status a job of a repository's own skill ends on when the worktree, cut from `base`, lacks the
 * skill's `SKILL.md` (PRD 2313): a skill only on a branch never runs. `null` when it may run. */
function skillMissing(place: Place, base: string): JobUpdate | null {
  if (place.skill === null || existsSync(join(place.worktree, '.claude', 'skills', place.skill, 'SKILL.md'))) return null;
  return { status: 'failed', reason: `refused: /${place.skill} is not on ${base}` };
}

/**
 * Saves the work `folder` holds that origin does not, before anything of it is removed (PRD 2809, s2): the save its
 * folder is kept for, or `null` when there was nothing to save. `author` is the job's app, when the runner knows it.
 */
function saved(loop: Loop, ran: { job: string; repo: string; checkout: string; folder: string; author: Author | null }): LocalSave | null {
  const save = saveJob({ exec: loop.exec, runner: loop.name, now: loop.now(), ...ran });
  if (save !== null) loop.print(savedLine(save));
  return save;
}

/** The line a save sent to the app prints: in the bucket, or kept on this runner and why. */
function sentLine(job: string, sent: Sent): string {
  if (sent.kind === 'portable') return `job ${job}: ${sent.recorded === null ? 'its save was in the app already' : 'its save went to the app'}`;
  return `job ${job}: its save stays on this runner (${sent.why})${sent.recorded === null ? ', and the app heard nothing of it' : ''}`;
}

/**
 * Sends a save to the app (PRD 2809, s4): its bundle to the private bucket and its manifest, the job's handoff note in it,
 * masked; or its manifest alone, kept on this runner, when the bundle cannot leave. A runner whose app has no checkpoint
 * calls keeps it, as before. Never throws.
 */
async function sent(loop: Loop, save: LocalSave): Promise<void> {
  const api = loop.api.checkpoints;
  if (api === undefined) return;
  const handoff = readText(handoffPath(logOf(loop, save.job)));
  const result = await sendSave({ save, api, handoff: handoff === '' ? null : handoff, secrets: maskedOf(loop, save.job), now: loop.now() });
  loop.print(sentLine(save.job, result));
}

/** The kept saves the sweep sends again (PRD 2809, s4): not sent, not lost, with a bundle the bucket takes, of no running job. */
const unsent = (loop: Loop, save: LocalSave): boolean =>
  !loop.jobs.has(save.job) && save.lost === null && !save.sent && save.failed === null && save.bundle !== null && save.bundleBytes <= CHECKPOINT_BYTES_MAX;

/** Keeps the runner's saves within their dates and its keep budget, printing each one it removed: those of the
 * running jobs aside, but for `ended`, the job whose folder was just saved. */
function keepSaves(loop: Loop, ended: string | null = null): void {
  const running = new Set([...loop.jobs].filter((id) => id !== ended));
  const forgotten = keepWithin({ home: loop.home, checkouts: loop.checkouts, exec: loop.exec, running, now: loop.now(), budgetBytes: loop.keepBudgetBytes ?? KEEP_BUDGET_GB * GB });
  for (const line of forgotten.map(forgottenLine)) if (line !== null) loop.print(line);
}

/**
 * Saves the job's work origin lacks first (PRD 2809, s2), then sends the save to the app (s4, s5): with some, the
 * folder and its branch are kept for the save. Otherwise removes the job's worktree, the records left stale, then its
 * branch unless it was pushed.
 */
async function cleanUp(loop: Loop, job: RunnerJob, place: Place): Promise<void> {
  const author = job.github === null ? null : { name: job.github.login, email: job.github.email };
  const save = saved(loop, { job: job.id, repo: job.repo, checkout: place.checkout, folder: place.worktree, author });
  if (save === null) {
    try {
      loop.exec('git', ['-C', place.checkout, 'worktree', 'remove', '--force', place.worktree], QUIET);
    } catch {
      rmSync(place.worktree, { recursive: true, force: true });
    }
    pruneWorktrees(loop.exec, place.checkout);
    dropJobBranch(loop.exec, place.checkout, `agent/job-${job.id}`);
  } else {
    await sent(loop, save);
  }
  keepSaves(loop, job.id);
}

/** `claude -p` stops the background agents a wave starts 10 minutes after its last turn, then exits 0;
 * 0 makes it wait for them to end (bug 1912). */
const WAIT_FOR_AGENTS: Readonly<Record<string, string>> = { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0' };

/**
 * What a job runs as (PRD 2433): the variables of its app, its token kept for the session to read, or why it
 * cannot run as the app, in the words its report carries. A job with no app never runs (PRD 2573): it ends
 * `failed` before its session, so it never runs as the machine's login. The token goes in a file and nowhere else.
 */
function asApp(loop: Loop, job: RunnerJob): { env: Record<string, string> } | { failed: string } {
  if (job.github === null) return { failed: 'github app: the job came without its App' };
  const file = githubTokenFile(loop.home, job.id);
  if (loop.githubToken === undefined || file === null) return { failed: 'github app: this runner cannot give the job its token' };
  try {
    saveGithubToken(file, loop.name, job.github, loop.askUrl);
    const shimDir = installGhShim({ home: loop.home, tokenCommand: loop.githubToken, path: loop.env.PATH });
    // Its own `gh` sign-in as `GH_CONFIG_DIR` (bug 2914): any `gh` a login shell puts ahead of the shim signs in as the app.
    return { env: { ...githubJobEnv({ bot: job.github, tokenCommand: loop.githubToken, shimDir, path: loop.env.PATH }), GH_CONFIG_DIR: githubCliDir(file) } };
  } catch (error) {
    // The detail names a folder of this machine: it stays here, and the report carries the reason alone.
    loop.print(`job ${job.id}: its GitHub App token could not be kept (${error instanceof Error ? error.message : String(error)})`);
    return { failed: 'github app: the token could not be kept on this machine' };
  }
}

/**
 * Writes the job's line, `pointer` after it when the job is a resume (PRD 2809, s5: the session's prompt then points at
 * its note), and its log, empty or starting on `note`, then starts its session as `app`: whether it started.
 */
function startSession(loop: Loop, job: RunnerJob, place: Place, { note, plugin }: { note: string | null; plugin?: string | undefined }, app: Record<string, string>, pointer: string | null = null): boolean {
  const account = loop.chosen.get(job.id);
  mkdirSync(join(loop.home, 'logs'), { recursive: true });
  writeFileSync(place.line, pointer === null ? `${job.line}\n` : `${job.line}\n\n${pointer}\n`);
  writeFileSync(place.log, note === null ? '' : `${note}\n`);
  rmSync(place.exit, { force: true });
  try {
    loop.terminal.start({
      name: place.session,
      cwd: place.worktree,
      env: { ...loop.env, ...runnerJobVariables(job.id, loop.name), ...runnerSenderVariables(job, loop.name), ...WAIT_FOR_AGENTS, ...app },
      argv: [...loop.wrapper, '--line', place.line, '--log', place.log, '--exit', place.exit, ...(account === undefined ? [] : ['--account', account]), ...(plugin === undefined ? [] : ['--plugin-dir', plugin])],
    });
    return true;
  } catch {
    return false;
  }
}

/** The skills whose job ends on a hand-off line (PRDs 2223 and 2871). */
const isHandOffSkill = (skill: string): skill is HandOffSkill => skill === 'yolo' || skill === 'yolo-fix' || skill === 'review';

/**
 * What a `/omni:yolo`, `/omni:yolo-fix` or `/omni:review` job's hand-off ended on (PRDs 2223 and 2871), its
 * PRD read with or without `--for-review`, `stopped` with none (PRD 2375); `stopped` for a `/omni:mega-bug-fix`
 * job of an issue whose hand-off ends on the line that resumes it; `ready` for an `/omni:ultra-yolo` or
 * `/omni:ultra-yolo-fix` job that ended on `/omni:mega-pr-care <its PRD>` (bug #3373); `null` for any other job.
 */
function outcomeOf(log: string, line: string): RunOutcome | null {
  const checked = checkRunnerLine(line);
  if (!checked.ok) return null;
  const args = checked.args.trim();
  if (checked.skill === 'mega-bug-fix') {
    const issue = fixIssueOf(args);
    return issue === null ? null : fixOutcome(log, issue);
  }
  if (checked.skill === 'ultra-yolo' || checked.skill === 'ultra-yolo-fix') return ultraOutcome(log, args);
  if (!isHandOffSkill(checked.skill)) return null;
  const prd = handOffPrd(args);
  return prd === null ? null : runOutcome(log, prd, checked.skill);
}

/** What `omni bug <issue>` said of a bug fix's pull request: `ok`, or its `not ok` lines; `null` when it could not run. */
export type BugCheck = { ok: true } | { ok: false; lines: string[] } | null;

/** The characters of a refused bug check's lines the job keeps as its reason. */
const BUG_CHECK_REASON_MAX = 500;

/**
 * `update` turned `blocked`, with the check's lines as its reason, when a `/omni:bug-fix` job said `pr-opened` but
 * `omni bug <issue>` does not pass on its pull request: the skill marks it ready only on `ok`, so a job that skipped
 * the check (its proof never made) reads Blocked and why on the Runners page instead of Done. As it is for any other job, an issue the line does not name, or a check
 * that could not run.
 */
async function withBugCheck(loop: Loop, job: RunnerJob, place: Place, update: JobUpdate): Promise<JobUpdate> {
  const issue = update.outcome === 'pr-opened' ? bugFixIssueOf(job.line) : null;
  if (issue === null || loop.bugCheck === undefined) return update;
  const check = await loop.bugCheck(issue, place.worktree).catch(() => null);
  if (check === null || check.ok) return update;
  const why = check.lines.join('; ') || 'not ok';
  return { ...update, outcome: 'blocked', reason: `omni bug ${String(issue)}: ${why}`.slice(0, BUG_CHECK_REASON_MAX) };
}

/** The issue a `/omni:bug-fix` line names; `null` for any other skill, or a bug told in words. */
function bugFixIssueOf(line: string): IssueNumber | null {
  const checked = checkRunnerLine(line);
  return checked.ok && checked.skill === 'bug-fix' ? fixIssueOf(checked.args) : null;
}

/** `update` with the PRD's slice count when a yolo job stopped mid-way (PRD 2375); as it is when the count cannot be read, which stops nothing. */
async function withSlices(loop: Loop, job: RunnerJob, place: Place, update: JobUpdate): Promise<JobUpdate> {
  if (update.outcome !== 'stopped' || loop.slices === undefined) return update;
  const checked = checkRunnerLine(job.line);
  if (!checked.ok || (checked.skill !== 'yolo' && checked.skill !== 'yolo-fix')) return update;
  const prd = handOffPrd(checked.args);
  if (prd === null) return update;
  try {
    const count = await loop.slices(prd, place.worktree);
    return count === null ? update : { ...update, slicesMerged: count.merged, slicesTotal: count.total };
  } catch {
    return update;
  }
}

/** What a `/omni:bug-fix` or `/omni:mega-bug-fix` job's log says of its end (PRD 2425); `null` for any other job. */
function bugFixOf(log: string, line: string): BugFixReading | null {
  const checked = checkRunnerLine(line);
  return checked.ok && (checked.skill === 'bug-fix' || checked.skill === 'mega-bug-fix') ? bugFixReading(log) : null;
}

/** The fields a done bug fix's log adds to its report (PRD 2425), what it parked on included (PRD 3480): what the log does not say is left out. */
function bugFixFields({ outcome, fixedBy, prs, followUps, blocked, ciWait }: BugFixReading): Pick<JobUpdate, 'outcome' | 'fixedBy' | 'prs' | 'followUps' | 'reason' | 'ciWait'> {
  return { ...(outcome === null ? {} : { outcome }), ...(fixedBy === null ? {} : { fixedBy }), ...(prs.length === 0 ? {} : { prs }), ...(followUps.length === 0 ? {} : { followUps }), ...(blocked === null ? {} : { reason: blocked }), ...(ciWait === undefined ? {} : { ciWait }) };
}

/**
 * `failed`, the status of a bug fix that did not end done, with the pull requests its log names, the
 * draft it left included, and no outcome (PRD 2425); as it is for any other job, or a log naming none.
 */
function failedWithPrs(failed: JobUpdate, log: string, line: string): JobUpdate {
  const reading = bugFixOf(log, line);
  return reading === null || reading.prs.length === 0 ? failed : { ...failed, prs: reading.prs };
}

/**
 * The status a run that ended with `exitText` reports: done with its pull request, or failed with its code, or with
 * the reason its turnover ended it on (`turnedOver`, PRD 2537: no account left to take it over; PRD 2949: with the limit it met).
 */
function ended(log: string, exitText: string, job: RunnerJob, turnedOver: { reason: string; limit?: JobLimit } | null): JobUpdate {
  const code = Number.parseInt(exitText, 10);
  const exitCode = Number.isNaN(code) ? 1 : code;
  if (exitCode === 0) {
    const done: JobUpdate = { status: 'done', logTail: logTail(log), prUrl: lastPullRequest(log, job.repo), exitCode: 0 };
    const bugFix = bugFixOf(log, job.line);
    const outcome = outcomeOf(log, job.line);
    // A mega bug fix whose hand-off ends on the line that resumes it reads `stopped` (#2449), whatever its Outcome word.
    return { ...done, ...(bugFix === null ? {} : bugFixFields(bugFix)), ...(outcome === null ? {} : { outcome }) };
  }
  return failedWithPrs({ status: 'failed', logTail: logTail(log), exitCode, reason: turnedOver?.reason ?? `exit code ${String(exitCode)}`, ...(turnedOver?.limit === undefined ? {} : { limit: turnedOver.limit }) }, log, job.line);
}

/** The status a run whose session ended before it wrote its exit code reports: done on its hand-off's
 * outcome when it printed one (#2388), since what it waits for is a person, else failed, never
 * `stopped`, which is for a run that exited 0 (PRD 2375). */
function vanished(log: string, job: RunnerJob): JobUpdate {
  const reason = 'the job stopped before it wrote its exit code';
  const outcome = outcomeOf(log, job.line);
  if (outcome === null || outcome === 'stopped') return failedWithPrs({ status: 'failed', logTail: logTail(log), reason }, log, job.line);
  return { status: 'done', logTail: logTail(log), prUrl: lastPullRequest(log, job.repo), exitCode: null, reason, outcome };
}

/** The reason the job's turnover ended it on (PRD 2537): no account left to take it over, with the provider limit it met when it was one (PRD 2949); `null` when it did not. */
function turnedOver(place: Place): { reason: string; limit?: JobLimit } | null {
  const record = readParts(partsPath(place.log));
  if (record?.reason === null || record === null) return null;
  return { reason: record.reason, ...(record.limit === undefined ? {} : { limit: record.limit }) };
}

/** Stops the job's session and answers `update`. */
function killed(loop: Loop, job: string, place: Place, update: JobUpdate): JobUpdate {
  loop.terminal.stop(place.session);
  return { ...update, logTail: logTail(readLog(loop, job, place.log)) };
}

/** What keeps a token current for `job` in `file`: the app's refresh route, the runner's clock and sleep (PRD 2433, s3). */
const refreshOf = (loop: Loop, job: string, file: string): RefreshOptions => ({
  file,
  runner: loop.name,
  job,
  fetchToken: (id) => loop.api.githubToken(id),
  now: loop.now,
  sleep: (ms) => loop.sleep(ms),
});

/**
 * Keeps the token of a running job that runs as an app current (PRD 2433, s3): `null` while it has one, and
 * the reason the job ends on once it has none, `github app: <why>`. A job with no app has nothing to keep.
 */
async function appLacking(loop: Loop, job: RunnerJob): Promise<string | null> {
  const file = job.github === null ? null : githubTokenFile(loop.home, job.id);
  if (file === null) return null;
  const kept = await keepGithubToken(refreshOf(loop, job.id, file));
  return kept.token === null ? `github app: ${kept.failed}` : null;
}

const VANISHED = Symbol('vanished');

/**
 * How the job's session stands at this look: the exit code it wrote, as text; `VANISHED` when it ended without
 * writing one; `null` while it runs. A session found ended may have written its code since the first look at its
 * exit file (bug 3546), so the file is read once more before the job is called vanished.
 */
function endOf(loop: Loop, place: Place): string | typeof VANISHED | null {
  const seen = writtenExit(place.exit);
  if (seen !== null || loop.terminal.alive(place.session)) return seen;
  return writtenExit(place.exit) ?? VANISHED;
}

/** Looks at the running job every tick, until it ends, is cancelled or runs past the timeout. */
async function watch(loop: Loop, job: RunnerJob, place: Place, live: Live): Promise<JobUpdate> {
  const started = loop.now();
  if (await tick(loop, job.id, { status: 'running', logTail: '' })) return killed(loop, job.id, place, { status: 'cancelled' });
  for (;;) {
    await loop.sleep(loop.tickMs);
    const log = readLog(loop, job.id, place.log);
    const end = endOf(loop, place);
    if (end === VANISHED) return vanished(readLog(loop, job.id, place.log), job);
    if (end !== null) return withBugCheck(loop, job, place, await withSlices(loop, job, place, ended(log, end, job, turnedOver(place))));
    if (loop.now() - started > loop.timeoutMs) return killed(loop, job.id, place, failedWithPrs({ status: 'failed', reason: 'timeout' }, log, job.line));
    const noApp = await appLacking(loop, job);
    if (noApp !== null) return killed(loop, job.id, place, { status: 'failed', reason: noApp });
    if (await tick(loop, job.id, withParts(loop, withTokens(loop, { status: 'running', logTail: logTail(log) }, place.worktree), job.id), live, log)) return killed(loop, job.id, place, { status: 'cancelled' });
  }
}

/**
 * Picks the account `job` starts on (PRD 2537): the first, in the file's order, that is not out, whose `takes`
 * allows the job's skill and whose agent passed its check. `null` once it holds one, else the reason the job
 * ends on. A runner with no accounts file has its one Claude account and checks nothing here, as before.
 */
function takeAccount(loop: Loop, job: RunnerJob): string | null {
  if (!loop.accounts.file) return null;
  const line = checkRunnerLine(job.line, job.allowedSkills);
  const skill = line.ok && line.kind === 'omni' ? line.skill : null;
  const projects = join(loop.home, '.claude', 'projects');
  const chosen = chooseAccount({
    accounts: loop.accounts.accounts,
    book: loop.book,
    skill,
    unusable: (account) => {
      const agent = agentNamed(account.agent, { projects, exec: loop.exec });
      return agent === null ? `the ${account.agent} agent is not available in this kit` : agent.check(agentAccountOf(account, loop.home));
    },
  });
  if ('none' in chosen) return chosen.none;
  const { account } = chosen;
  loop.book.activate(account.id);
  loop.chosen.set(job.id, account.id);
  // The job may turn over to any account of the file (PRD 2537, s3): every one's secret is masked in what it sends.
  const secrets = loop.accounts.accounts.flatMap((each) => (each.secret === null ? [] : [readSecret(each.secret, loop.home)])).filter((secret) => secret !== '');
  if (secrets.length > 0) loop.secrets.set(job.id, secrets);
  loop.print(`job ${job.id} runs on account ${account.id}`);
  return null;
}

/** The account a job ran on is free again, and its secret forgotten. */
function freeAccount(loop: Loop, job: string): void {
  const id = loop.chosen.get(job);
  if (id !== undefined) loop.book.release(id);
  loop.chosen.delete(job);
  loop.secrets.delete(job);
}

/**
 * Restores a resume's saves into the job's checkout and writes its note (PRD 2809, s5): the lines its session's prompt
 * gets after the job's line, pointing at the note; `null` for a job that resumes none. A note that cannot be written
 * prints why, and the job runs from what GitHub holds.
 */
async function resumed(loop: Loop, job: RunnerJob, place: Place): Promise<string | null> {
  const resume = job.resume ?? null;
  if (resume === null) return null;
  const api = loop.api.checkpoints;
  const restore = await restoreSaves({
    exec: loop.exec, checkout: place.checkout, home: loop.home, runner: loop.name, resume,
    download: api === undefined ? () => Promise.reject(new Error('this runner cannot download a save')) : (url) => api.download(url),
  });
  const path = resumeNotePath(loop.home, job.id);
  try {
    mkdirSync(join(loop.home, 'logs'), { recursive: true });
    writeFileSync(path, resumeNote(job.id, resume, restore));
  } catch (error) {
    loop.print(`job ${job.id}: its resume note could not be written (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
  loop.print(resumedLine(job.id, resume, restore));
  return resumePointer(resume, path);
}

/** Leaves the job's fleet messages for its session (PRD 3107 s3); a file that cannot be written prints why, and the job runs. */
function handMessages(loop: Loop, job: RunnerJob, place: Place): void {
  const unhanded = handFleetMessages(place.worktree, job.messages ?? []);
  if (unhanded !== null) loop.print(`job ${job.id}: its fleet messages could not be handed to the session (${unhanded})`);
}

/**
 * Why `job` may not start (PRD omni-loop-38): its repository is held back on its design doctor. A doctor still running is
 * waited for first (not finished is never passed). Only a job the app handed over before it heard of the hold meets this.
 */
async function designRefusal(loop: Loop, job: RunnerJob): Promise<string | null> {
  while (loop.gate.running.has(job.repo) && loop.designPass !== null) await loop.designPass;
  if (!heldBack(loop.gate, job.repo)) return null;
  const hold = designHolds(loop.gate).find((each) => each.repo === job.repo);
  return hold === undefined ? 'design system unreachable' : `design system unreachable: ${hold.check} · ${hold.fix}`;
}

/** Runs `job` to its end, and answers its last status and its live lines, once it has a log. */
async function runJob(loop: Loop, job: RunnerJob): Promise<{ last: JobUpdate; live: Live | null }> {
  const place = placeOf(loop, job);
  if ('status' in place) return { last: place, live: null };
  const refused = await designRefusal(loop, job);
  if (refused !== null) return { last: { status: 'failed', reason: refused }, live: null };
  const base = makeWorktree(loop, job, place);
  if (base === null) return { last: { status: 'failed', reason: 'the worktree could not be made' }, live: null };
  try {
    const missing = skillMissing(place, base);
    if (missing !== null) return { last: missing, live: null };
    const plugin = await loop.plugin.forJob(place.worktree, job.repo);
    if ('failed' in plugin) return { last: { status: 'failed', reason: plugin.failed }, live: null };
    const app = asApp(loop, job);
    if ('failed' in app) return { last: { status: 'failed', reason: app.failed }, live: null };
    const taken = takeAccount(loop, job);
    if (taken !== null) return { last: { status: 'failed', reason: taken }, live: null };
    const pointer = await resumed(loop, job, place);
    handMessages(loop, job, place);
    if (!startSession(loop, job, place, plugin, app.env, pointer)) return { last: { status: 'failed', reason: 'the tmux session could not be started' }, live: null };
    const live: Live = { log: place.log, cursor: 0 };
    return { last: await watch(loop, job, place, live), live };
  } finally {
    await cleanUp(loop, job, place);
  }
}

/** Removes the file a job's GitHub App token was kept in, when it has one. */
function forgetJobToken(loop: Loop, job: string): void {
  const file = githubTokenFile(loop.home, job);
  if (file !== null) forgetGithubToken(file);
}

/** The line a job's end prints. */
function endLine(job: RunnerJob, last: JobUpdate): string {
  const detail = last.status === 'done' ? last.prUrl : last.reason;
  return `job ${job.id} ${last.status}${detail ? ` · ${detail}` : ''}`;
}

/** Why a job ended, as its released claims' alarm says it: a failure's reason, else its status. */
function endReason(last: JobUpdate): string {
  return last.status === 'failed' ? last.reason ?? 'failed' : last.status;
}

/** The lines a release prints: the claims released, and what failed; none when it did nothing. */
function releaseLines(job: string, { released, releaseError }: Released): string[] {
  return [
    ...(released.length === 0 ? [] : [`job ${job} released ${released.map((n) => `#${String(n)}`).join(', ')}`]),
    ...(releaseError === null ? [] : [`job ${job} could not release its claims: ${releaseError}`]),
  ];
}

/**
 * Releases the claims of an ended job, `ran` saying whether it ran as an app (PRD 2433, s3): with the job's
 * token, kept current (the app answers its refresh route for 10 minutes after the end), so the label and the
 * comment are the app's. A job that ran as an app and has no token now releases nothing, and says why: its
 * claims are never released as the machine's account. A job that ran as the machine is released as it always was.
 */
async function releasedAs(loop: Loop, release: Releaser, ended: { id: string; repo: string; reason: string }, ran: boolean, tokenOf: string = ended.id): Promise<Released> {
  const file = ran ? githubTokenFile(loop.home, tokenOf) : null;
  let ghToken: string | null = null;
  let lacking: Released | null = null;
  if (ran) {
    const kept = file === null ? null : await keepGithubToken(refreshOf(loop, tokenOf, file));
    if (kept === null || kept.token === null) lacking = notReleased(`github app: ${kept === null ? 'the job has no token kept on this machine' : kept.failed}`);
    else ghToken = kept.token.token;
  }
  const done = lacking ?? release({ id: ended.id, runner: loop.name, repo: ended.repo, reason: ended.reason, ghToken });
  const hide = (text: string): string => (ghToken === null ? text : maskTokens(text, jobTokens(loop.home, tokenOf)));
  for (const line of releaseLines(ended.id, done)) loop.print(hide(line));
  return done;
}

/** Two releases as one report carries them: the numbers of both, at most 50, and what failed in either. */
function bothReleased(first: Released, second: Released): Released {
  const errors = [first.releaseError, second.releaseError].filter((error) => error !== null).join('; ');
  const error = errors.length <= MAX_RELEASE_ERROR ? errors : `${errors.slice(0, MAX_RELEASE_ERROR - 1)}…`;
  return { released: [...first.released, ...second.released].slice(0, MAX_RELEASED), releaseError: error === '' ? null : error };
}

/**
 * Releases the claims of a job that ended, and those of the earlier jobs of its chain it never took over (PRD 2809), as
 * the job's own app (`tokenOf`). Released by none, `null`, when the app lost the job and its chain carries on: its resume
 * takes its claims over, and no other job may. Prints that.
 */
async function releaseChain(loop: Loop, release: Releaser, ended: { id: string; repo: string; reason: string; line: string }, chain: Chain, how: { lost: boolean; ran: boolean }): Promise<Released | null> {
  if (how.lost && chainCarriesOn(ended.line, chain)) {
    loop.print(`job ${ended.id}: its claims stay with its chain, whose next attempt takes them over`);
    return null;
  }
  let done: Released = { released: [], releaseError: null };
  for (const id of [ended.id, ...chain.chain]) done = bothReleased(done, await releasedAs(loop, release, { ...ended, id }, how.ran, ended.id));
  return done;
}

/** Releases the claims of `job`, which ended on `last`: `last` with what was released, or as it is when the runner releases nothing. */
async function releasing(loop: Loop, job: RunnerJob, last: JobUpdate): Promise<JobUpdate> {
  if (loop.release === undefined) return last;
  const ended = { id: job.id, repo: job.repo, reason: endReason(last), line: job.line };
  const done = await releaseChain(loop, loop.release, ended, chainOf(job.resume ?? null), { lost: loop.lost.has(job.id), ran: job.github !== null });
  return done === null ? last : { ...last, released: done.released, releaseError: done.releaseError };
}

/** Whether the job left a token file: it ran as an app, whoever's the file is. */
function ranAsApp(loop: Loop, job: string): boolean {
  const file = githubTokenFile(loop.home, job);
  return file !== null && readGithubToken(file) !== null;
}

/**
 * Releases the claims of a stranded job the app marked lost, by its chain as the job kept it (PRD 2809): `null` when its
 * chain carries on, its resume taking them over. A job of an older kit kept none, and is released as before.
 */
async function releasedLost(loop: Loop, release: Releaser, lost: { job: string; repo: string; ran: boolean }): Promise<Released | null> {
  const chain = readChain(loop.home, lost.job);
  const line = readText(join(loop.home, 'logs', `job-${lost.job}.line`)).split('\n')[0] ?? '';
  const ended = { id: lost.job, repo: lost.repo, reason: 'runner lost', line };
  return chain === null ? releasedAs(loop, release, ended, lost.ran) : releaseChain(loop, release, ended, chain, { lost: true, ran: lost.ran });
}

/**
 * Releases the claims of a job the app marked lost, `runner lost`, and reports what it released when
 * there is something to say. The job has ended on the app: a report it refuses, or never answers,
 * prints one line and stops nothing. `ran` says whether it ran as an app, read before the sweep, which takes
 * an old token file with the rest: it is released as that app, or not at all.
 */
async function releaseLost(loop: Loop, lost: { job: string; repo: string; ran: boolean }): Promise<void> {
  if (loop.release === undefined) return;
  const { ran } = lost;
  try {
    const done = await releasedLost(loop, loop.release, lost);
    if (done === null || (done.released.length === 0 && done.releaseError === null)) return;
    try {
      await loop.api.update(lost.job, hideTokens(loop, lost.job, { status: 'failed', released: done.released, releaseError: done.releaseError }));
    } catch (error) {
      loop.print(`job ${lost.job}: its release was not reported (${error instanceof Error ? error.message : String(error)})`);
    }
  } finally {
    // Once its release is reported: the token of a job that is gone is kept no longer.
    if (ran) forgetJobToken(loop, lost.job);
  }
}

/** Waits for the next job: the job, `null` for none yet, or `stop` once the runner stops or drains. */
async function nextJob(loop: Loop, runner: string, wait: { ms: number }): Promise<RunnerJob | null | 'stop'> {
  try {
    const job = await loop.api.next(runner, loop.taking);
    wait.ms = loop.firstMs;
    return job;
  } catch (error) {
    if (loop.taking.aborted) return 'stop';
    if (error instanceof RunnerRefused) {
      loop.refuse(error);
      return 'stop';
    }
    if (!(error instanceof RunnerUnreachable)) throw error;
    wait.ms = await backOff(loop, wait.ms, error, loop.taking);
    return null;
  }
}

/** Keeps the claimed job's chain beside its log (PRD 2809), for the sweep that may find it stranded after a restart: one
 * that cannot be written prints why, and the job runs. */
function keepJobChain(loop: Loop, job: RunnerJob): void {
  try {
    keepChain(loop.home, job.id, chainOf(job.resume ?? null));
  } catch (error) {
    loop.print(`job ${job.id}: its chain could not be kept (${error instanceof Error ? error.message : String(error)})`);
  }
}

/** One slot: waits for a job, runs it, and again, until the runner stops. The last slot is the seat's while the seat is here. */
async function slot(loop: Loop, runner: string, index: number): Promise<void> {
  const wait = { ms: loop.firstMs };
  const seats = index === loop.slots - 1;
  while (!loop.taking.aborted) {
    if (!(await unpaused(loop, seats))) return;
    const job = await nextJob(loop, runner, wait);
    if (job === 'stop') return;
    if (job === null) continue;
    loop.running += 1;
    loop.jobs.add(job.id);
    loop.print(`job ${job.id} claimed: ${job.line} (${job.repo})`);
    try {
      keepJobChain(loop, job);
      const { last, live } = await runJob(loop, job);
      // A job whose session never started made no claim: it has nothing to release.
      const report = live === null ? last : await releasing(loop, job, last);
      await finish(loop, job.id, withParts(loop, (live === null ? withTokens : withEndTokens)(loop, report, worktreeOf(loop, job)), job.id), live);
      loop.print(endLine(job, last));
    } finally {
      // Once its last report is sent: the log is masked with the file until then.
      forgetJobToken(loop, job.id);
      freeAccount(loop, job.id);
      loop.lost.delete(job.id);
      loop.jobs.delete(job.id);
      loop.running -= 1;
    }
  }
}

/** Pauses or resumes the runner on `reason`, printing the change once and waking the free slots on resume. */
function decide(loop: Loop, reason: string | null): void {
  const { state, change } = nextPause(loop.pause, reason);
  loop.pause = state;
  if (change === 'paused') loop.print(`paused: ${String(state.reason)}`);
  if (change === 'resumed') {
    loop.print('resumed');
    wake(loop);
  }
}

/** Pauses the runner while every account is out and takes jobs again once one is ready (PRD 2537), printing the change once. A runner with no accounts file never pauses so. */
function decideTokens(loop: Loop): AccountReport[] | null {
  if (!loop.accounts.file) return null;
  const accounts = accountsReport(loop.accounts.accounts, loop.book);
  const reason = noTokensPause(accounts);
  if (reason !== null && loop.noTokens === null) loop.print(`paused: ${reason}`);
  const resumed = reason === null && loop.noTokens !== null;
  loop.noTokens = reason;
  if (resumed) {
    loop.print('resumed');
    wake(loop);
  }
  return accounts;
}

/** Sends one health report; one an app refuses for its accounts is sent again without them, and none carries them after. */
async function sendAccounts(loop: Loop, runner: string, report: HealthReport): Promise<void> {
  const { accounts, ...plain } = report;
  if (accounts === undefined || loop.accountsOff) return loop.api.health(runner, plain);
  try {
    await loop.api.health(runner, report);
  } catch (error) {
    if (!(error instanceof RunnerRefused)) throw error;
    loop.accountsOff = true;
    await loop.api.health(runner, plain);
  }
}

/**
 * Sends one health report, and its design holds while the runner holds a repository wired to a design system (PRD
 * omni-loop-38): once the app answered it, the repositories it held back are the app's too, and the waiting slots wake.
 * One an app refuses for its holds (an app older than them) is sent again without them, and none carries them after.
 */
async function sendHealth(loop: Loop, runner: string, report: HealthReport): Promise<void> {
  if (loop.designOff || !designWired(loop.gate)) return sendAccounts(loop, runner, report);
  const holds = designHolds(loop.gate);
  try {
    await sendAccounts(loop, runner, { ...report, designHolds: holds });
  } catch (error) {
    if (!(error instanceof RunnerRefused)) throw error;
    loop.designOff = true;
    loop.print('design holds not sent: the app refused them; a job of a repository held back fails instead of starting');
    wake(loop);
    return sendAccounts(loop, runner, report);
  }
  loop.designAcked = new Set(holds.map((hold) => hold.repo));
  wake(loop);
}

/** The line a pass prints for each repository it holds back anew or lets go. */
function designChanges(before: readonly DesignHold[], after: readonly DesignHold[]): string[] {
  const was = new Map(before.map((hold) => [hold.repo, hold]));
  const now = new Map(after.map((hold) => [hold.repo, hold]));
  const held = after.filter((hold) => was.get(hold.repo)?.check !== hold.check).map((hold) => `design hold: ${hold.repo} · ${hold.check} · ${hold.fix}`);
  const lifted = before.filter((hold) => !now.has(hold.repo)).map((hold) => `design ready: ${hold.repo}`);
  return [...held, ...lifted];
}

/**
 * Starts a pass of the design gate when none is in flight and the last started 10 minutes ago, or never: its due
 * repositories are held back before this returns, so the report that follows carries them. Once it ends it prints what it
 * changed and wakes the reporter, so the holds it set or lifted go out at once.
 */
function designTick(loop: Loop): void {
  if (loop.designPass !== null || (loop.designAt !== null && loop.now() - loop.designAt < DESIGN_RECHECK_MS)) return;
  const at = loop.now();
  const before = designHolds(loop.gate);
  loop.designAt = at;
  const pass = designReady(loop.gate, loop.checkouts, loop.designReads, at);
  const marked = JSON.stringify(designHolds(loop.gate));
  loop.designPass = pass.then(
    (lines) => {
      for (const line of [...lines, ...designChanges(before, designHolds(loop.gate))]) loop.print(line);
    },
    (error: unknown) => {
      loop.print(`design: the gate's pass failed: ${error instanceof Error ? error.message : String(error)}`);
    },
  ).finally(() => {
    loop.designPass = null;
    if (JSON.stringify(designHolds(loop.gate)) !== marked) loop.nudge.abort();
  });
}

/**
 * Samples the machine, pauses or resumes on it, and sends its health, now and then every 15 s, until
 * the runner stops or is refused. A report the app refuses or does not answer prints one line; the
 * runner carries on. The first sample is decided before the first `await`, and so before any slot
 * opens its `next`: a machine already under pressure takes no job.
 */
async function reporter(loop: Loop, runner: string): Promise<void> {
  const reads = loop.machine ?? machineReads(loop.home);
  let times: CpuTimes | null = null;
  const halted = (): void => {
    wake(loop);
  };
  loop.halt.addEventListener('abort', halted, { once: true });
  while (!loop.halt.aborted) {
    const started = loop.now();
    designTick(loop);
    const taken = sample(reads, times);
    times = taken.times;
    decide(loop, pressure(taken.sample, loop.limits));
    const accounts = decideTokens(loop);
    try {
      const tokens = loop.counts.machine();
      await sendHealth(loop, runner, { ...taken.sample, paused: pausedReason(loop), limits: loop.limits, ...(tokens === null ? {} : { tokens }), ...(accounts === null ? {} : { accounts }) });
      loop.tokensOk = !loop.tokensOff;
    } catch (error) {
      loop.print(`health not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
    await untilNextReport(loop, started);
  }
}

/** Why the runner takes no job, as its health report says it: the machine, the tokens, or the update it drains for. */
function pausedReason(loop: Loop): string | null {
  const updating = loop.update === null ? null : `updating to omni v${loop.update}`;
  return loop.pause.reason ?? loop.noTokens ?? updating;
}

/**
 * Waits until the next health report is due, 15 s after `started`. A design pass that changed the holds meanwhile sends
 * them at once; one that ends during the wait cuts it short.
 */
async function untilNextReport(loop: Loop, started: number): Promise<void> {
  if (!loop.nudge.signal.aborted) await loop.sleep(Math.max(0, HEALTH_EVERY_MS - (loop.now() - started)), AbortSignal.any([loop.halt, loop.nudge.signal]));
  if (loop.nudge.signal.aborted) loop.nudge = new AbortController();
}

/**
 * Sweeps now and updates the Omni plugin, then every hour, until the runner stops or is refused. The
 * jobs whose worktree it removes, which no slot holds, were lost: their claims are released.
 */
async function sweeper(loop: Loop): Promise<void> {
  const keepLogsDays = loop.keepLogsDays ?? KEEP_LOGS_DAYS;
  while (!loop.halt.aborted) {
    // Whether each ran as an app is read first: the sweep removes a token file older than `keepLogsDays`.
    const lost = strandedJobs({ home: loop.home, checkouts: loop.checkouts, running: loop.jobs }).map((stranded) => ({ ...stranded, ran: ranAsApp(loop, stranded.job) }));
    // Before the sweep removes a stranded folder, its work origin lacks is saved, and the folder kept for it (PRD 2809, s2);
    // then every kept save that has not reached the app is sent (again), those just made among them (s4, s5).
    for (const { job, repo, folder } of lost) {
      const checkout = loop.checkouts.get(repo);
      if (checkout !== undefined) saved(loop, { job, repo, checkout, folder, author: null });
    }
    for (const save of savesIn(loop.home).filter((kept) => unsent(loop, kept))) await sent(loop, save);
    const line = sweptLine(sweep({ home: loop.home, checkouts: loop.checkouts, exec: loop.exec, running: loop.jobs, keepLogsDays, now: loop.now() }));
    if (line !== null) loop.print(line);
    keepSaves(loop);
    for (const job of lost) await releaseLost(loop, job);
    await loop.plugin.sweep();
    lookForUpdate(loop);
    await loop.sleep(SWEEP_MS, loop.halt);
  }
}

/** `, waiting for <n> running job(s)`, nothing with none running. */
const runningNote = (running: number): string => (running === 0 ? '' : `, waiting for ${String(running)} running job${running === 1 ? '' : 's'}`);

/** How the runner learns of a newer release, `null` while it is not to look: not told to, already draining, or run from no kit clone. */
function releaseCheck(loop: Loop): (() => NewerRelease) | null {
  const { kit } = loop;
  if (loop.exitForUpdate !== true || loop.update !== null || kit === null || kit === undefined) return null;
  return loop.newerRelease ?? (() => newerRelease({ exec: loop.exec, kit, running: loop.version }));
}

/**
 * Drains the runner once the kit's `origin/main` carries a newer release (bug #3620), when it was told to exit
 * for one; an update its checkout would not take is printed once, and the runner carries on.
 */
function lookForUpdate(loop: Loop): void {
  const found = releaseCheck(loop)?.() ?? null;
  if (found === null) return;
  if (found.held !== undefined) {
    const line = `update to omni v${found.version} held back: ${found.held}`;
    if (loop.held !== line) loop.print(line);
    loop.held = line;
    return;
  }
  loop.print(`omni v${found.version} is out: taking no more jobs${runningNote(loop.running)}`);
  loop.drain(found.version);
}

/** The command that runs omni, read from the job wrapper (`node <omni.mjs> runner job`), or `null` when it does not say. */
function omniOf(wrapper: readonly string[]): readonly string[] | null {
  return wrapper.length > 2 && wrapper.at(-2) === 'runner' && wrapper.at(-1) === 'job' ? wrapper.slice(0, -2) : null;
}

/** How the seat thinks here: on the first Claude account that is not out, picked at each think; or why it cannot. */
function seatThink(loop: Loop, runner: string): Think | string {
  if (loop.seatThink !== undefined) return loop.seatThink;
  const omni = omniOf(loop.wrapper);
  const { askUrl } = loop;
  if (omni === null || askUrl === undefined) return 'the omni command or the Omni page is unknown';
  if (!loop.accounts.accounts.some((account) => account.agent === 'claude')) return 'the runner has no Claude account';
  return (input) => {
    const account = loop.accounts.accounts.find((each) => each.agent === 'claude' && loop.book.stateOf(each.id).state !== 'out');
    if (account === undefined) return Promise.resolve({ tokens: 0, ok: false, line: 'no Claude account of this runner is ready' });
    return claudeThinker({ omni, runner, askUrl, home: loop.home, account: agentAccountOf(account, loop.home) })(input);
  };
}

/** Holds the Supervisor's seat while the workspace places it here (PRD omni-loop-34); nothing for an app without its routes. */
async function seatKeeper(loop: Loop, runner: string, first: Awaited<ReturnType<typeof seatHere>>): Promise<void> {
  const api = loop.api.supervisor;
  if (api === undefined) return;
  await keepSeat({
    api, runner, first, think: seatThink(loop, runner), halt: loop.halt, now: loop.now, sleep: loop.sleep, backoff: { firstMs: loop.firstMs, maxMs: loop.maxMs },
    pollMs: loop.seatPollMs, lookEveryMs: loop.seatLookMs,
    print: (line) => {
      loop.print(line);
    },
    onSeat: (here) => {
      loop.seated = here;
      if (!here) wake(loop);
    },
  });
}

/** What a runner that drained for a newer release exits with: its supervisor pulls, installs and starts it again (bug #3620). */
const UPDATE_EXIT = 75;

/** Runs the runner until it is stopped or refused, or drained for an update: 0 once stopped, 1 when refused, `UPDATE_EXIT` once drained. */
export async function runRunner(options: RunnerOptions): Promise<number> {
  const loop = loopOf(options);
  const runner = await register(loop);
  if (runner !== null) {
    const repos = [...loop.checkouts.keys()].join(', ') || 'no repository';
    loop.print(`runner ${loop.name} registered · ${String(loop.slots)} slot${loop.slots === 1 ? '' : 's'} · ${repos}`);
    const onStop = (): void => {
      if (loop.running > 0) loop.print(`stopping: waiting for ${String(loop.running)} running job${loop.running === 1 ? '' : 's'}`);
    };
    options.stop.addEventListener('abort', onStop, { once: true });
    // The seat is asked for before the slots open, so the seat's slot never opens a `next` it would have to give back.
    const seat = loop.api.supervisor === undefined ? null : await seatHere(loop.api.supervisor, runner, (line) => { loop.print(line); });
    loop.seated = seat !== null;
    // The reporter starts before the slots, so its first sample pauses the runner before any `next`.
    // The slots start last, after the reporter's first sample. Once every slot has ended, so has a drain:
    // the sweep, the reporter and the seat end with it.
    const others = [sweeper(loop), reporter(loop, runner), seatKeeper(loop, runner, seat)];
    const slots = Promise.all(Array.from({ length: loop.slots }, (_, index) => slot(loop, runner, index))).finally(() => {
      loop.drained();
    });
    await Promise.all([...others, slots]).finally(() => {
      options.stop.removeEventListener('abort', onStop);
    });
  }
  const refused = loop.refused();
  if (refused !== null) {
    loop.print(refused);
    return 1;
  }
  if (loop.update !== null && !options.stop.aborted) {
    loop.print(`runner ${loop.name} stopped for omni v${loop.update}: exiting to be updated`);
    return UPDATE_EXIT;
  }
  loop.print(`runner ${loop.name} stopped`);
  return 0;
}

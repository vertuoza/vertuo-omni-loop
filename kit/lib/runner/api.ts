// The runner's side of the Omni app's runner routes (PRD 1830, "The routes"): register, wait on `next`
// for a job, send a job's status, and send the machine's health (PRD 2102). Each call carries the
// sign-in every kit command carries (the kit token `OMNI_TOKEN`, else the sign-in `omni signin` keeps),
// renewed once through the ask client when a call answers 401.
//
// A call fails in one of two ways, and the runner treats them apart:
// - `RunnerUnreachable`: the app did not answer, timed out, or answered 5xx, or the sign-in's renewal failed for
//   another reason than a refusal, in the exchange's own words (bug #3626). The runner backs off and tries again,
//   and its running jobs keep going.
// - `RunnerRefused`: the app refused the sign-in (`no sign-in (omni setup-token)`) or the call
//   (`refused (<status>)`, a 404 once the routes are gone). The runner stops.
// A health report's failure, either way, stops nothing: the runner prints one line and carries on.
// A job report the app answers 409 is not a refusal: the job ended meanwhile (cancelled, or failed as
// `runner lost`), so the runner stops that job alone, as for a cancel. The app's words come with it, so the
// runner tells a lost job, whose resume holds its claims (PRD 2809), from a cancelled one.
//
// A resume's claim (PRD 2809, s5) carries its chain and the saves it left (`resume.claim.ts`), and the runner's
// `checkpoints` calls send a save, record it, and download a portable one, through its signed link alone.
//
// A job that runs as the Omni GitHub App (PRD 2433) asks `githubToken` for a fresh installation token
// before the one it holds runs out; a reply the runner cannot read is a refusal, never a token.
//
// The Supervisor's seat (PRD omni-loop-34, s4) is a third client, `supervisorApi`: the runner asks whether its workspace
// placed the seat on it, and the seat waits on its own `next`, checks in with its tokens and calls the six tools' routes,
// each with the runner's sign-in and `?runner=<id>` (the app reads the seat's workspace from that runner alone). A 403 or
// 404 on the seat's own reads means the seat is not (or no longer) on this runner, never a refused sign-in.
//
// A job's questions (PRD 2255) are the other client here, `jobQuestionsApi`: `omni runner ask` and
// `omni runner answers` run inside a job's session, not in the runner, and what they print is the app's own
// words, so a refusal there carries the app's `error` rather than `refused (<status>)` alone. Those commands
// give their client `retries` (`../ask/retry.ts`, bug #3626): a call that may pass (no reply, a timeout, a 5xx,
// a 429) is sent again within the command's budget, the kit token's exchange included, so one slow reply no
// longer stops a bug fix. The runner's own clients get none: the runner has its own backoff.
import { z } from 'zod';
import { askClient } from '../ask/client.ts';
import type { Fetch, TokenStore } from '../ask/client.ts';
import { passingStatus, retrying } from '../ask/retry.ts';
import type { Retries, Tried } from '../ask/retry.ts';
import { field, jsonObject } from '../ask/schema.ts';
import type { JsonObject } from '../ask/schema.ts';
import type { IssueNumber, PrdNumber } from '../ids.ts';
import type { CheckpointManifest } from './checkpoint.manifest.ts';
import { FleetMessagesSchema } from './fleet-messages.ts';
import type { FleetMessage } from './fleet-messages.ts';
import { ResumeClaimSchema } from './resume.claim.ts';
import type { ResumeClaim } from './resume.claim.ts';
import type { DesignHold } from './design-ready.ts';
import type { Sample } from './health.ts';
import type { JobMission } from './line.ts';
import type { BugFixEnding, CiWait, RunOutcome } from './log.ts';
import type { JobQuestionList } from './questions.ts';
import type { MachineTokens, TokenCounts } from './tokens.ts';
import type { JobPart } from './turnover.ts';

/** The line a refused sign-in stops the runner on. */
const NO_SIGN_IN = 'no sign-in (omni setup-token)';

/** How long a call waits, `next` aside. */
const CALL_MS = 10_000;
/** How long a `next` waits: the app holds it up to 40 s. */
const NEXT_MS = 65_000;
/** How long a health report waits: past the slowest seen, 16.8 s (#2621). The next one goes out once it ends. */
const HEALTH_MS = 20_000;

export class RunnerUnreachable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunnerUnreachable';
  }
}

export class RunnerRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RunnerRefused';
  }
}

/** The app refused to record a job's portable save because the job's save is already in the bucket (409, #3550). */
export class SaveHeld extends RunnerRefused {
  constructor(message: string) {
    super(message);
    this.name = 'SaveHeld';
  }
}

/** What `register` answers: the runner's id. */
const RegisteredSchema = z.object({ id: z.union([z.string().min(1), z.number()]).transform(String) });

/**
 * The GitHub App a key's job runs as (PRD 2433): an installation token, when it expires, and the app's
 * bot, its login (`<slug>[bot]`) and its email. A `github` that holds less than all four never reads as
 * none: the job is not handed over, so no machine account runs it.
 */
const GithubGrantSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'a date'),
  login: z.string().min(1),
  email: z.string().min(1),
});

/** A fresh token of a job's GitHub App (PRD 2433, s3): what `POST /api/runners/jobs/<id>/github-token` answers. */
const FreshTokenSchema = z.object({ token: GithubGrantSchema.shape.token, expiresAt: GithubGrantSchema.shape.expiresAt });

/** A job `next` hands over. `allowedSkills` are the skills of its repository's own an owner allowed,
 * read when it was claimed (PRD 2313): an older app sends none, and the job allows none, as before.
 * `github` is the app a key's job runs as and `sentByKey` the key's name (PRD 2433): an older app sends
 * neither, and the job reads as a person's. */
const JobSchema = z.object({
  id: z.union([z.string().min(1), z.number()]).transform(String),
  line: z.string(),
  repo: z.string(),
  sentBy: z.string().nullish().transform((value) => value ?? null),
  allowedSkills: z.array(z.string()).nullish().transform((value) => value ?? []),
  github: GithubGrantSchema.nullish().transform((value) => value ?? null),
  sentByKey: z.string().nullish().transform((value) => value ?? null),
  // A resume's attempt, chain and saves (PRD 2809, s5): an older app sends none, and one the runner cannot read is
  // none too, so the job still runs, starting over from what GitHub holds.
  resume: ResumeClaimSchema.nullish().catch(null).transform((value) => value ?? null),
  // The mission that sent it, by its level (PRD 2896 s12): the PM's skills run on a job of a mission at `alone` only. An older app
  // sends none, and the job belongs to no mission: a PM skill is refused on it.
  mission: z.object({ level: z.string() }).nullish().catch(null).transform((value) => value ?? null),
  // The fleet messages a mission job carries (PRD 3107 s3): an older app sends none, and a list the runner cannot read is none too,
  // so the job still runs and its session prints no `From your people` block.
  messages: FleetMessagesSchema.nullish().catch(null).transform((value) => value ?? []),
});

/** A job as the runner reads it: its id, its line, its repository (`owner/name`), who sent it, the
 * repository's own skills it may run, the GitHub App it runs as, the API key that sent it, and, for a resume, its chain
 * (absent or `null` for any other job), and the mission that sent it, by its level (absent or `null` for a job no mission sent). */
export type RunnerJob = Omit<z.output<typeof JobSchema>, 'resume' | 'mission' | 'messages'> & {
  resume?: ResumeClaim | null | undefined; mission?: JobMission | undefined; messages?: readonly FleetMessage[] | undefined;
};

/** What a job update answers: whether a cancel waits. */
const UpdatedSchema = z.object({ cancel: z.boolean().optional() }).loose();

/** What a job update answers the runner: whether to stop the job, and, when the app refused it as ended (409), the app's words. */
export type Updated = { cancel: boolean; ended?: string };

/** A job's status as the runner reports it. */
export type JobUpdate = {
  status: 'running' | 'done' | 'failed' | 'cancelled';
  logTail?: string;
  /** The number of the first of `lines`: its 1-based line number in the job's log (PRD 1904). */
  from?: number;
  /** The log's lines after the runner's cursor, sent with `from` or not at all. */
  lines?: string[];
  prUrl?: string | null;
  exitCode?: number | null;
  reason?: string | null;
  /** The tokens the job's transcripts hold, sub-agents included (PRD 2102): numbers only. `null` on the report that ends a job whose agent gave no count (PRD 3001). */
  tokens?: TokenCounts | null;
  /** The claims the runner released once the job ended (PRD 2175): their pull requests' numbers, at most 50. */
  released?: number[];
  /** Why releasing them failed, at most 200 characters, or `null` when nothing failed (PRD 2175). */
  releaseError?: string | null;
  /**
   * What a done `/omni:yolo` or `/omni:yolo-fix` job's hand-off ended on (PRD 2223), or the word a done
   * `/omni:bug-fix` or `/omni:mega-bug-fix` job's `Outcome:` line gave (PRD 2425); never sent for any other job.
   */
  outcome?: RunOutcome | BugFixEnding | null;
  /** What a done bug fix parked on, from its `Waiting for CI:` line (PRD 3480): sent with the outcome `waiting-ci` only, never otherwise. */
  ciWait?: CiWait;
  /** The pull request a done bug fix proved had already fixed the bug, from its `Fixed by:` line (PRD 2425); left out when it names none. */
  fixedBy?: string;
  /** The pull requests a bug fix's log names with a `PR:` line, of any repository, in order, at most 50 (PRD 2425): sent done or failed, left out when it names none. */
  prs?: string[];
  /** The problems a done bug fix saw and did not fix, from its `Follow-up:` lines, at most 5 (PRD 2508); left out when it names none. */
  followUps?: { repos: string[]; summary: string }[];
  /** The PRD's slices merged and its slices in all, read from its board when a job ended `stopped` (PRD 2375); left out when the board cannot be read. */
  slicesMerged?: number;
  slicesTotal?: number;
  /** The job's runs, one per account it ran on, in order (PRD 2537): its agent, model, account, times, tokens and how each ended. */
  parts?: JobPart[];
  /** The provider limit a failed job met with no account left to take it over (PRD 2949): the earliest reset among its runner's accounts, `guessed` when the runner guessed it. */
  limit?: { resetsAt: string; guessed: boolean };
};

/** The limits a runner pauses at (PRD 2102): memory used above, in percent; disk free below, in GB; load above, times its cores. */
export type HealthLimits = { maxMemory: number; minDiskGb: number; maxLoad: number };

/** One account of the runner as the health report names it (PRD 2537): its id, its agent, its state and, when out, until when. Nothing else of it leaves the machine. */
export type AccountReport = { id: string; agent: string; state: 'ready' | 'active' | 'out'; resetsAt?: string };

/**
 * A health report: the machine's sample, why it is paused and at which limits, its tokens of the last 5 h and today, its
 * accounts' states, and the repositories it holds back on their design doctor (PRD omni-loop-38), each `{repo, check, fix}`,
 * secrets masked, 50 at most, sent only by a runner that holds a repository wired to a design system. Numbers, states and
 * those holds only.
 */
export type HealthReport = Sample & { paused?: string | null; limits?: HealthLimits; tokens?: MachineTokens; accounts?: AccountReport[]; designHolds?: DesignHold[] };

/**
 * What the runner says about itself when it registers. `githubApp` says it can run a job as an API key's
 * GitHub App (PRD 2433): the app hands a job of a key with an app only to a runner that said so.
 */
export type Registration = { name: string; slots: number; repos: string[]; version: string; githubApp: boolean };

export type RunnerApi = {
  register(registration: Registration): Promise<{ id: string }>;
  /** The job claimed for `runner`, or `null` when the hold ended with none. */
  next(runner: string, signal?: AbortSignal): Promise<RunnerJob | null>;
  /** Sends a job's report: a 409 (the job ended on the app: cancelled, or lost and resumed elsewhere) stops it, with the app's words. */
  update(job: string, update: JobUpdate): Promise<Updated>;
  /** Sends the machine's health: throws `RunnerUnreachable` or `RunnerRefused` as every call, and the runner only prints it. */
  health(runner: string, report: HealthReport): Promise<void>;
  /**
   * A fresh token of the GitHub App job `job` runs as (PRD 2433, s3), `POST /api/runners/jobs/<id>/github-token`,
   * with the runner's own sign-in. Throws `RunnerRefused` with the app's own words, or `RunnerUnreachable`.
   */
  githubToken(job: string): Promise<{ token: string; expiresAt: string }>;
  /** A job's save (PRD 2809): its upload, its record and a resume's download. None, the runner keeps every save on its disk. */
  checkpoints?: (CheckpointApi & CheckpointDownload) | undefined;
  /** The Supervisor's routes (PRD omni-loop-34): none, the runner never holds the seat and opens every slot. */
  supervisor?: SupervisorApi | undefined;
};

/** A runner of the workspace, as the terminal reads it (`GET /api/runners?repo=`). */
const KitRunnerSchema = z.object({
  id: z.string(),
  name: z.string(),
  fleet: z.string().nullable(),
  state: z.enum(['online', 'busy', 'offline']),
  used: z.number(),
  slots: z.number(),
  repos: z.array(z.string()),
});
export type KitRunner = z.output<typeof KitRunnerSchema>;

/** A PRD's job, as the terminal follows it (`GET /api/runners/jobs?repo=&prd=`). */
const PrdJobSchema = z.object({
  id: z.string(),
  line: z.string(),
  status: z.enum(['queued', 'claimed', 'running', 'done', 'failed', 'cancelled']),
  runner: z.string().nullable(),
  prUrl: z.string().nullable(),
  exitCode: z.number().nullable(),
  reason: z.string().nullable(),
  // A bug fix (PRD 2425) has outcomes of its own, which a PRD's follower has no word for: they, and any word
  // that comes later, read as none, so one such job never makes a whole list unreadable. `review` and
  // `changes` are the Reviewer's hand-offs (PRD 2871).
  outcome: z.enum(['answers', 'held', 'ready', 'human', 'stopped', 'review', 'changes']).nullable().optional().catch(null).transform((value) => value ?? null),
  queuedAt: z.string(),
});
export type PrdJob = z.output<typeof PrdJobSchema>;

/**
 * A read of a job's live lines (`GET /api/runners/jobs/<id>/lines?after=`): the lines are numbered. `line`, `reason` and `logTail`
 * (the job's line, why it ended, and its tail when it holds no line) read as null from an app that answers none (bug #3330).
 */
const JobLinesSchema = z.object({
  status: PrdJobSchema.shape.status,
  lines: z.array(z.object({ seq: z.number(), text: z.string() })),
  more: z.boolean(),
  line: z.string().nullish().transform((value) => value ?? null),
  reason: z.string().nullish().transform((value) => value ?? null),
  logTail: z.string().nullish().transform((value) => value ?? null),
});
export type JobLinesRead = z.output<typeof JobLinesSchema>;

/** Where a job goes: any runner of the workspace, a fleet's, or one runner (by its id). */
export type SendTarget = { kind: 'any' } | { kind: 'fleet'; fleet: string } | { kind: 'runner'; runner: string };

/** The reads and the send the terminal makes with its own sign-in (PRD 2251). */
export type KitReads = {
  /** The runners of `repo`'s workspace. */
  runners(repo: string): Promise<KitRunner[]>;
  /** `prd`'s jobs in `repo`, newest first. */
  prdJobs(repo: string, prd: PrdNumber): Promise<PrdJob[]>;
  /** The lines of job `job` after sequence number `after`. */
  lines(job: string, after: number): Promise<JobLinesRead>;
  /** Queues `line` for `repo`, a child job under its lead `parent` when given (PRD omni-loop-36 s4); answers the job's id. A refusal
   * throws `RunnerRefused` with the app's words. */
  send(request: { line: string; repo: string; target: SendTarget; parent?: string }): Promise<{ id: string }>;
  /** Cancels job `job` as its sender or a workspace owner (a lead's child no slot took, PRD omni-loop-36 s7). A refusal throws
   * `RunnerRefused` with the app's words. */
  cancel(job: string): Promise<void>;
};

/** What a running job asks the person (PRD 2255): the issue its skill stopped on, why it stopped, and the questions. */
export type JobQuestions = { issue: IssueNumber; lead: string; questions: JobQuestionList };

export type JobQuestionsApi = {
  /** Stores a running job's questions: throws `RunnerRefused` with the app's own words, or `RunnerUnreachable`. */
  ask(job: string, request: JobQuestions): Promise<void>;
  /** A job's row of questions as the app answers it (the answers once given): throws as `ask` does. */
  answers(job: string): Promise<JsonObject>;
  /** What a parked bug fix waits on and the minutes since it parked, as the app answers it (PRD 3480): throws as `ask` does, a job that did not park included. */
  ciWait(job: string): Promise<JsonObject>;
};

const timedOut = (error: unknown): boolean => typeof error === 'object' && error !== null && 'name' in error && error.name === 'TimeoutError';

/** A refusal in the app's own words (its `error`, on one line), else `refused (<status>)`. */
function refusalWords(status: number, body: unknown): string {
  const words = field(body, 'error');
  const line = typeof words === 'string' ? words.replace(/\s+/g, ' ').trim() : '';
  return line === '' ? `refused (${String(status)})` : line;
}

/** Whether a call with `words` throws the app's own words: a refusal below 500 but a 401, and none of `allow`. */
function inWords(response: Response, { words, allow = [] }: { words?: true; allow?: readonly number[] }): boolean {
  return words === true && response.status !== 401 && response.status < 500 && !response.ok && !allow.includes(response.status);
}

/** `response` when it may be read: a refused sign-in, a 5xx and any other refusal but `allow` throw. */
function checked(response: Response, what: string, allow: readonly number[] = []): Response {
  if (response.status === 401 || (response.status === 403 && !allow.includes(403))) throw new RunnerRefused(NO_SIGN_IN);
  if (response.status >= 500) throw new RunnerUnreachable(`${what}: ${String(response.status)}`);
  if (!response.ok && !allow.includes(response.status)) throw new RunnerRefused(`refused (${String(response.status)})`);
  return response;
}

/** `retries`: the command's tries again (`../ask/retry.ts`), given only to a client whose calls may be sent twice; none, each call is sent once. */
type Wiring = { askUrl: string; tokens: TokenStore; fetch: Fetch; retries?: Retries | undefined };

/** Whether a try may pass if sent again: no reply or a timeout (`RunnerUnreachable`), or a 5xx or a 429. */
const passing = (tried: Tried<Response>): boolean => ('error' in tried ? tried.error instanceof RunnerUnreachable : passingStatus(tried.value.status));

/** The calls every client here makes: the sign-in on each, renewed once when a call answers 401, and a timeout. */
function transport({ askUrl, tokens, fetch, retries }: Wiring) {
  const root = askUrl.replace(/\/+$/, '');
  const host = new URL(askUrl).host;
  const client = askClient({ baseUrl: root, host, tokens, fetch, retries });
  const segment = (value: string): string => encodeURIComponent(value);

  /** The renewed access token: a refusal stops on `NO_SIGN_IN`, any other failure is unreachable in the exchange's own words. */
  async function renewed(): Promise<string> {
    const result = await client.renewal();
    if (result.outcome === 'refused') throw new RunnerRefused(NO_SIGN_IN);
    if (result.outcome === 'failed') throw new RunnerUnreachable(result.line);
    const fresh = tokens.read(host)?.access_token;
    if (!fresh) throw new RunnerRefused(NO_SIGN_IN);
    return fresh;
  }

  /** The call each response answers, and its caller's signal: a body cut while it is read is that call's fault (#3575). */
  const sent = new WeakMap<Response, { what: string; signal: AbortSignal | undefined }>();

  async function send(method: string, path: string, token: string, { body, timeoutMs, signal }: { body?: unknown; timeoutMs: number; signal?: AbortSignal | undefined }): Promise<Response> {
    const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetch(`${root}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      sent.set(response, { what: `${method} ${path}`, signal });
      return response;
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new RunnerUnreachable(`${method} ${path}: ${timedOut(error) ? 'timed out' : 'unreachable'}`);
    }
  }

  /**
   * The reply's JSON, `{}` when it is empty or not JSON. The call's timeout also bounds reading the body: a body
   * cut while it is read is the call timed out (or unreachable), never an app that answered nothing (#3575).
   */
  async function json(response: Response): Promise<unknown> {
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      const made = sent.get(response);
      if (made?.signal?.aborted) throw error;
      throw new RunnerUnreachable(`${made?.what ?? 'the reply'}: ${timedOut(error) ? 'timed out' : 'unreachable'}`);
    }
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return {};
    }
  }

  /**
   * A 2xx response: a 401 renews the sign-in once and tries again. With `words`, any other refusal below 500
   * (a 403 included) throws the app's own words, as `refusalWords` reads them.
   */
  async function call(method: string, path: string, options: { body?: unknown; timeoutMs?: number; signal?: AbortSignal | undefined; allow?: readonly number[]; words?: true } = {}): Promise<Response> {
    const timeoutMs = options.timeoutMs ?? CALL_MS;
    const tried = (token: string) => retrying(() => send(method, path, token, { ...options, timeoutMs }), passing, retries);
    const held = tokens.read(host)?.access_token;
    let response = await tried(held ? held : await renewed());
    if (response.status === 401) response = await tried(await renewed());
    if (inWords(response, options)) {
      throw new RunnerRefused(refusalWords(response.status, await json(response)));
    }
    return checked(response, `${method} ${path}`, options.allow);
  }

  return { call, json, segment };
}

/** A 403 on a read is a repository outside the workspace, not a refused sign-in. */
function forbidden(response: Response): Response {
  if (response.status === 403) throw new RunnerRefused('refused (403: this repository is not in your workspace)');
  return response;
}

export function runnerApi(wiring: Wiring): RunnerApi & KitReads {
  const { call, json, segment } = transport(wiring);
  return {
    checkpoints: checkpointApi(wiring),
    supervisor: supervisorApi(wiring),
    async register(registration) {
      const reply = RegisteredSchema.safeParse(await json(await call('POST', '/api/runners/register', { body: registration })));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no runner id)');
      return reply.data;
    },
    async next(runner, signal) {
      const response = await call('GET', `/api/runners/next?${new URLSearchParams({ runner })}`, { timeoutMs: NEXT_MS, signal });
      if (response.status === 204) return null;
      const job = JobSchema.safeParse(await json(response));
      return job.success ? job.data : null;
    },
    async update(job, update) {
      const response = await call('POST', `/api/runners/jobs/${segment(job)}`, { body: update, allow: [409] });
      if (response.status === 409) return { cancel: true, ended: refusalWords(409, await json(response)) };
      const reply = UpdatedSchema.safeParse(await json(response));
      return { cancel: reply.success && reply.data.cancel === true };
    },
    async health(runner, report) {
      // A 403 is another owner's runner, not a refused sign-in: it is named as the refusal it is.
      const response = await call('POST', `/api/runners/${segment(runner)}/health`, { body: report, timeoutMs: HEALTH_MS, allow: [403] });
      if (response.status === 403) throw new RunnerRefused('refused (403)');
    },
    async githubToken(job) {
      // A refusal is the app's own words (a job that ended more than 10 minutes ago, another runner's job): they are the reason the job ends on.
      const reply = FreshTokenSchema.safeParse(await json(await call('POST', `/api/runners/jobs/${segment(job)}/github-token`, { words: true })));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no token)');
      return reply.data;
    },
    async runners(repo) {
      const reply = z.object({ runners: z.array(KitRunnerSchema) }).safeParse(await json(await call('GET', `/api/runners?${new URLSearchParams({ repo })}`, { allow: [403] }).then(forbidden)));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no runners)');
      return reply.data.runners;
    },
    async prdJobs(repo, prd) {
      const query = new URLSearchParams({ repo, prd: String(prd) });
      const reply = z.object({ jobs: z.array(PrdJobSchema) }).safeParse(await json(await call('GET', `/api/runners/jobs?${query}`, { allow: [403] }).then(forbidden)));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no jobs)');
      return reply.data.jobs;
    },
    async lines(job, after) {
      const reply = JobLinesSchema.safeParse(await json(await call('GET', `/api/runners/jobs/${segment(job)}/lines?after=${String(after)}`)));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no lines)');
      return reply.data;
    },
    async send(request) {
      const response = await call('POST', '/api/runners/jobs', { body: request, allow: [400, 403, 404, 409] });
      if (!response.ok) {
        const error = z.object({ error: z.string() }).safeParse(await json(response));
        throw new RunnerRefused(error.success ? error.data.error : `refused (${String(response.status)})`);
      }
      const reply = z.object({ job: z.object({ id: z.union([z.string().min(1), z.number()]).transform(String) }) }).safeParse(await json(response));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no job)');
      return { id: reply.data.job.id };
    },
    async cancel(job) {
      await call('POST', `/api/runners/jobs/${segment(job)}/cancel`, { words: true });
    },
  };
}

/** A signed link to upload one save's bundle to (PRD 2809, s4): its path in the bucket, the link, and when it stops working. */
const CheckpointLinkSchema = z.object({
  path: z.string().min(1),
  url: z.url({ protocol: /^https?$/ }),
  expiresAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'a date'),
});
export type CheckpointLink = z.output<typeof CheckpointLinkSchema>;

/** A save as the app recorded it: its id, its kind and until when it is kept. */
const RecordedSaveSchema = z.object({ id: z.string().min(1), kind: z.enum(['portable', 'local']), keepUntil: z.string() });
export type RecordedSave = z.output<typeof RecordedSaveSchema>;

/** What the runner records of a save: a portable one at the path its bundle was uploaded to, or a local one. */
export type SaveRecord = { kind: 'portable'; path: string; manifest: CheckpointManifest } | { kind: 'local'; manifest: CheckpointManifest };

export type CheckpointApi = {
  /** A signed upload link for a bundle of `bytes` (`POST /api/runners/jobs/<id>/checkpoint`): throws `RunnerRefused` with the app's words, or `RunnerUnreachable`. */
  link(job: string, bytes: number): Promise<CheckpointLink>;
  /** Sends the bundle to the link, with no sign-in: the link is the permission. A storage that refuses throws `RunnerRefused`; one out of reach, `RunnerUnreachable`. */
  upload(link: CheckpointLink, bundle: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Records the save's manifest: throws as `link` does, `SaveHeld` when the app holds the job's save already (409). */
  record(job: string, save: SaveRecord): Promise<RecordedSave>;
};

/** A resume's fetch of a portable save (PRD 2809, s5). */
export type CheckpointDownload = {
  /** The bundle at a signed download link, with no sign-in: the link is the permission. Throws `RunnerRefused` on a refusal, `RunnerUnreachable` out of reach. */
  download(url: string): Promise<Uint8Array>;
};

/** How long a bundle's upload, or its download, may take: 100 MB on a slow line. */
const UPLOAD_MS = 10 * 60_000;

/**
 * A job's save (PRD 2809, s4): the app's `POST /api/runners/jobs/<job>/checkpoint`, with the runner's sign-in, first for
 * a signed upload link, then to record the manifest; between them the bundle goes to the link itself, with no
 * sign-in, so the runner's token never reaches the storage.
 */
export function checkpointApi(wiring: Wiring): CheckpointApi & CheckpointDownload {
  const { call, json, segment } = transport(wiring);
  const route = (job: string): string => `/api/runners/jobs/${segment(job)}/checkpoint`;
  /** A call to a signed link of the storage, with no sign-in: its answer once 2xx; a refusal throws `RunnerRefused`, a storage out of reach `RunnerUnreachable`. */
  const storage = async (url: string, init: RequestInit): Promise<Response> => {
    let response: Response;
    try {
      response = await wiring.fetch(url, { ...init, signal: AbortSignal.timeout(UPLOAD_MS) });
    } catch (error) {
      throw new RunnerUnreachable(timedOut(error) ? 'the storage timed out' : 'the storage is unreachable');
    }
    if (response.status >= 500) throw new RunnerUnreachable(`the storage answered ${String(response.status)}`);
    if (!response.ok) throw new RunnerRefused(`the storage refused the bundle (${String(response.status)})`);
    return response;
  };
  return {
    async download(url) {
      return new Uint8Array(await (await storage(url, { method: 'GET' })).arrayBuffer());
    },
    async link(job, bytes) {
      const reply = CheckpointLinkSchema.safeParse(await json(await call('POST', route(job), { body: { step: 'link', bytes }, words: true })));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no link)');
      return reply.data;
    },
    async upload(link, bundle) {
      await storage(link.url, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-upsert': 'false' }, body: bundle });
    },
    async record(job, save) {
      const response = await call('POST', route(job), { body: { step: 'record', ...save }, words: true, allow: [409] });
      if (response.status === 409) throw new SaveHeld(refusalWords(409, await json(response)));
      const reply = RecordedSaveSchema.safeParse(await json(response));
      if (!reply.success) throw new RunnerRefused('refused (the app answered no save)');
      return reply.data;
    },
  };
}

/**
 * A job's questions (PRD 2255): the app's `POST` and `GET /api/runners/jobs/<job>/questions`, with the runner's sign-in;
 * and what a parked bug fix waits on (PRD 3480), `GET /api/runners/jobs/<job>/ci-wait`, which its continuation reads.
 */
export function jobQuestionsApi(wiring: Wiring): JobQuestionsApi {
  const { call, json, segment } = transport(wiring);
  const route = (job: string): string => `/api/runners/jobs/${segment(job)}/questions`;
  return {
    async ask(job, request) {
      await call('POST', route(job), { body: request, words: true });
    },
    async answers(job) {
      const reply = jsonObject(await json(await call('GET', route(job), { words: true })));
      if (reply === null || !Array.isArray(reply['questions'])) throw new RunnerRefused('refused (the app answered no questions)');
      return reply;
    },
    async ciWait(job) {
      const reply = jsonObject(await json(await call('GET', `/api/runners/jobs/${segment(job)}/ci-wait`, { words: true })));
      if (reply === null || jsonObject(reply['ciWait']) === null || typeof reply['minutes'] !== 'number') throw new RunnerRefused('refused (the app answered no park)');
      return reply;
    },
  };
}

// ── The Supervisor's seat (PRD omni-loop-34, s4) ──────────────────────────────────────────────────────────────────

/** The seat as the app answers it: who placed it, whether an owner paused it, its daily limit and today's (UTC) tokens. */
// `thinking` is false past the daily limit: the seat checks in without thinking until midnight.
const SeatSchema = z.object({
  workspace: z.string(), runner: z.string(), paused: z.boolean(), thinking: z.boolean(),
  dailyTokens: z.number(), tokensToday: z.number(), missedLooks: z.number(), lastLookAt: z.string().nullable(),
});
export type SupervisorSeat = z.output<typeof SeatSchema>;

/** What woke a held `next`: the app's time, and the signals opened, owners' messages and presses since `since`. */
const WakeSchema = z.object({ at: z.string(), wake: z.object({ signals: z.number(), messages: z.number(), presses: z.number() }), seat: SeatSchema });
export type SeatWake = z.output<typeof WakeSchema>;

const SignalSchema = z.object({
  id: z.string(), fingerprint: z.string(), check: z.string(), kind: z.string(), checkLine: z.string(), finding: z.string().nullable(),
}).loose();
export type SeatSignal = z.output<typeof SignalSchema>;

const FindingSchema = z.object({
  id: z.string(), fingerprint: z.string().nullable(), kind: z.enum(['stuck', 'bug', 'health']), severity: z.enum(['high', 'medium']), title: z.string(),
  checkLine: z.string().nullable(), explanation: z.string().nullable(), lookedAt: z.string().nullable(), state: z.string(),
}).loose();
export type SeatFinding = z.output<typeof FindingSchema>;

const SnapshotJobSchema = z.object({
  id: z.string(), line: z.string(), status: z.string(), runningAt: z.string().nullable(), endedAt: z.string().nullable(),
}).loose();
export type SeatJob = z.output<typeof SnapshotJobSchema>;

/** What the seat reads on a look: the parts it acts on typed, everything else kept as the app sent it. */
const SnapshotSchema = z.object({
  at: z.string(), seat: SeatSchema, signals: z.array(SignalSchema), findings: z.array(FindingSchema), jobs: z.array(SnapshotJobSchema),
  runners: z.array(z.unknown()), missions: z.array(z.unknown()),
});
export type SeatSnapshot = z.output<typeof SnapshotSchema>;

/** A thread's message as the seat reads it: the fields it acts on, the rest of the contract's shape kept as sent. */
const MessageSchema = z.object({
  id: z.string(), at: z.string(), body: z.string(), kind: z.enum(['owner', 'supervisor', 'result']),
  by: z.string().nullable(), finding: z.string().nullable(), replyTo: z.string().nullable(),
}).loose();
export type SeatMessage = z.output<typeof MessageSchema>;

const NoteSchema = z.object({ id: z.string(), scope: z.enum(['short', 'long']), line: z.string(), createdAt: z.string() }).loose();
export type SeatNote = z.output<typeof NoteSchema>;

/** A finding the seat raises, as the app's Supervisor contract takes it. */
export type SeatRaise = {
  kind: 'stuck' | 'bug' | 'health';
  severity: 'high' | 'medium';
  title: string;
  signals?: string[] | undefined;
  fingerprint?: string | undefined;
  evidence?: unknown[] | undefined;
  explanation: string;
  suggestions?: { action: string; label: string; target: Record<string, unknown> }[] | undefined;
};
const RaisedSchema = z.object({ finding: FindingSchema, raised: z.boolean(), notified: z.boolean() });
export type SeatRaised = z.output<typeof RaisedSchema>;

/** The seat's answer in a thread: signed Supervisor · agent on the page. */
export type SeatAnswer = { finding: string | null; body: string; replyTo?: string | undefined; remembered?: string | undefined; tokens?: number | undefined };

const LinesSchema = z.object({ lines: z.array(z.object({ seq: z.number(), text: z.string(), at: z.string() })) });

export type SupervisorApi = {
  /** The seat when this runner holds it, else `null` (a 403 or 404: no seat here, or an app without the routes). */
  seat(runner: string): Promise<SupervisorSeat | null>;
  /** The seat's look, held up to 40 s: what woke it, `null` when nothing came, `moved` once the seat left this runner. */
  next(runner: string, since: string | null, signal?: AbortSignal): Promise<SeatWake | null | 'moved'>;
  /** Checks in with the tokens used since the last check-in: they count on today's (UTC) total. */
  checkIn(runner: string, tokens: number): Promise<SupervisorSeat>;
  snapshot(runner: string): Promise<SeatSnapshot>;
  lines(runner: string, job: string, after: number): Promise<z.output<typeof LinesSchema>['lines']>;
  findings(runner: string, open: boolean): Promise<SeatFinding[]>;
  memory(runner: string, scope: 'short' | 'long' | null): Promise<SeatNote[]>;
  remember(runner: string, note: { scope: 'short' | 'long'; line: string; cites: string[] }): Promise<SeatNote>;
  raise(runner: string, raise: SeatRaise): Promise<SeatRaised>;
  /** A thread: the general one with `finding` null. */
  messages(runner: string, finding: string | null, after: string | null): Promise<SeatMessage[]>;
  answer(runner: string, answer: SeatAnswer): Promise<SeatMessage>;
};

/** How long a seat's `next` waits: the app holds it up to 40 s. */
const SEAT_NEXT_MS = 65_000;

/**
 * The Supervisor's routes with the runner's sign-in (PRD omni-loop-34, s4). Every call names the runner; a refusal of a
 * tool's call carries the app's own words, which the model reads back as the tool's answer.
 */
export function supervisorApi(wiring: Wiring): SupervisorApi {
  const { call, json } = transport(wiring);
  const query = (values: Record<string, string | null>): string =>
    new URLSearchParams(Object.entries(values).flatMap(([key, value]) => (value === null ? [] : [[key, value]]))).toString();
  const read = async <T>(schema: z.ZodType<T>, response: Response, what: string): Promise<T> => {
    const reply = schema.safeParse(await json(response));
    if (!reply.success) throw new RunnerRefused(`refused (the app answered no ${what})`);
    return reply.data;
  };
  const get = (path: string, values: Record<string, string | null>) => call('GET', `/api/supervisor/${path}?${query(values)}`, { words: true });
  const post = (path: string, runner: string, body: unknown) => call('POST', `/api/supervisor/${path}?${query({ runner })}`, { body, words: true });
  return {
    async seat(runner) {
      const response = await call('GET', `/api/supervisor/seat?${query({ runner })}`, { allow: [403, 404] });
      if (!response.ok) return null;
      return (await read(z.object({ seat: SeatSchema.nullable() }), response, 'seat')).seat;
    },
    async next(runner, since, signal) {
      const response = await call('GET', `/api/supervisor/next?${query({ runner, since })}`, { timeoutMs: SEAT_NEXT_MS, signal, allow: [403, 404] });
      if (response.status === 403 || response.status === 404) return 'moved';
      if (response.status === 204) return null;
      return read(WakeSchema, response, 'look');
    },
    async checkIn(runner, tokens) {
      return (await read(z.object({ seat: SeatSchema }), await post('seat', runner, { tokens }), 'seat')).seat;
    },
    async snapshot(runner) {
      return read(SnapshotSchema, await get('snapshot', { runner }), 'snapshot');
    },
    async lines(runner, job, after) {
      return (await read(LinesSchema, await get('lines', { runner, job, after: String(after) }), 'lines')).lines;
    },
    async findings(runner, open) {
      return (await read(z.object({ findings: z.array(FindingSchema) }), await get('findings', { runner, state: open ? 'open' : 'done' }), 'findings')).findings;
    },
    async memory(runner, scope) {
      return (await read(z.object({ notes: z.array(NoteSchema) }), await get('memory', { runner, scope }), 'notes')).notes;
    },
    async remember(runner, note) {
      return (await read(z.object({ note: NoteSchema }), await post('memory', runner, note), 'note')).note;
    },
    async raise(runner, raise) {
      return read(RaisedSchema, await post('findings', runner, raise), 'finding');
    },
    async messages(runner, finding, after) {
      return (await read(z.object({ messages: z.array(MessageSchema) }), await get('messages', { runner, finding, after }), 'messages')).messages;
    },
    async answer(runner, answer) {
      return (await read(z.object({ message: MessageSchema }), await post('messages', runner, answer), 'message')).message;
    },
  };
}

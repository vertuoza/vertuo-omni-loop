import type { Board, Job, JobQuestions, Runner, StoredOutcome, Target } from '../runners.contract';
import { outagePause } from 'omni-loop/kit/lib/outage/outage.ts';
import { lossOf } from './loss';
import type { SeatOnPage } from './seat';

type RunnerHealth = NonNullable<Runner['health']>;

/** What a job ended on, as the page's rules read it: the words the board sends, and the ones a bug fix's own end is stored as (PRD 2425). */
type Ended = StoredOutcome | null | undefined;

// The Runners page's words (PRD 1830 s3), from the board the service reads: pure, so each runner state
// and each job status is tested without a page. A runner reads Online, Busy, or Offline with when it
// was last seen; a job reads Queued, Running with its time, Done, Failed with its reason (Runner lost,
// Timeout, its exit code, or its runner's words under it), or Cancelled. Cancel shows on a queued or running job, Send again on a
// failed, cancelled or expired one (PRD omni-loop-35), sent again to where it first went.

/** A fleet a runner may be given to: its key (`teams.name`) and the label the app shows. */
export type Fleet = { name: string; label: string };

/** The page in each situation: before the board (the shared gate), the board, or a read that failed. */
export type RunnersPageView =
  | { kind: 'closed' }
  | { kind: 'sign-in' }
  | { kind: 'no-workspace' }
  | { kind: 'unreadable' }
  // `demoQuestions` is the demo's alone (PRD 2255): the questions its Need human drawer reads and answers in the
  // browser, with no route to call. A page read from the database never carries it. `supervisor` is the workspace's
  // Supervisor seat (PRD omni-loop-34 s8), absent when it could not be read: the page then draws no seat and no Place.
  | { kind: 'board'; name: string; board: Board; fleets: readonly Fleet[]; prds: PrdTitles; retros?: RetroPrds; now: string; answered: readonly string[]; demoQuestions?: readonly JobQuestions[]; supervisor?: SeatOnPage };

/** The command that starts a runner, as the empty page shows it. */
export const START_COMMAND = 'omni runner --name <name> --repos <dir>';

/** How often the page reads its rows again, while it is open. */
export const REFRESH_MS = 5_000;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** How long `ms` is, in the page's short words: `12 min`, `3 h`, `2 d`; under a minute, `now`. */
function spanOf(ms: number): string {
  if (ms < MIN) return 'now';
  if (ms < HOUR) return `${String(Math.floor(ms / MIN))} min`;
  if (ms < DAY) return `${String(Math.floor(ms / HOUR))} h`;
  return `${String(Math.floor(ms / DAY))} d`;
}

const since = (iso: string, now: Date) => Math.max(0, now.getTime() - Date.parse(iso));

/** How long ago `iso` was, in the page's short words: `3 h ago`, or `now` under a minute. */
export function agoWords(iso: string, now: Date): string {
  const age = spanOf(since(iso, now));
  return age === 'now' ? 'now' : `${age} ago`;
}

/** A runner's state in words: Online, Busy, or Offline with when it was last seen. */
export function stateWords(runner: Pick<Runner, 'state' | 'lastSeenAt'> & { health?: Pick<RunnerHealth, 'paused'> | null | undefined }, now: Date): string {
  if (runner.state !== 'offline' && runner.health?.paused) return `Paused: ${runner.health.paused}`;
  if (runner.state === 'online') return 'Online';
  if (runner.state === 'busy') return 'Busy';
  const ago = spanOf(since(runner.lastSeenAt, now));
  return ago === 'now' ? 'Offline' : `Offline, ${ago} ago`;
}

/** A done job's outcome in words (PRD 2223; `human`, PRD 2255: it ended with questions for a person). A bug fix that stopped
 * for a person reads why, Blocked or Stuck (bug #3559); its other ends (`already-fixed`, `pr-opened`…, PRD 2425) have none:
 * they read Done. */
const OUTCOME_WORDS: Readonly<Partial<Record<StoredOutcome, string>>> = {
  answers: 'Waiting on answers', held: 'Held', ready: 'Ready', human: 'Need human', stopped: 'Stopped mid-way', expired: 'Expired', 'waiting-ci': 'Waiting for CI',
  blocked: 'Blocked', stuck: 'Stuck',
};

/** What a job that waited on answers reads once they are in (PRD 2270): Answered · fixing while its
 * continuation is queued, starting or running, Answered · fixed once that ended, linking it; Answered with a
 * Fix with answers button when every asked item is answered and nothing continued it (`answered` holds the
 * ids of the jobs the page's read found so). Null: it still reads Waiting on answers, or is no such job. */
export type Answered = { words: 'Answered · fixing' | 'Answered · fixed' | 'Answered'; tone: 'run' | 'done' | 'wait'; fix: string | null; button: boolean };

export function answeredOf(job: Pick<Job, 'id' | 'status' | 'outcome'>, jobs: readonly Pick<Job, 'id' | 'status' | 'continues'>[], answered: readonly string[]): Answered | null {
  if (job.status !== 'done' || job.outcome !== 'answers') return null;
  const fix = jobs.find((other) => other.continues === job.id);
  if (fix) {
    const going = fix.status === 'queued' || fix.status === 'claimed' || fix.status === 'running';
    return going ? { words: 'Answered · fixing', tone: 'run', fix: fix.id, button: false } : { words: 'Answered · fixed', tone: 'done', fix: fix.id, button: false };
  }
  return answered.includes(job.id) ? { words: 'Answered', tone: 'wait', fix: null, button: true } : null;
}

/** How long Omni waits for a parked job's CI before it continues anyway (PRD 3480): two hours after the job ended. */
const PARK_EXPIRES_MS = 2 * HOUR;

/** A bug fix parked for CI (PRD 3480 s4): Waiting for CI in the waiting tone, its pull request, when it parked and when it continues at the latest. */
export type Park = { words: 'Waiting for CI' | 'Waiting for GitHub' | 'Waiting for Omni'; tone: 'wait'; pr: { number: number; url: string } | null; parked: string | null; until: string };

/** The park a job reads as, or null: not a done job with outcome `waiting-ci` and its `ciWait`; one a job continues (it reads Done, and the
 * continuation names it); or one past its two hours with nothing continued, which Omni never will (its pull request closed, its cancel asked). */
export function parkOf(job: Pick<Job, 'id' | 'status' | 'outcome' | 'ciWait' | 'endedAt'>, jobs: readonly Pick<Job, 'continues'>[], now: Date): Park | null {
  if (job.status !== 'done' || job.outcome !== 'waiting-ci' || !job.ciWait || job.endedAt === null) return null;
  if (jobs.some((other) => other.continues === job.id)) return null;
  const wait = job.ciWait;
  // An outage park (#3641) continues once its pause has passed, at the next sync: it reads parked for an hour past it at most.
  const latest = Date.parse(job.endedAt) + (wait.wait === 'outage' ? outagePause(wait.attempt) : PARK_EXPIRES_MS);
  if (now.getTime() > latest + (wait.wait === 'outage' ? HOUR : 0)) return null;
  const pr = wait.pr === null ? null : { number: wait.pr, url: `https://github.com/${wait.repo}/pull/${String(wait.pr)}` };
  const words = wait.wait !== 'outage' ? 'Waiting for CI' : wait.service === 'github' ? 'Waiting for GitHub' : 'Waiting for Omni';
  return {
    words, tone: 'wait', pr,
    parked: `parked ${agoWords(job.endedAt, now)}`, until: `continues by ${new Date(latest).toISOString().slice(11, 16)} at the latest`,
  };
}

/** Under the fix job's line: `after answers · job <8 characters>` for one that waited on answers, `after CI · job …` for a parked bug fix's
 * continuation (`--ci <job>`, PRD 3480); null for any other job. */
export const afterAnswersWords = (job: Pick<Job, 'continues'> & { line?: string }): string | null =>
  job.continues ? `after ${/ --ci \S+$/.test(job.line ?? '') ? 'CI' : 'answers'} · job ${job.continues.slice(0, 8)}` : null;

/** The fix a job that waited asks for once answered: the same PRD's `/omni:yolo-fix <n>`; null when its line names none. */
export function fixLineOf(job: Pick<Job, 'line'>): string | null {
  const number = /^\/omni:[a-z-]+ (\d+)/.exec(job.line)?.[1];
  return number === undefined ? null : `/omni:yolo-fix ${number}`;
}

/** A job's status in words. `cannotRun`: the job is queued and no runner can ever take it (`cannotRunReason` found a reason). */
export function statusWords(job: Pick<Job, 'status' | 'reason' | 'exitCode' | 'runningAt' | 'claimedAt'> & { outcome?: Ended }, now: Date, cannotRun = false): string {
  switch (job.status) {
    case 'queued': return cannotRun ? 'Cannot run' : 'Queued';
    case 'claimed': return 'Starting';
    case 'running': {
      const from = job.runningAt ?? job.claimedAt;
      return from ? `Running ${spanOf(since(from, now))}` : 'Running';
    }
    case 'done': return (job.outcome ? OUTCOME_WORDS[job.outcome] : undefined) ?? 'Done';
    case 'cancelled': return 'Cancelled';
    case 'failed':
      if (job.reason === 'runner lost') return 'Runner lost';
      if (job.reason === 'timeout') return 'Timeout';
      if (job.exitCode !== null) return `Failed, exit ${String(job.exitCode)}`;
      return 'Failed';
  }
}

/** The reasons a failed job's status already says in its own words. */
const REASONS_IN_THE_STATUS: readonly string[] = ['runner lost', 'timeout'];

/** Why a job failed, in its runner's words, to read under its status; null when it did not fail, gave no reason, or its status already says it. */
export function failedWhy(job: Pick<Job, 'status' | 'reason'>): string | null {
  if (job.status !== 'failed' || job.reason === null || REASONS_IN_THE_STATUS.includes(job.reason)) return null;
  return job.reason;
}

/** What an expired job's reason starts with (PRD omni-loop-35): its status already says Expired. */
const EXPIRED_PREFIX = 'Expired: ';

/** Under Expired (PRD omni-loop-35), why it expired: its reason without the `Expired: ` its status already says (`nobody continued it in 48 h`);
 * null for any other job, and for one whose row gave no reason. A queued job no runner took ended failed: its reason reads under Failed. */
export function expiredWhy(job: Pick<Job, 'status' | 'reason'> & { outcome?: Ended }): string | null {
  if (job.status !== 'done' || job.outcome !== 'expired' || !job.reason) return null;
  return job.reason.startsWith(EXPIRED_PREFIX) ? job.reason.slice(EXPIRED_PREFIX.length) : job.reason;
}

/** The tone a status is drawn in; a queued job that cannot run is drawn as a failed one, an expired one in the ended tone of Cancelled. */
export function statusTone(status: Job['status'], outcome?: Ended, cannotRun = false): 'queue' | 'run' | 'done' | 'fail' | 'off' | 'wait' {
  if (status === 'queued' && cannotRun) return 'fail';
  if (status === 'done' && outcome === 'expired') return 'off';
  if (status === 'done' && outcome === 'stopped') return 'fail';
  if (status === 'done' && (outcome === 'answers' || outcome === 'held' || outcome === 'human' || outcome === 'waiting-ci' || outcome === 'blocked' || outcome === 'stuck')) return 'wait';
  if (status === 'queued') return 'queue';
  if (status === 'claimed' || status === 'running') return 'run';
  if (status === 'done') return 'done';
  return status === 'failed' ? 'fail' : 'off';
}

/** Whether a job may still be cancelled: queued or Starting, which a cancel ends at once (#2168), or
 * running with no cancel asked yet. */
export const canCancel = (job: Pick<Job, 'status' | 'cancelRequested'>): boolean =>
  job.status === 'queued' || job.status === 'claimed' || (job.status === 'running' && !job.cancelRequested);

/** Whether a job may be sent again: it failed, was cancelled, or expired with nobody continuing it (PRD omni-loop-35). Nothing runs again by itself. */
export const canSendAgain = (job: Pick<Job, 'status'> & { outcome?: Ended }): boolean =>
  job.status === 'failed' || job.status === 'cancelled' || (job.status === 'done' && job.outcome === 'expired');

/** Whether a job may be resumed (PRD 2375): it ended done but stopped mid-way, before its hand-off. Resume sends
 * its line again, as Send again does, and only a person's press does it. */
export const canResume = (job: Pick<Job, 'status'> & { outcome?: Ended }): boolean => job.status === 'done' && job.outcome === 'stopped';

/** What a stopped job left (PRD 2375): `<k> / <n> slices merged`, or null when its runner could not read the board. */
export function slicesWords(job: Pick<Job, 'status'> & { outcome?: Job['outcome']; slicesMerged?: Job['slicesMerged']; slicesTotal?: Job['slicesTotal'] }): string | null {
  if (!canResume(job) || job.slicesMerged == null || job.slicesTotal == null) return null;
  return `${String(job.slicesMerged)} / ${String(job.slicesTotal)} slices merged`;
}

/** Whether a job shows the Need human button (PRD 2255): it ended done with its questions still open, which the
 * board reads as outcome `human`. Answered or dismissed, the board sends no outcome and it reads Done; a job
 * that asked and then failed or was cancelled never shows it. */
export const canAnswer = (job: Pick<Job, 'status'> & { outcome?: Ended }): boolean => job.status === 'done' && job.outcome === 'human';

/** Where a job first went, to send it there again. */
export function targetOf(job: Pick<Job, 'toRunner' | 'toFleet'>): Target {
  if (job.toRunner !== null) return { kind: 'runner', runner: job.toRunner };
  if (job.toFleet !== null) return { kind: 'fleet', fleet: job.toFleet };
  return { kind: 'any' };
}

/** A fleet's label, or its key when the workspace no longer lists it. */
export const fleetLabel = (fleet: string, fleets: readonly Fleet[]): string => fleets.find((f) => f.name === fleet)?.label ?? fleet;

/** Whether a runner could take a queued job, by the rules of `runner_claim()` that need no state of the runner: the job went to
 * it, to its fleet, or to any runner and it has no fleet; and it holds the job's repository. Online, offline, busy or paused
 * does not count: such a runner takes the job once it is back, free or unpaused. The Waiting line and Cannot run share it. */
export function couldTake(job: Pick<Job, 'toRunner' | 'toFleet' | 'repo'>, runner: Pick<Runner, 'id' | 'fleet' | 'repos'>): boolean {
  const target = job.toRunner !== null ? runner.id === job.toRunner : job.toFleet !== null ? runner.fleet === job.toFleet : runner.fleet === null;
  return target && runner.repos.includes(job.repo);
}

/** The command a design hold's fix copies (PRD omni-loop-38): it reproduces, on the runner's checkout, the doctor that held the repository back. */
export const DOCTOR_COMMAND = 'omni design doctor --fleet';

/** What `cannotRunReason` and `cannotRunTitle` read of a runner. */
type CannotRunRunner = Pick<Runner, 'id' | 'name' | 'fleet' | 'repos'> & { githubApp?: Runner['githubApp']; designHolds?: Runner['designHolds'] };

/** The design hold a runner's last health report has on a repository (PRD omni-loop-38), or undefined when it holds none. */
const designHoldOn = (runner: Pick<CannotRunRunner, 'designHolds'>, repo: string) => runner.designHolds?.find((hold) => hold.repo === repo);

/** The runners that could take a queued job but hold its repository back, when every one that could take it does (PRD omni-loop-38):
 * runner_claim() hands none of them the job. Empty when the job is not queued, when no runner could take it, or when one is free of a hold. */
function heldBackBy<R extends CannotRunRunner>(job: Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>, runners: readonly R[]): R[] {
  if (job.status !== 'queued') return [];
  const able = runners.filter((runner) => couldTake(job, runner));
  return able.every((runner) => designHoldOn(runner, job.repo) !== undefined) ? able : [];
}

/** Why a queued job can never be taken (the first reason that applies), or null: the job is not queued, or a runner could take it. */
export function cannotRunReason(
  job: Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>,
  runners: readonly CannotRunRunner[],
  fleets: readonly Fleet[],
): string | null {
  if (job.status !== 'queued') return null;
  // A design hold (PRD omni-loop-38): every runner that could take the job holds its repository back, its design doctor red.
  const held = heldBackBy(job, runners);
  const [only] = held;
  if (only !== undefined) return `Design system unreachable on ${held.length === 1 ? only.name : `${String(held.length)} runners`}`;
  const able = runners.filter((runner) => couldTake(job, runner) && designHoldOn(runner, job.repo) === undefined);
  // The first rule of runner_claim() (PRD 2573): every job runs as the Omni App, so a runner that did not register `githubApp` (an older kit) takes none.
  if (able.length > 0) return able.some((runner) => runner.githubApp === true) ? null : "Update the runner's kit";
  if (job.toRunner !== null) {
    const sent = runners.find((runner) => runner.id === job.toRunner);
    return sent === undefined ? 'The runner it was sent to is gone' : `${sent.name} does not hold ${job.repo}`;
  }
  if (job.toFleet !== null) {
    const fleet = job.toFleet;
    return fleets.some((f) => f.name === fleet) ? `No runner of ${fleetLabel(fleet, fleets)} holds ${job.repo}` : `Fleet ${fleet} is gone`;
  }
  return `No runner holds ${job.repo}`;
}

/** The title of a job's Design system unreachable reason (PRD omni-loop-38): each distinct failing check and its fix, one line each,
 * as the runners holding the repository back reported them; null when no design hold keeps the job from every runner. */
export function cannotRunTitle(job: Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>, runners: readonly CannotRunRunner[]): string | null {
  const lines = heldBackBy(job, runners).flatMap((runner) => {
    const hold = designHoldOn(runner, job.repo);
    return hold === undefined ? [] : [`${hold.check} · ${hold.fix}`];
  });
  return lines.length === 0 ? null : [...new Set(lines)].join('\n');
}

/** A runner's name, by its id. */
const runnerName = (id: string, runners: readonly Pick<Runner, 'id' | 'name'>[]): string => runners.find((r) => r.id === id)?.name ?? 'A runner';

/** Where a job went, in words: a runner's name, a fleet's label, or Any runner; then the runner that took
 * it, when that is not already its name. */
export function whereWords(job: Pick<Job, 'toRunner' | 'toFleet' | 'runner'>, runners: readonly Pick<Runner, 'id' | 'name'>[], fleets: readonly Fleet[]): string {
  const target = job.toRunner !== null ? runnerName(job.toRunner, runners) : job.toFleet !== null ? fleetLabel(job.toFleet, fleets) : 'Any runner';
  return job.runner !== null && job.runner !== job.toRunner ? `${target} · ${runnerName(job.runner, runners)}` : target;
}

/** Who sent a job: `Omni app` for one the app sent (PRD 2338), `API key <name>` for a key's (PRD 2022), else
 * their GitHub login, or a member. */
export const senderWords = (job: Pick<Job, 'sentByLogin' | 'sentByKey'> & { sentByApp?: Job['sentByApp'] }): string =>
  job.sentByApp === 'omni-app' ? 'Omni app' : job.sentByKey !== null ? `API key ${job.sentByKey}` : job.sentByLogin ? `@${job.sentByLogin}` : 'A member';

/** The PRD each retro pull request retells, by `<owner/repo in lower case>#<retro PR>`. */
export type RetroPrds = Readonly<Record<string, number>>;

/** The key of a retro pull request in `RetroPrds`. */
const retroKey = (repo: string, digits: string): string => `${repo.toLowerCase()}#${digits}`;

/** Under `Omni app`, what the app sent the job for (PRD 2338): `retro of PRD <n>` linked to the retro pull
 * request, or `retro PR #<pr>` when the page does not know the PRD; null for any other job. */
export function retroLineOf(job: Pick<Job, 'line' | 'repo'> & { sentByApp?: Job['sentByApp'] }, retros: RetroPrds): { words: string; href: string } | null {
  const pr = /^\/omni:retro-apply --retro (\d+)$/.exec(job.line)?.[1];
  if (job.sentByApp !== 'omni-app' || pr === undefined) return null;
  const prd = retros[retroKey(job.repo, pr)];
  return { words: prd === undefined ? `retro PR #${pr}` : `retro of PRD ${String(prd)}`, href: `https://github.com/${job.repo}/pull/${pr}` };
}

/** Under a key's name, who made the key, then whom the app said it acted for (PRD 2425): `made by @<login> · for <acting_for>`,
 * as given and never matched to a member; each part only when known, and nothing for a person's job. */
export function madeByWords(job: Pick<Job, 'sentByLogin' | 'sentByKey' | 'actingFor'>): string | null {
  if (job.sentByKey === null) return null;
  const parts = [job.sentByLogin ? `made by @${job.sentByLogin}` : null, job.actingFor ? `for ${job.actingFor}` : null];
  const known = parts.filter((part): part is string => part !== null);
  return known.length === 0 ? null : known.join(' · ');
}

/** Under Cancelled, the key that cancelled the job (PRD 2425): `by API key <name>`; nothing for a job a person cancelled, and
 * nothing for a job that is not cancelled. */
export const cancelledByWords = (job: Pick<Job, 'status' | 'cancelledByKey'>): string | null =>
  job.status === 'cancelled' && job.cancelledByKey ? `by API key ${job.cancelledByKey}` : null;

/** A repository's name, without its owner. */
export const repoName = (repo: string): string => repo.slice(repo.indexOf('/') + 1);

/** The outcomes of a PRD's hand-off (PRD 2223, 2375): the only ones whose line's number is a PRD's. */
const PRD_OUTCOMES: ReadonlySet<Ended> = new Set<Ended>(['answers', 'held', 'ready', 'stopped']);

/** The link to the PRD page of a job with an outcome (PRD 2223): `/prd/at/<owner>/<repo>/<n>`, the PRD being
 * the number its line names; null for a job without an outcome (and for Need human, or a bug fix's own end
 * (PRD 2425), whose number is a bug's issue, not a PRD) or a line that names no PRD. */
export function prdPageLink(job: Pick<Job, 'line' | 'repo' | 'status'> & { outcome?: Ended }): string | null {
  const number = /^\/omni:[a-z-]+ (\d+)$/.exec(job.line)?.[1];
  if (job.status !== 'done' || !PRD_OUTCOMES.has(job.outcome) || number === undefined) return null;
  return `/prd/at/${job.repo.split('/').map(encodeURIComponent).join('/')}/${number}`;
}

/** The PRD titles the page knows, by `<owner/repo in lower case>#<n>`: the repository's dossiers the viewer may read. */
export type PrdTitles = Readonly<Record<string, string>>;

/** The key of a PRD in `PrdTitles`. */
export const prdKey = (repo: string, number: number): string => `${repo.toLowerCase()}#${String(number)}`;

/** The PRD a job's line builds (PRD 2251), for the line under it: its number, the link to its page and its
 * title; null when the line is not `/omni:<skill> <n>` or the job's repository has no dossier of PRD n. */
export function prdLineOf(job: Pick<Job, 'line' | 'repo'>, prds: PrdTitles): { number: number; href: string; title: string } | null {
  const digits = /^\/omni:[a-z-]+ (\d+)$/.exec(job.line)?.[1];
  if (digits === undefined) return null;
  const number = Number(digits);
  const title = prds[prdKey(job.repo, number)];
  if (title === undefined) return null;
  return { number, href: `/prd/at/${job.repo.split('/').map(encodeURIComponent).join('/')}/${digits}?to=page`, title };
}

/** A pull request link's words: `PR #1838`, or `Pull request` when the link names no number. */
export function prWords(url: string): string {
  const number = /\/pull\/(\d+)$/.exec(url)?.[1];
  return number ? `PR #${number}` : 'Pull request';
}

/** What a job's runner said of its claims once the job ended (PRD 2175): the sub-PRs it released, each with
 * its link, or why it could not release them. */
export type ReleaseNote =
  | { kind: 'released'; prs: readonly { number: number; url: string }[] }
  | { kind: 'failed'; text: string };

/** The lines under a job's status about its claims, in `--ask-red`: `Released #<n>, …`, then `Could not
 * release this job's claims: <why>`; none when its runner released nothing and nothing failed. */
export function releaseNotes(job: Pick<Job, 'repo' | 'released' | 'releaseError'>): ReleaseNote[] {
  const released = job.released ?? [];
  return [
    ...(released.length === 0 ? [] : [{ kind: 'released' as const, prs: released.map((number) => ({ number, url: `https://github.com/${job.repo}/pull/${String(number)}` })) }]),
    ...(job.releaseError ? [{ kind: 'failed' as const, text: `Could not release this job's claims: ${job.releaseError}` }] : []),
  ];
}

/** The fleet cell of a runner: a picker for a workspace owner, its label (or Shared) for everyone else. */
export function fleetCell(runner: Pick<Runner, 'fleet'>, viewer: Board['viewer'], fleets: readonly Fleet[]):
  { kind: 'picker'; value: string; options: readonly { value: string; label: string }[] } | { kind: 'text'; label: string } {
  if (!viewer.owner) return { kind: 'text', label: runner.fleet === null ? 'Shared' : fleetLabel(runner.fleet, fleets) };
  const options = [{ value: '', label: 'Shared' }, ...fleets.map((f) => ({ value: f.name, label: f.label }))];
  // A fleet the workspace no longer lists stays the picker's value until an owner changes it.
  if (runner.fleet !== null && !fleets.some((f) => f.name === runner.fleet)) options.push({ value: runner.fleet, label: runner.fleet });
  return { kind: 'picker', value: runner.fleet ?? '', options };
}

/** The five buckets every job falls in (PRD 3232): what waits on a person, what runs, what cannot run, what failed, what ended well. */
export type JobBucket = 'needs' | 'running' | 'cannot' | 'failed' | 'done';

/** The jobs filter: a bucket's tab, or All. */
export const JOB_TABS = ['running', 'cannot', 'failed', 'done', 'all'] as const;
export type JobTab = (typeof JOB_TABS)[number];

/** `?jobs=` read as a tab: any other value, or none, reads Running. */
export const jobTabOf = (value: string | null | undefined): JobTab => JOB_TABS.find((tab) => tab === value) ?? 'running';

/** The bucket of a job, a pure function of the job, the board, the fleets and the answered ids (PRD 3232): Needs you (Need human,
 * Waiting on answers, Held, Answered with its button, Stopped mid-way, Lost 3 times), Running (Queued, Starting, Running, Lost ·
 * resuming, Answered · fixing), Cannot run, Failed (Failed, Timeout, Runner lost with no resume), Done (the rest). */
export function jobBucket(job: Job, board: Pick<Board, 'jobs' | 'runners'>, fleets: readonly Fleet[], answered: readonly string[], now: Date): JobBucket {
  const loss = lossOf(job, board.jobs, board.runners, now);
  if (loss !== null) return loss.resume === null ? 'needs' : 'running';
  if (job.status === 'queued') return cannotRunReason(job, board.runners, fleets) === null ? 'running' : 'cannot';
  if (job.status === 'done') return doneBucket(job, board.jobs, answered, now);
  return STATUS_BUCKETS[job.status] ?? 'done';
}

const STATUS_BUCKETS: Readonly<Partial<Record<Job['status'], JobBucket>>> = { claimed: 'running', running: 'running', failed: 'failed', cancelled: 'done' };
const REPLY_BUCKETS = { run: 'running', done: 'done', wait: 'needs' } as const;
const NEEDS_OUTCOMES: readonly Ended[] = ['answers', 'held', 'human', 'stopped', 'blocked', 'stuck'];

/** A job that ended done: where its answers stand, else its outcome decides. */
function doneBucket(job: Job, jobs: readonly Job[], answered: readonly string[], now: Date): JobBucket {
  const reply = answeredOf(job, jobs, answered);
  if (reply !== null) return REPLY_BUCKETS[reply.tone];
  if (job.outcome === 'waiting-ci') return parkOf(job, jobs, now) === null ? 'done' : 'running';
  return NEEDS_OUTCOMES.includes(job.outcome) ? 'needs' : 'done';
}

/** Under an empty Running tab: `Last job: <status> · <line> · <age>` for the job that ended last, or null when none ended. */
export function lastJobWords(jobs: readonly Job[], now: Date): string | null {
  const ended = jobs.filter((job) => job.endedAt !== null).sort((a, b) => Date.parse(b.endedAt ?? '') - Date.parse(a.endedAt ?? ''))[0];
  if (ended?.endedAt == null) return null;
  const age = spanOf(since(ended.endedAt, now));
  return `Last job: ${statusWords(ended, now)} · ${ended.line} · ${age === 'now' ? 'now' : `${age} ago`}`;
}

/** Each job's bucket, by id. */
export const bucketsOf = (board: Pick<Board, 'jobs' | 'runners'>, fleets: readonly Fleet[], answered: readonly string[], now: Date): Map<string, JobBucket> =>
  new Map(board.jobs.map((job) => [job.id, jobBucket(job, board, fleets, answered, now)]));

/** The jobs in each bucket, and `all` (every job, the Needs you ones included: the sum of the five). */
export function bucketCounts(buckets: ReadonlyMap<string, JobBucket>): Record<JobBucket | 'all', number> {
  const counts = { needs: 0, running: 0, cannot: 0, failed: 0, done: 0, all: 0 };
  for (const bucket of buckets.values()) { counts[bucket] += 1; counts.all += 1; }
  return counts;
}

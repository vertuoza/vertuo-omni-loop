// A bug fix parked for CI is continued (PRD 3480 s3). Under OMNI_UNATTENDED, /omni:bug-fix ends its job as
// `waiting-ci` rather than wait for its checks inside it, its `ci_wait` naming what it waits on: the repository and
// pull request, red (the reproduction commit's runs) or green (the fix commit's), the two commits, the test and the
// attempt. Omni continues it with `/omni:bug-fix #<issue> --ci <job>`, queued as a relaunch that carries the job on
// (PRD 2425 s7, BR-PRODUCT-125), once every check run of the awaited commit has completed, or two hours after the
// job ended. Two triggers ask (../touched/touched.ts and ../stages/sync/sync.ts); `continues` being unique keeps
// them from queuing two.
//
// This file holds the pure rules, the clock injected: `shouldContinueCi` decides, each of its conditions failing
// alone (./continue-ci.test.ts); the service reads what it decides on (./runners.service.ts, continuationsService),
// and GitHub is read as the Omni Loop App through its installation on the job's repository (./continue-ci.github.ts).
import { IssueNumberSchema, type IssueNumber, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { outagePause } from 'omni-loop/kit/lib/outage/outage.ts';
import { WAITING_CI, type CiRunWait, type CiWait } from 'omni-loop/kit/lib/runner/log.ts';
import type { JobRow } from './runners.repository';

/** How long a park waits for its runs: after this, measured from when the job ended, it is continued anyway. */
export const CI_PARK_MS = 2 * 60 * 60 * 1000;

/** How far back the sync looks for parks to continue: a park ended longer ago was continued, or never will be
 * (its pull request closed), and is no longer read. Far past the two hours, so a galaxy down for a day still continues it. */
export const CI_PARK_LOOKBACK_MS = 48 * 60 * 60 * 1000;

/** A parked job, as the decision reads it. */
export type ParkedJob = Pick<JobRow, 'id' | 'repo' | 'line' | 'status' | 'outcome' | 'cancel_requested' | 'ended_at' | 'ci_wait'>;

/** The parked job's pull request, as GitHub answers it: whether it is open or merged, its head branch and its body. */
export type CiPull = { state: 'open' | 'closed'; merged: boolean; head: string; body: string };

/** The check runs of the awaited commit: how many there are, and how many of them completed. */
export type CiChecks = { total: number; completed: number };

/** What the service reads of GitHub for a park, each null when GitHub does not find it. */
/** GitHub as the Omni App reads it for the workspace whose GitHub account is `account`: null, asking GitHub nothing, on a
 * repository that account does not own (../signup/owns-repository.ts). */
export type CiGithub = {
  pull: (repo: string, pr: PrNumber, account: string | null) => Promise<CiPull | null>;
  checks: (repo: string, sha: string, account: string | null) => Promise<CiChecks | null>;
};

/** Which parks a trigger asks about: those of one pull request (a touch), or every recent one (the sync). */
export type CiScope = { repository: string; pr: PrNumber } | 'all';

/** What became of one park a trigger asked about: the job queued to continue it, or why none was. */
export type CiContinued = { job: string; repo: string; queued: string | null; why: string | null };

export type CiDecision = { continue: true; expired: boolean } | { continue: false; why: string };

const no = (why: string): CiDecision => ({ continue: false, why });
const short = (sha: string) => sha.slice(0, 7);

/** The commit a park waits on: the reproduction's when it waits red, the fix's when it waits green (none when it names no fix),
 * none for an outage park, which waits on a service, not on CI. */
export function awaitedCommit(wait: CiWait): string | null {
  if (wait.wait === 'outage') return null;
  return wait.wait === 'red' ? wait.reproduction : wait.fix;
}

/** Whether a park waits on CI rather than on an outage. */
const onCi = (wait: CiWait): wait is CiRunWait => wait.wait !== 'outage';

/** Whether two hours have passed since the job ended. */
export function parkExpired(job: Pick<ParkedJob, 'ended_at'>, now: Date): boolean {
  const ended = job.ended_at === null ? Number.NaN : Date.parse(job.ended_at);
  return Number.isFinite(ended) && now.getTime() - ended >= CI_PARK_MS;
}

/** The commit whose check runs the decision needs: none when the pull request is gone, closed or merged, when two hours have
 * passed (the park continues without them), or when the park waits green on no fix commit. */
export function commitToRead(job: Pick<ParkedJob, 'ended_at' | 'ci_wait'>, pull: CiPull | null, now: Date): string | null {
  if (!job.ci_wait || !onCi(job.ci_wait) || pull === null || pull.state !== 'open' || pull.merged || parkExpired(job, now)) return null;
  return awaitedCommit(job.ci_wait);
}

/** Why the job alone holds its continuation back (not parked, waiting on another repository's CI, continued already, its cancel
 * asked); null when nothing does. What the service checks before it reads GitHub. */
export function parkWhy(job: ParkedJob, continuedBy: string | null): string | null {
  const wait = job.ci_wait ?? null;
  if (job.status !== 'done' || job.outcome !== WAITING_CI || wait === null) return `job ${job.id} is not parked for CI`;
  // BR-PRODUCT-63: only the CI of the job's own repository is read.
  if (wait.repo.toLowerCase() !== job.repo.toLowerCase()) return `job ${job.id} waits on ${wait.repo}, not on its own repository ${job.repo}`;
  if (continuedBy !== null) return `job ${job.id} was continued already, by job ${continuedBy}`;
  // BR-PRODUCT-134: a job whose cancel was asked is never resumed.
  if (job.cancel_requested) return `job ${job.id} was asked to cancel`;
  return null;
}

/**
 * Whether Omni continues a parked job now. All of these hold, in this order, or it answers why not:
 * it is done with the outcome `waiting-ci` and a `ci_wait` on its own repository; no job continues it; its cancel was
 * never asked; its pull request is open, neither closed nor merged; and every check run of the awaited commit has
 * completed, with at least one, or two hours have passed since it ended (`expired`). `pull` and `checks` are null when
 * they were not read.
 */
export function shouldContinueCi({ job, continuedBy, pull, checks, now }: {
  job: ParkedJob; continuedBy: string | null; pull: CiPull | null; checks: CiChecks | null; now: Date;
}): CiDecision {
  const held = parkWhy(job, continuedBy);
  if (held !== null || !job.ci_wait) return no(held ?? `job ${job.id} is not parked for CI`);
  const wait = job.ci_wait;
  if (wait.wait === 'outage') return outageDecision(job, wait, pull, now);
  const where = `${wait.repo}#${String(wait.pr)}`;
  if (pull === null) return no(`pull request ${where} could not be read`);
  if (pull.merged) return no(`pull request ${where} was merged`);
  if (pull.state !== 'open') return no(`pull request ${where} is closed`);
  if (parkExpired(job, now)) return { continue: true, expired: true };
  const commit = awaitedCommit(wait);
  if (commit === null) return no(`job ${job.id} waits green on no fix commit`);
  if (checks === null) return no(`the check runs of ${short(commit)} could not be read`);
  if (checks.total === 0) return no(`no check run of ${short(commit)} has started`);
  const running = checks.total - checks.completed;
  if (running > 0) return no(`${String(running)} of ${String(checks.total)} check runs of ${short(commit)} are still running`);
  return { continue: true, expired: false };
}

/** An outage park (#3641) is continued once its pause has passed since the job ended, its pull request, when it has one, still open:
 * the continuation calls the service again and parks once more if it is still down. GitHub's check runs are not read. */
function outageDecision(job: ParkedJob, wait: Extract<CiWait, { wait: 'outage' }>, pull: CiPull | null, now: Date): CiDecision {
  if (wait.pr !== null) {
    const where = `${wait.repo}#${String(wait.pr)}`;
    if (pull === null) return no(`pull request ${where} could not be read`);
    if (pull.merged) return no(`pull request ${where} was merged`);
    if (pull.state !== 'open') return no(`pull request ${where} is closed`);
  }
  const ended = job.ended_at === null ? Number.NaN : Date.parse(job.ended_at);
  const pause = outagePause(wait.attempt);
  if (!Number.isFinite(ended)) return no(`job ${job.id} has no end`);
  const left = ended + pause - now.getTime();
  if (left > 0) return no(`job ${job.id} waits on ${wait.service}: continued in ${String(Math.ceil(left / 60_000))} min`);
  return { continue: true, expired: false };
}

const LINE_ISSUE = /^\/omni:bug-fix\s+(?:#?|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/)(\d+)(?:\s|$)/;
const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/i;
const FIX_BRANCH = /(?:^|\/)(\d+)-[^/]+$/;

/** The issue a parked bug fix is about: the one its line names (`/omni:bug-fix #612`, `/omni:bug-fix 612`, a continuation's
 * `#612 --ci <job>`), else the one its pull request closes (`Closes #612`, as the skill opens it), else the one its fix branch
 * carries (`fix/612-<slug>`); null when none does. */
export function issueOf(line: string, pull: Pick<CiPull, 'head' | 'body'> | null): IssueNumber | null {
  for (const found of [LINE_ISSUE.exec(line.trim())?.[1], pull === null ? undefined : CLOSES.exec(pull.body)?.[1], pull === null ? undefined : FIX_BRANCH.exec(pull.head)?.[1]]) {
    const issue = IssueNumberSchema.safeParse(found === undefined ? null : Number(found));
    if (issue.success) return issue.data;
  }
  return null;
}

/** The line that continues a parked job: the bug fix of its issue, told which job it carries on. */
export const ciLine = (issue: IssueNumber, jobId: string): string => `/omni:bug-fix #${String(issue)} --ci ${jobId}`;

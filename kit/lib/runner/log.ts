// What a runner reads from a job's log (PRD 1830): the tail it sends the app every few seconds, cut
// to the last 200 lines and at most 16 KB, and the last pull request of the job's repository the run
// printed, which the app links once the job is done. And its live lines (PRD 1904): the whole lines
// after the runner's cursor, each numbered by its 1-based line number in the log, sent at most 2,000
// lines and 256 KB per report. And how a bug fix ended (PRD 2425): its `Outcome:` word, the pull request
// it proved had fixed the bug and every pull request it opened.

import { z } from 'zod';
import { parseIssue, parsePrd, PrNumberSchema } from '../ids.ts';
import type { IssueNumber, PrdNumber, PrNumber } from '../ids.ts';
import { OUTAGE_SERVICES, type OutageService } from '../outage/outage.ts';

/** The most lines a log tail carries. */
export const TAIL_LINES = 200;
/** The most bytes a log tail carries. */
export const TAIL_BYTES = 16 * 1024;

/** The last {@link TAIL_LINES} lines of `log`, then cut from the front to at most {@link TAIL_BYTES} bytes. */
export function logTail(log: string): string {
  const lines = log.split('\n');
  if (lines.at(-1) === '') lines.pop();
  let tail = lines.slice(-TAIL_LINES).join('\n');
  const bytes = Buffer.from(tail, 'utf8');
  if (bytes.length > TAIL_BYTES) {
    tail = bytes.subarray(bytes.length - TAIL_BYTES).toString('utf8').replace(/^�+/, '');
    const cut = tail.indexOf('\n');
    if (cut >= 0) tail = tail.slice(cut + 1);
  }
  return tail;
}

/** The most lines one report carries (the app's `REPORT_LINES_MAX`). */
export const REPORT_LINES = 2000;
/** The most bytes of lines one report carries, as JSON. */
export const REPORT_BYTES = 256 * 1024;
/** The longest line the app stores (its `JOB_LINE_CHARS`): a longer one is cut, never refused. */
export const LINE_CHARS = 600;

/** `line` cut to {@link LINE_CHARS} characters, never between the two halves of one character. */
function cutLine(line: string): string {
  if (line.length <= LINE_CHARS) return line;
  const cut = line.slice(0, LINE_CHARS);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * The lines of `log` after the first `cursor`, each cut to {@link LINE_CHARS}. While the job runs,
 * the last line is left until it ends with a newline, since it may still be being written; once the
 * job has `ended`, it goes too.
 */
export function linesAfter(log: string, cursor: number, { ended }: { ended: boolean }): string[] {
  const lines = log.split('\n');
  const last = lines.pop() ?? '';
  if (ended && last !== '') lines.push(last);
  return lines.slice(cursor).map(cutLine);
}

/** The first lines of `lines` one report carries: at most {@link REPORT_LINES}, and at most {@link REPORT_BYTES} as JSON. */
export function reportBatch(lines: readonly string[]): string[] {
  let bytes = 2;
  let count = 0;
  for (const line of lines.slice(0, REPORT_LINES)) {
    bytes += Buffer.byteLength(JSON.stringify(line)) + (count > 0 ? 1 : 0);
    if (bytes > REPORT_BYTES) break;
    count += 1;
  }
  return lines.slice(0, count);
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The readable log's `Done: …` line, which the run's hand-off follows, and a `PR: <link>` line. */
const DONE_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Done: (?:ok|error) · /;
const PR_LINE = /^(?:\d{2}:\d{2}:\d{2} )?PR: (\S+)$/;

/**
 * The job's pull request in its readable log (bug 2365), or `null`: the first
 * `https://github.com/<repo>/pull/<n>` its hand-off (the lines after `Done: …`) names, else the last
 * `PR: <link>` line, which only a pull request the job opened writes. A link the job only read never
 * counts, nor another repository's.
 */
export function lastPullRequest(log: string, repo: string): string | null {
  const link = new RegExp(`https://github\\.com/${escape(repo)}/pull/\\d+(?!\\d)`, 'i');
  const lines = log.split('\n');
  const done = lines.findLastIndex((line) => DONE_LINE.test(line));
  const handedOff = done < 0 ? undefined : lines.slice(done + 1).flatMap((line) => link.exec(line)?.[0] ?? [])[0];
  const opened = lines.flatMap((line) => {
    const found = PR_LINE.exec(line)?.[1];
    return found === undefined ? [] : (link.exec(found)?.[0] ?? []);
  });
  return handedOff ?? opened.at(-1) ?? null;
}

/**
 * The words a `/omni:bug-fix` or `/omni:mega-bug-fix` hand-off gives its `Outcome:` line (PRD 2425), one
 * per end the skills' stop rules name.
 */
export const BUG_FIX_OUTCOMES = ['pr-opened', 'already-fixed', 'need-human', 'needs-brainstorm', 'not-a-bug', 'stuck', 'blocked'] as const;

/** How a bug fix or a mega bug fix ended: one of {@link BUG_FIX_OUTCOMES}. */
export type BugFixOutcome = (typeof BUG_FIX_OUTCOMES)[number];

/** The most pull requests a report carries (the app's limit, PRD 2425). */
export const PRS_MAX = 50;

/** The most follow-ups a report carries, the characters of one's summary and the repositories of one (PRD 2508). */
const FOLLOW_UPS_MAX = 5;
const FOLLOW_UP_SUMMARY_MAX = 300;
const FOLLOW_UP_REPOS_MAX = 10;

/** A problem a bug fix saw and did not fix (PRD 2508): the repositories it lives in, as `owner/name`, and one sentence of what the run saw. */
export type FollowUp = { repos: string[]; summary: string };

/**
 * The word a bug fix ends on when it parks for CI (PRD 3480): it stopped on a run CI has not finished, and
 * Omni continues it once CI has run. No stop rule ends on it, so it stays out of {@link BUG_FIX_OUTCOMES}.
 */
export const WAITING_CI = 'waiting-ci';

/** How a bug fix's log says it ended: a stop rule's word, or parked for CI. */
export type BugFixEnding = BugFixOutcome | typeof WAITING_CI;

/** The most characters of a parked job's test name (PRD 3480). */
export const CI_WAIT_TEST_MAX = 300;

/**
 * What a parked bug fix waits on (PRD 3480), from its `Waiting for CI:` line: the repository and pull request,
 * which side it waits on (`red`, the reproduction's; `green`, the fix's), the reproduction commit, the fix commit
 * (`null` before any fix), the test that proves the bug, and how many red runs on fix commits it has seen.
 */
export type CiRunWait = { repo: string; pr: PrNumber; wait: 'red' | 'green'; reproduction: string; fix: string | null; test: string; attempt: number };

/**
 * What a bug fix parked on an outage waits on (#3641), from its `Waiting for outage:` line: the repository and its
 * pull request (`null` when the outage came before it was opened), the service that did not answer, the step it was
 * on, when the first outage of the chain began, and how many parks of the chain this one is (1 for the first).
 */
export type OutageWait = { repo: string; pr: PrNumber | null; wait: 'outage'; service: OutageService; step: string; since: string; attempt: number };

/** A park: on CI (PRD 3480), or on an outage of Omni or GitHub (#3641). Both end the job `waiting-ci`. */
export type CiWait = CiRunWait | OutageWait;

/** The most characters of an outage park's step. */
export const OUTAGE_STEP_MAX = 200;

/**
 * What a bug fix's log says of how it ended: its outcome, the pull request it proved had already fixed the bug, the
 * pull requests it opened, the follow-ups it wrote and, only when it parked for CI, what it waits on.
 */
export type BugFixReading = { outcome: BugFixEnding | null; fixedBy: string | null; prs: string[]; followUps: FollowUp[]; blocked: string | null; ciWait?: CiWait };

/** The hand-off's `Outcome: <word>` and `Fixed by: <link>` lines, each a line of its own, as a `PR: <link>` line is. */
const OUTCOME_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Outcome: (\S+)\s*$/;
const FIXED_BY_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Fixed by: (\S+)\s*$/;
const FOLLOW_UP_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Follow-up: (.*)$/;
const WAITING_FOR_CI_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Waiting for CI: (.*)$/;
const WAITING_FOR_OUTAGE_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Waiting for outage: (.*)$/;
const OUTAGE_WAIT = /^(?<repo>[\w.-]+\/[\w.-]+)(?:#(?<pr>\d+))? · service (?<service>omni|github) · step (?<step>.*\S.*) · since (?<since>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z) · attempt (?<attempt>\d+)\s*$/;
const BLOCKED_LINE = /^(?:\d{2}:\d{2}:\d{2} )?Blocked: (.*)$/;
/** The characters of a blocked end's reason the job keeps. */
const BLOCKED_MAX = 500;
const CI_WAIT = /^(?<repo>[\w.-]+\/[\w.-]+)#(?<pr>\d+) · wait (?<wait>red|green) · reproduction (?<reproduction>[0-9a-f]{7,40}) · fix (?<fix>[0-9a-f]{7,40}|none) · test (?<test>.*\S.*) · attempt (?<attempt>\d+)\s*$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;
const PULL_REQUEST_LINK = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/i;

const isOutcome = (word: string | undefined): word is BugFixOutcome => BUG_FIX_OUTCOMES.some((known) => known === word);
const isPullRequest = (link: string): boolean => PULL_REQUEST_LINK.test(link);

/** The follow-up a `Follow-up: <repos> · <summary>` line's text reads as (PRD 2508), or `null` when it does not read. */
function followUpOf(text: string): FollowUp | null {
  const at = text.indexOf(' · ');
  if (at < 0) return null;
  const repos = text.slice(0, at).split(',');
  const summary = text.slice(at + 3).trim();
  if (summary === '' || repos.length > FOLLOW_UP_REPOS_MAX || !repos.every((repo) => REPOSITORY.test(repo))) return null;
  return { repos, summary: summary.slice(0, FOLLOW_UP_SUMMARY_MAX) };
}

/** What a `Waiting for CI:` line's text reads as (PRD 3480), or `null` when any of its parts does not read. */
function ciWaitOf(text: string): CiRunWait | null {
  const groups = CI_WAIT.exec(text)?.groups;
  if (!groups) return null;
  // Every group of CI_WAIT is required: a match holds all seven.
  const part = (name: string): string => groups[name] ?? '';
  const pr = PrNumberSchema.safeParse(Number(part('pr')));
  if (!pr.success) return null;
  const fix = part('fix');
  return { repo: part('repo'), pr: pr.data, wait: part('wait') === 'green' ? 'green' : 'red', reproduction: part('reproduction'), fix: fix === 'none' ? null : fix, test: part('test').trim().slice(0, CI_WAIT_TEST_MAX), attempt: Number(part('attempt')) };
}

/** An outage park's parts as its line spells them, each checked: the regex holds their order, this their values. */
const OutageWaitParts = z.object({
  repo: z.string(),
  pr: z.string().optional().transform((pr) => (pr === undefined ? null : Number(pr))).pipe(PrNumberSchema.nullable()),
  service: z.enum(OUTAGE_SERVICES),
  step: z.string().transform((step) => step.trim().slice(0, OUTAGE_STEP_MAX)),
  since: z.string().refine((since) => !Number.isNaN(Date.parse(since))),
  attempt: z.coerce.number().int().positive(),
});

/** What a `Waiting for outage:` line's text reads as (#3641), or `null` when any of its parts does not read. */
function outageWaitOf(text: string): OutageWait | null {
  const parts = OutageWaitParts.safeParse(OUTAGE_WAIT.exec(text)?.groups);
  return parts.success ? { ...parts.data, wait: 'outage' } : null;
}

/**
 * What a bug fix's or a mega bug fix's readable log says of its end (PRD 2425). The `outcome` is the word
 * of the last `Outcome:` line, `null` when that word is none of {@link BUG_FIX_OUTCOMES} or no line is
 * there (a skill from before this PRD). `fixedBy` is the pull request link of the last `Fixed by:` line,
 * the one the skill proved had fixed the bug. `prs` is every `PR:` line's pull request, of any repository,
 * in order and once each, at most {@link PRS_MAX}: a link the job only read is no `PR:` line, and the
 * proved one is left out, since the job opened no pull request for it. `followUps` is every `Follow-up:`
 * line that reads (PRD 2508), in order, a summary seen twice kept once, the first {@link FOLLOW_UPS_MAX} kept.
 * The outcome {@link WAITING_CI} (PRD 3480) comes with `ciWait`, read from the last `Waiting for CI:` line; when that
 * line is missing or does not read, the outcome is `blocked` with no `ciWait`: a park Omni cannot continue is never
 * reported as one. Beside any other outcome, a `Waiting for CI:` line is not read. `blocked` is the last `Blocked:` line's
 * text, the reason the job ends on when its outcome is `blocked`, and `null` beside any other outcome.
 */
export function bugFixReading(log: string): BugFixReading {
  const lines = log.split('\n');
  const valuesOf = (line: RegExp): string[] => lines.flatMap((each) => line.exec(each)?.[1] ?? []);
  const word = valuesOf(OUTCOME_LINE).at(-1);
  const fixedBy = valuesOf(FIXED_BY_LINE).filter(isPullRequest).at(-1) ?? null;
  const opened = valuesOf(PR_LINE).filter((link) => isPullRequest(link) && link !== fixedBy);
  const seen = new Set<string>();
  const followUps = valuesOf(FOLLOW_UP_LINE).flatMap((text) => {
    const found = followUpOf(text);
    if (found === null || seen.has(found.summary)) return [];
    seen.add(found.summary);
    return [found];
  });
  const said = valuesOf(BLOCKED_LINE).at(-1)?.trim().slice(0, BLOCKED_MAX) || null;
  const reading: BugFixReading = { outcome: isOutcome(word) ? word : null, fixedBy, prs: [...new Set(opened)].slice(0, PRS_MAX), followUps: followUps.slice(0, FOLLOW_UPS_MAX), blocked: word === 'blocked' ? said : null };
  if (word !== WAITING_CI) return reading;
  // The last park line, of either kind, is the park (#3641): an outage park comes after the CI park it interrupted.
  const last = lines.findLast((each) => WAITING_FOR_CI_LINE.test(each) || WAITING_FOR_OUTAGE_LINE.test(each));
  const onCi = last === undefined ? undefined : WAITING_FOR_CI_LINE.exec(last)?.[1];
  const onOutage = last === undefined ? undefined : WAITING_FOR_OUTAGE_LINE.exec(last)?.[1];
  const ciWait: CiWait | null = onCi !== undefined ? ciWaitOf(onCi) : onOutage !== undefined ? outageWaitOf(onOutage) : null;
  return ciWait === null ? { ...reading, outcome: 'blocked' } : { ...reading, outcome: WAITING_CI, ciWait };
}

/**
 * What a yolo job's hand-off ended on (PRD 2223): `answers` for `/omni:yolo-fix <prd>`, `held` for
 * `/omni:yolo <prd>`, `ready` for `/omni:pr-care <prd>`. `stopped` (PRD 2375) is a yolo job that exited
 * 0 with no hand-off line for its PRD: it stopped mid-way. A `/omni:mega-bug-fix` job is `stopped` too
 * when its hand-off ends on the line that resumes its fix ({@link fixOutcome}). The Reviewer's two (PRD
 * 2871): `review` for `/omni:review <prd>`, a build or a fix sent `--for-review` that left its PR a draft
 * for the Reviewer; `changes` for `/omni:yolo-fix <prd> --for-review` (or `/omni:ultra-yolo-fix`), a
 * Reviewer that raised findings for the Engineer to settle. A Reviewer's pass that marked the PR ready
 * ends on `/omni:pr-care <prd>`: `ready`.
 */
export type RunOutcome = 'answers' | 'held' | 'ready' | 'stopped' | 'review' | 'changes';

/** The skills whose job has a hand-off line to miss (PRD 2375), the Reviewer's included (PRD 2871). */
export type HandOffSkill = 'yolo' | 'yolo-fix' | 'review';

/** The hand-off's next command, by its skill; and the same command sent `--for-review` (PRD 2871). */
const OUTCOMES: Readonly<Record<string, RunOutcome>> = { 'yolo-fix': 'answers', yolo: 'held', 'pr-care': 'ready', review: 'review' };
const FOR_REVIEW_OUTCOMES: Readonly<Record<string, RunOutcome>> = { 'yolo-fix': 'changes', 'ultra-yolo-fix': 'changes' };
const HAND_OFF = /^\/omni:([a-z-]+) (\d+)( --for-review)?$/;
const STAMP = /^\d{2}:\d{2}:\d{2} /;
/** The line claude prints when one of the session's hooks fails, which may come after the hand-off (#2388). */
const HOOK_FAILED = /^[A-Za-z]+ hook \[.*\] failed: /;

/**
 * The PRD a hand-off job's arguments name, `<n>` or `<n> --for-review` (PRD 2871), then the branch the PRD is built on
 * when its mission has one, ` --base <branch>` (PRD 2896); `null` for any other arguments.
 */
export function handOffPrd(args: string): PrdNumber | null {
  const match = /^([1-9]\d*)(?: --for-review)?(?: --base [A-Za-z0-9][A-Za-z0-9._/-]*)?$/.exec(args.trim());
  return match?.[1] === undefined ? null : parsePrd(match[1]);
}

/**
 * The outcome the run's last non-empty line names for PRD `prd` (the yolo skill's hand-off always ends
 * on its next command), or `null` for any other line, a line naming another PRD, or an empty log. The
 * runner's `hh:mm:ss ` stamp, when the line has one, is ignored, and so is a failed hook's line after it.
 * For a job of `skill` (`yolo`, `yolo-fix` or `review`, PRDs 2375 and 2871) a last line that is no
 * hand-off for `prd` is `stopped` instead of `null`, or `held` when the session's last answer says so on
 * a line of its own (#2581): a PRD still waiting for approval, or a read the loop cannot make.
 */
export function runOutcome(log: string, prd: PrdNumber, skill?: HandOffSkill): RunOutcome | null {
  const match = HAND_OFF.exec(lastLine(log));
  const table = match?.[3] === undefined ? OUTCOMES : FOR_REVIEW_OUTCOMES;
  const outcome = match?.[1] !== undefined && Object.hasOwn(table, match[1]) ? table[match[1]] : undefined;
  if (outcome !== undefined && match?.[2] === String(prd)) return outcome;
  if (skill === undefined) return null;
  return lastAnswer(log).some((line) => HELD_LINE.test(line)) ? 'held' : 'stopped';
}

/**
 * A line a yolo run ends held on (#2581): what `omni wait approval` prints when it gives up
 * (`held: still waiting for <names> after <minutes> min`, `no sign-in (omni signin) · held`), and a read
 * the loop cannot make (`server unreachable · held, not failed`, `<line> · held, not failed: run this again …`).
 */
const HELD_LINE = /^(?:held: .+|.+ · held(?:, not failed)?(?:: .+)?)$/;
const ANSWER_DONE = /^Done: /;

/** The lines of the session's last answer, the ones after its last `Done:` line, without the runner's stamp. */
function lastAnswer(log: string): string[] {
  const lines = log.split('\n').map((line) => line.trim().replace(STAMP, ''));
  return lines.slice(lines.findLastIndex((line) => ANSWER_DONE.test(line)) + 1);
}

/** The run's last non-empty line, without the runner's stamp, a failed hook's line after it ignored. */
function lastLine(log: string): string {
  return (log.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !HOOK_FAILED.test(line)).at(-1) ?? '').replace(STAMP, '');
}

/**
 * What an `/omni:ultra-yolo` or `/omni:ultra-yolo-fix` job of arguments `args` ended on (bug #3373): `ready` when its last line is
 * `/omni:mega-pr-care <its PRD>`, backticks left out, the line it ends on once its target PRs read ready; `null` otherwise, its red
 * gate and its held line being read from the log by the mission that sent it.
 */
export function ultraOutcome(log: string, args: string): RunOutcome | null {
  const prd = args.trim().split(/\s+/)[0] ?? '';
  const words = lastLine(log).replaceAll('`', '').trim().split(/\s+/);
  return prd !== '' && words[0] === '/omni:mega-pr-care' && words[1] === prd ? 'ready' : null;
}

/** The plan repository's issue a `/omni:mega-bug-fix` job's arguments name (`612`, `#612` or its URL), or `null` for a description. */
export function fixIssueOf(args: string): IssueNumber | null {
  const match = /^(?:#?|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/)([1-9]\d*)$/.exec(args.trim());
  return match?.[1] === undefined ? null : parseIssue(match[1]);
}

/**
 * What a `/omni:mega-bug-fix` job for issue `issue` ended on: `stopped` when its last line is the line
 * that resumes the fix, `/omni:mega-bug-fix #<issue>`, which the skill's hand-off ends on when a rerun
 * can finish it (a target stuck at `limits.attempts`, or one that could not be reached); `null` for any
 * other line, so a fix that ended, or stopped for a person to decide, keeps reading Done.
 */
export function fixOutcome(log: string, issue: IssueNumber): RunOutcome | null {
  return lastLine(log) === `/omni:mega-bug-fix #${String(issue)}` ? 'stopped' : null;
}

const UNITS: Readonly<Record<string, number>> = { s: 1000, m: 60_000, h: 3_600_000 };

/** A duration as `--timeout` takes it (`90s`, `45m`, `3h`), in milliseconds, or `null` when it is not one. */
export function parseDuration(text: string): number | null {
  const match = /^(\d+)([smh])$/.exec(text);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = UNITS[match[2] ?? ''] ?? 0;
  return amount > 0 ? amount * unit : null;
}

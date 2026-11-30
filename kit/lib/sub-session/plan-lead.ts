// The lead's planning round (PRD omni-loop-37 s3): `/omni:mega-brainstorm`, with sub-sessions on and a
// design touching two target repositories or more, hands each target's planning to a planning
// sub-session opened in the lead's clone of that target, then waits for every part before the plan
// is merged (`omni plan merge`).
//
// - The briefs folder the lead writes holds one sub-folder per target, `<owner>__<name>`, with its
//   `brief.md`; the planner writes its `part.json` beside it (`./plan-part.ts`), and the folder is
//   the one `omni plan merge --parts` reads. `briefTargets` reads the targets from it.
// - `plannersRefusal`: no planner opens with the flag off, with fewer than two targets, or on a
//   runner (until the runner clone folder is fixed, item omni-loop-36/s11-01): the lead plans every
//   repository as today.
// - `cloneRefusal`: a planner opens only in the lead's clone (`<worktrees>/targets/<name>@<prd>`),
//   detached at the target's default branch or at the branch `--base-of` names for it. Any other
//   state is refused, naming the git line that fixes it, and the lead plans that repository.
// - `runPlanRound` opens, follows and ends the planners through the lead's `followSubSessions`
//   (`./lead.ts`): the cap split, the take-over rule and the stale limit are the wave's. One line per
//   event: `planning · <repo>: planner opened in <opener>`, `<repo>: part in`, `<repo>: taken over by
//   <login>`, `<repo>: the lead plans it · <why>`.
// - The exchange: a part's questions go to the lead, which answers in `answer.md` and reopens only
//   that planner, counting rounds in `exchange.json`; past `limits.attempts` (`nextExchange`) it
//   decides itself and records the decision as a high outbox item.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { PrdNumber, ProductPrdId } from '../ids.ts';
import { followSubSessions } from './lead.ts';
import type { LeadDeps } from './lead.ts';
import type { OpenerKind } from './opener.ts';
import type { SubSessionsReading } from './flag.ts';
import { partPath, readPart } from './plan-part.ts';
import type { PlanPart } from './plan-part.ts';

/** The brief's file name, in its target's folder of the briefs folder. */
const BRIEF_FILE = 'brief.md';
/** The lead's answer to a planner's questions, beside its brief. */
const ANSWER_FILE = 'answer.md';
/** The exchange's rounds so far, beside the brief. */
const EXCHANGE_FILE = 'exchange.json';
/** How a target's folder names it: `owner/name` as `owner__name`, as `partPath` writes it. */
const SEPARATOR = '__';

/** The folder of `repo` (`owner/name`) in the briefs folder `dir`. */
const folderOf = (dir: string, repo: string): string => dirname(partPath(dir, repo));

/** Where the lead writes the brief of `repo`. */
export const briefPath = (dir: string, repo: string): string => join(folderOf(dir, repo), BRIEF_FILE);

/** Where the lead writes its answer to the planner of `repo`. */
export const answerPath = (dir: string, repo: string): string => join(folderOf(dir, repo), ANSWER_FILE);

/** The targets the briefs folder `dir` names: each sub-folder `<owner>__<name>` holding a brief, as `owner/name`, in name order. */
export function briefTargets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.includes(SEPARATOR) && existsSync(join(dir, entry.name, BRIEF_FILE)))
    .map((entry) => entry.name.replace(SEPARATOR, '/'))
    .sort();
}

/** Why no planner opens this round, or `null` when they do: the flag off, fewer than two targets, or a lead on a runner. */
export function plannersRefusal(reading: SubSessionsReading, targets: readonly string[], kind: OpenerKind): string | null {
  if (reading.why !== null) return `sub-sessions off · ${reading.why}`;
  if (reading.flag !== 'on') return `sub-sessions off (${reading.from})`;
  if (targets.length < 2) return `${String(targets.length)} target repository: planners open from two`;
  if (kind === 'runner') return 'a runner lead: planners are child jobs once the runner clone folder is fixed (omni-loop-36/s11-01)';
  return null;
}

/** Runs git in `cwd` and returns what it printed; throws when it fails. */
export type Git = (cwd: string, args: string[]) => string;

/** What `git` printed, trimmed, or `null` when it failed. */
function tryGit(git: Git, cwd: string, args: string[]): string | null {
  try {
    return git(cwd, args).trim();
  } catch {
    return null;
  }
}

/**
 * Why the lead's clone `checkout` may not hold a planner, in one line naming the git line that fixes
 * it, or `null` when it is detached at `<remote>/<base>`: `base` is the branch `--base-of` names for
 * the target, else its default branch (the remote's `HEAD`).
 */
export function cloneRefusal(checkout: string, base: string | null, git: Git): string | null {
  if (!existsSync(checkout)) return `no clone at ${checkout}`;
  const head = tryGit(git, checkout, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (head === null) return `${checkout} is not a git checkout`;
  const remote = tryGit(git, checkout, ['remote'])?.split('\n')[0]?.trim() ?? '';
  if (remote === '') return `${checkout} has no remote`;
  const branch = base ?? tryGit(git, checkout, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`])?.replace(`${remote}/`, '') ?? null;
  if (branch === null) return `cannot tell the default branch in ${checkout}: run git -C ${checkout} remote set-head ${remote} --auto`;
  const want = tryGit(git, checkout, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]);
  if (want === null || want === '') return `${remote}/${branch} is not fetched in ${checkout}: run git -C ${checkout} fetch ${remote} ${branch}`;
  const fix = `run git -C ${checkout} switch --detach ${remote}/${branch}`;
  if (head !== 'HEAD') return `${checkout} is on ${head}, not detached at ${remote}/${branch}: ${fix}`;
  const at = tryGit(git, checkout, ['rev-parse', 'HEAD']) ?? '';
  return at === want ? null : `${checkout} is detached at ${at.slice(0, 7)}, not at ${remote}/${branch}: ${fix}`;
}

/** A reopened planner's round of the exchange: which round, out of how many, and the lead's answer. */
export type ExchangeRound = { round: number; of: number; answer: string };

/** A planner's first message: what it plans, the `/omni:plan --only` line, the lead's answer when reopened, and that it commits nothing. */
export function planMessage({ prd, repo, cap, brief, part, exchange }: { prd: PrdNumber | ProductPrdId; repo: string; cap: number; brief: string; part: string; exchange: ExchangeRound | null }): string {
  const round = exchange === null ? '' : ` · exchange ${String(exchange.round)} of ${String(exchange.of)}`;
  return [
    `PRD ${String(prd)} · planning ${repo} · cap ${String(cap)}${round}`,
    `/omni:plan --only ${repo} --brief ${brief}`,
    ...(exchange === null ? [] : [`the lead's answer to your questions is in ${exchange.answer}: read it, then write your part again`]),
    `I plan this repository and commit, branch, install and push nothing; the lead waits for my part at ${part}; type here to take over`,
  ].join('\n');
}

/** One target of the round: its repository, the lead's clone of it, the kit its planner runs, its brief and its part. */
export type PlanRepo = { repo: string; checkout: string; kit: string; brief: string; part: string };

/** The planning round: its PRD, its targets, the agent cap, the stale limit, and the exchange round when a planner is reopened. */
export type PlanRound = {
  prd: PrdNumber | ProductPrdId;
  repos: readonly PlanRepo[];
  /** `limits.parallelSteps`. */
  cap: number;
  /** `limits.claimStaleMinutes`, in milliseconds. */
  staleMs: number;
  pollMs?: number | undefined;
  exchange: ExchangeRound | null;
};

/** Who planned a target: its planner (its part is in) or the lead, falling back, with why. */
export type PlanEnding = { repo: string; by: 'planner' | 'lead'; takenOverBy: string | null; why: string | null; questions: number };

const questionsText = (count: number): string => (count === 0 ? '' : ` · ${String(count)} question${count === 1 ? '' : 's'} for the lead`);

/** The planning round: opens one planner per target, follows each until its part is in or it failed, and says who plans each one. */
export async function runPlanRound(round: PlanRound, deps: LeadDeps): Promise<PlanEnding[]> {
  const { prd, exchange } = round;
  const byRepo = new Map(round.repos.map((repo) => [repo.repo, repo]));
  const partOf = (repo: string): string => byRepo.get(repo)?.part ?? '';
  const leadPlans = (repo: string, why: string): string => `${repo}: the lead plans it · ${why}`;
  const endings = await followSubSessions<PlanPart>(
    {
      sessions: round.repos.map((target) => ({
        repo: target.repo,
        checkout: target.checkout,
        folder: target.checkout,
        start: (cap) => ({
          prd,
          wave: 0,
          repo: target.repo,
          slices: [],
          cap,
          folder: target.checkout,
          checkout: target.checkout,
          kit: target.kit,
          message: planMessage({ prd, repo: target.repo, cap, brief: target.brief, part: target.part, exchange }),
        }),
      })),
      cap: round.cap,
      staleMs: round.staleMs,
      pollMs: round.pollMs,
      noOutput: 'it ended without a part',
      clear: (repo) => {
        rmSync(partOf(repo), { force: true });
      },
      read: (repo) => {
        const read = readPart(partOf(repo));
        if ('missing' in read) return read;
        if ('invalid' in read) return { invalid: `its part does not read: ${read.invalid}` };
        const { part } = read;
        if (part.prd !== prd || part.repo !== repo) return { invalid: `its part is PRD ${String(part.prd)} ${part.repo}` };
        return { value: part };
      },
      lines: {
        opened: (repo, kind) => `planning · ${repo}: planner opened in ${kind}`,
        done: (repo, part) => [`${repo}: part in${questionsText(part.questions.length)}`],
        failed: leadPlans,
        notOpened: (why) => {
          const repo = why.slice(0, why.indexOf(': '));
          return leadPlans(repo, why.slice(repo.length + 2));
        },
      },
    },
    deps,
  );
  return endings.map((ending) => ({
    repo: ending.repo,
    by: ending.value === null ? 'lead' : 'planner',
    takenOverBy: ending.takenOverBy,
    why: ending.value === null ? (ending.state === 'not opened' ? ending.why?.slice(ending.repo.length + 2) ?? null : ending.why) : null,
    questions: ending.value?.questions.length ?? 0,
  }));
}

/** The exchange's next step for a planner that has had `rounds` rounds: reopen it for round `rounds + 1`, or, past `attempts`, the lead decides. */
export function nextExchange(rounds: number, attempts: number): { reopen: number } | { decide: number } {
  return rounds < attempts ? { reopen: rounds + 1 } : { decide: rounds };
}

/** The rounds the exchange with the planner of `repo` has had, `0` when none or when the file does not read. */
export function readExchange(dir: string, repo: string): number {
  try {
    const value: unknown = JSON.parse(readFileSync(join(folderOf(dir, repo), EXCHANGE_FILE), 'utf8'));
    const rounds = typeof value === 'object' && value !== null && 'rounds' in value ? value.rounds : null;
    return typeof rounds === 'number' && Number.isInteger(rounds) && rounds >= 0 ? rounds : 0;
  } catch {
    return 0;
  }
}

/** Keeps the rounds the exchange with the planner of `repo` has had. */
export function writeExchange(dir: string, repo: string, rounds: number): void {
  const folder = folderOf(dir, repo);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, EXCHANGE_FILE), `${JSON.stringify({ rounds })}\n`);
}

/**
 * The next round of the exchange with the planner of `repo`, counted in the briefs folder `dir`: its
 * round and the lead's answer (the round is kept), the lead's own decision past `attempts`, or no
 * answer written yet (nothing is kept).
 */
export function openExchange(dir: string, repo: string, attempts: number): { exchange: ExchangeRound } | { decide: number } | { noAnswer: string } {
  const next = nextExchange(readExchange(dir, repo), attempts);
  if ('decide' in next) return next;
  const answer = answerPath(dir, repo);
  if (!existsSync(answer)) return { noAnswer: answer };
  writeExchange(dir, repo, next.reopen);
  return { exchange: { round: next.reopen, of: attempts, answer } };
}

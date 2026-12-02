// `omni care state <prd> [--pr <n>] [--repo <owner/name>]` — PRD 790: the care state of the PRD's
// feature PR, as one JSON document: its check rollup, mergeable state, review threads with their
// verdicts, the care line of its status comment, whether a wave holds claims on the feature branch,
// and the round `decideRound` draws from all that. Read through `LoopReads` (PRD 1665): the change
// with its review and its conversation's comments, plus the board's own reads; no `gh` read.
// For a PRD of several landings it looks after the first landing PR still open, and carries the
// landings and the chain link to restack once the landing before it has merged (`landingChain`).
//
// In a plan repository (PRD 1118), `--repo` naming one of `plan.targets` reads that target's PR: the
// target's default branch from GitHub, its own landing chain, and wave claims among its own slices
// only. Wherever it runs, a status comment's `waits on <slug>#<pr>` line is read with that PR's state,
// and the round holds its CI fix while that PR is open (`decideRound`).
// With `plan: { product }` (PRD 1548, s10), `state` and `list` read the product's targets from the
// Omni page (`contextWithTargets`, `./board.ts`); `reply` reads none.
//
// Bug #3471: `omni care state --pr <n>` with no PRD reads a mission pull request (a mission branch into the default branch), which
// a mission at `alone` sends `/omni:pr-care --pr <n> --once` for when one of its checks is red: that pull request alone, with no
// board, wave or landing, and a round of its CI only. The App keeps the mission branch up and a person answers its review threads,
// so the round never lists `merge-base`, `judge` or `mark-asked`.
//
// Issue #1178: when `--pr` names a sub-PR, one of the board's slice PRs, the state carries its `slice`
// and the round is a sub-PR's (`decideSubPrRound`): its review threads only, which `/omni:wave` judges
// before it merges the sub-PR, whatever the wave's own claims, its CI and its conflict say.
//
// `omni care list <prd> [--json]` — PRD 1118, in a plan repository only: every pull request one
// `/omni:mega-pr-care` run looks after, in merge order (`mergeOrder`): the target and landing PRs, the
// bug-fix and record PRs of each bug linked by its `For PRD #<prd>` line, then the plan PR. A
// repository the Omni page refuses alone is listed `unreadable`.
//
// A read that cannot be made at all (no sign-in, no answer, a page without the loop's routes) prints
// its one line on stderr and exits 1 (PRD 1665).
//
// `omni care reply --verdict <fixed|pushed-back|asked|later> (--body <text> | --file <path>) [--thread <id>]
// [--repo <owner/name>] [--prd <n>]` — the reply's body, ending with the care marker. Without --thread it
// only prints the body; with --thread it posts it on that review thread and, but for asked, resolves the
// thread (an asked thread stays open for the PM), then prints what it did as JSON. Its writes go through
// `gh` as before.
//
// PRD 2739, s3: `later` promises the point for a follow-up, and takes `--prd <n>`. Before posting, it
// finds the thread among PRD n's pull requests through the loop's reads, as `state` does, and takes its
// first comment without a care marker (unreadable: `not judged`, exit 1, nothing posted or written). It
// prepares the follow-up file (`## Asked`, that comment word for word; `## Agent's note`, the reply),
// source `PRD #<n> · <pull request url>#<thread id>`, and one outbox item of PRD n, ranked high, asking a
// person to agree. Once the reply is posted and the thread resolved, it writes both in this checkout; it
// commits nothing.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { landingChain, landingPrToWatch } from '../../lib/care/chain.ts';
import { decideRound, decideSubPrRound } from '../../lib/care/decide.ts';
import type { Waiting } from '../../lib/care/decide.ts';
import { FIX_PLAN_MARKER, fixPlanRows, foundEntry, linksPrd, mergeOrder } from '../../lib/care/list.ts';
import type { CareListEntry, Found, FoundPr, TargetStep } from '../../lib/care/list.ts';
import { claimedIn, landingsIn } from '../../lib/care/target.ts';
import type { WaitsOn } from '../../lib/care/state.ts';
import type { LandingRow } from '../../lib/board.ts';
import { gradedLandings } from '../../lib/inbox/plan-grade.ts';
import { parsePlanLandings, parsePlanRepositories, parsePlanSlices } from '../../lib/inbox/territory.ts';
import { landingPlan } from '../../lib/landings/landing-plan.ts';
import type { Slice } from '../../lib/types.ts';
import { CARE_VERDICTS, careReplyBody } from '../../lib/care/marker.ts';
import { askedComment, planReviewPoint, replyText, reviewSource, threadUrl, writeReviewPoint } from '../../lib/care/later.ts';
import { prdReviews } from '../../lib/care/threads.ts';
import { preparePostpone } from '../../lib/care/postpone.ts';
import { FOLLOW_UPS_DIR } from '../../lib/follow-ups/follow-ups.ts';
import { careState } from '../../lib/care/state.ts';
import type { Context } from '../../lib/context.ts';
import { targetsOf } from '../../lib/plan-repo/target-list.ts';
import { fillBranch } from '../../lib/board.ts';
import { parseFolderName } from '../../lib/layout.ts';
import type { LoopChange } from '../../lib/loop-reads/contract.ts';
import { boardReads, LoopReadError } from '../../lib/loop-reads/port.ts';
import type { LoopReads } from '../../lib/loop-reads/port.ts';
import { isOneOf, propertyOf } from '../../lib/narrow.ts';
import { githubEnv } from '../github.ts';
import { parseArgs, prArg, prdArg, println, readUserFile, repoSlug, usageError } from '../args.ts';
import { buildBoard, loopReadsFor, runWithTargets } from './board.ts';
import type { TargetsIo, TargetsSubcommand } from './board.ts';
import type { CommandIo, Env, Exec, FreeCommand } from '../io.ts';
import { GhGraphqlSchema, GhReplyMutationSchema } from '../schema.ts';
import type { IssueNumber, PrNumber, PrdNumber, WorkSliceId } from '../../lib/ids.ts';

const USAGE =
  'usage: omni care state <prd> [--pr <n>] [--repo <owner/name>]\n' +
  '       omni care state --pr <n>\n' +
  '       omni care list <prd> [--json]\n' +
  '       omni care reply --verdict <fixed|pushed-back|asked|later> (--body <text> | --file <path>) [--thread <id>] [--repo <owner/name>] [--prd <n>]';

/** What every `gh` call of this file needs: its writes, and a target's default branch. */
type Gh = { exec: Exec; env: Env | undefined };

/** What this command reads with: its context, the loop's reads, and `gh` for what the contract does not carry. */
type Io = CommandIo & { reads: LoopReads };

/** One `gh` call's text. */
function ghText(args: string[], { exec, env }: Gh): string {
  return exec('gh', args, { encoding: 'utf8', ...(env ? { env } : {}) });
}

const REPLY_MUTATION = `mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { url } }
}`;
const RESOLVE_MUTATION = `mutation($thread: ID!) {
  resolveReviewThread(input: { threadId: $thread }) { thread { isResolved } }
}`;

/** One GraphQL write through `gh api graphql`, the request fed on stdin. Throws GitHub's first error. */
function graphql({ query, variables }: { query: string; variables: Record<string, unknown> }, { exec, env }: { exec: Exec; env: Env | undefined }): unknown {
  const raw = exec('gh', ['api', 'graphql', '--input', '-'], {
    encoding: 'utf8',
    input: JSON.stringify({ query, variables }),
    ...(env ? { env } : {}),
  });
  const parsed: unknown = JSON.parse(raw);
  const { errors } = GhGraphqlSchema.parse(parsed);
  const first = errors?.[0];
  if (first) throw Object.assign(new Error(first.message), { name: 'GitHubError' });
  return parsed;
}

function topicFor(prd: PrdNumber, ctx: Context): string {
  const where = ctx.layout.whereIs(prd);
  const parsed = where ? parseFolderName(where.name) : null;
  if (parsed) return parsed.topic;
  throw usageError(where
    ? `omni care: cannot read a topic from folder "${where.name}".`
    : `omni care: PRD ${prd} has no inbox or shipped folder.`);
}

function featureBranchFor(prd: PrdNumber, ctx: Context): string {
  return fillBranch(ctx.config.branches.feature, { topic: topicFor(prd, ctx) });
}

/** A change's state as this command has always named it: GitHub's, a draft being open. */
const GH_STATES: Record<LoopChange['state'], string> = { open: 'OPEN', draft: 'OPEN', merged: 'MERGED', closed: 'CLOSED' };

const foundOf = (change: LoopChange): FoundPr => ({ number: change.number, state: GH_STATES[change.state], url: change.url });

/** The pull request from `branch` in `repo`: the open one, else the one updated last. */
async function findPr({ repo, branch }: { repo: string; branch: string }, reads: LoopReads): Promise<FoundPr | null> {
  const changes = await reads.changes({ repo, head: branch, state: 'all' });
  const open = changes.find((change) => change.state === 'open' || change.state === 'draft');
  const found = open ?? [...changes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return found ? foundOf(found) : null;
}

/** One pull request, read by its number. */
async function viewPr(repo: string, number: PrNumber, reads: LoopReads): Promise<FoundPr> {
  return foundOf(await reads.change(repo, number));
}

/** Whether `error` stops every read, not one repository's: it then stops the command. */
const stopsEverything = (error: unknown): boolean => error instanceof LoopReadError && error.scope === 'everything';

/** What `read` found, or `unreadable` when its repository could not be read. */
async function readFound(read: () => Promise<FoundPr | null>): Promise<Found> {
  try {
    return await read();
  } catch (error) {
    if (stopsEverything(error)) throw error;
    return 'unreadable';
  }
}

/** A plan repository's target a `--repo` names: its short name and its `owner/name`. */
type Target = { name: string; slug: string };

/** The part of an `owner/name` slug after the `/`: the name a plan's `repo` column uses. */
function shortName(slug: string): string {
  return slug.slice(slug.indexOf('/') + 1);
}

/** The target `--repo` names, in a plan repository; `null` anywhere else. */
function targetOf(ctx: Context, flag: string | undefined): Target | null {
  const found = (targetsOf(ctx) ?? []).find((target) => target.repo === flag);
  return found ? { name: shortName(found.repo), slug: found.repo } : null;
}

/** Whether a wave holds claims: `holdsClaims` is `null` when the board could not be read. For a
 * target, only its own slices' claims count, and only its own landings are its chain; the board is
 * then the plan repository's own. */
async function waveClaims(
  prd: PrdNumber,
  { ctx, reads, repo, target }: { ctx: Context; reads: LoopReads; repo: string | undefined; target: Target | null },
): Promise<{ wave: { holdsClaims: boolean | null; claimed: string[]; unreadable?: string }; landings: LandingRow[] | null; sliceOf: (pr: PrNumber) => WorkSliceId | null }> {
  try {
    const { result } = await buildBoard(prd, { ctx, reads: boardReads(reads), repo: target === null ? repo : undefined });
    const claimed = claimedIn(result.slices, target?.name ?? null);
    const sliceOf = (pr: PrNumber) => result.slices.find((row) => row.pr?.number === pr && (target === null || row.repo === target.name))?.id ?? null;
    return { wave: { holdsClaims: claimed.length > 0, claimed }, landings: landingsIn(result.landings, target?.name ?? null), sliceOf };
  } catch (error) {
    return { wave: { holdsClaims: null, claimed: [], unreadable: firstLine(error) }, landings: null, sliceOf: () => null };
  }
}

/** An error's message, its first line only. */
function firstLine(error: unknown): string {
  return String(propertyOf(error, 'message') ?? error).split('\n')[0] ?? '';
}

/** The pull request a round looks after: `--pr`'s, else the first open landing PR of a PRD of
 * several landings, else the feature PR `find` looks up. */
async function watchedPr({ flag, landed, find }: { flag: string | undefined; landed: LandingRow[] | null; find: () => Promise<PrNumber | null> }): Promise<PrNumber | null> {
  if (flag !== undefined) return prArg('care', '--pr', flag);
  return landed === null ? find() : landingPrToWatch(landed);
}

/** The pull request named by a `waits on` line, with its state; `unreadable` when it cannot be read. */
async function waitingOn(waits: WaitsOn | undefined, reads: LoopReads): Promise<Waiting | null> {
  if (waits === undefined) return null;
  const found = await readFound(() => viewPr(waits.slug, waits.pr, reads));
  return { ...waits, state: waitingState(found) };
}

const WAITING_STATES: Record<string, Waiting['state']> = { MERGED: 'merged', CLOSED: 'closed', OPEN: 'open' };

function waitingState(found: Found): Waiting['state'] {
  return found === null || found === 'unreadable' ? 'unreadable' : (WAITING_STATES[found.state] ?? 'open');
}

/** Where a round's PR lives: its repository, its default branch, and the branch its PR comes from. */
type Scope = { repo: string; defaultBranch: string; branch: string; target: (Target & { defaultBranch: string }) | null };

/** Where the round's PR lives. Only a target's default branch is read through `gh`: the loop's facts
 * do not carry it, and nothing else of a round needs `gh`. */
function scopeOf(prd: PrdNumber, flag: string | undefined, { ctx, exec, env }: { ctx: Context; exec: Exec; env: Env }): Scope {
  const repo = repoSlug('care', ctx, flag);
  const branch = featureBranchFor(prd, ctx);
  const target = targetOf(ctx, flag);
  if (target === null) return { repo, defaultBranch: ctx.config.repo.defaultBranch, branch, target: null };
  const gh: Gh = { exec, env: githubEnv(ctx, { exec, env }) };
  const defaultBranch = ghText(['repo', 'view', target.slug, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'], gh).trim();
  return { repo, defaultBranch, branch, target: { ...target, defaultBranch } };
}

/** The care state of the pull request `number` in `scope`, its round's inputs all read. */
async function readCare(prd: PrdNumber | null, number: PrNumber, { scope, ctx, reads }: { scope: Scope; ctx: Context; reads: LoopReads }) {
  const [change, comments] = await Promise.all([reads.change(scope.repo, number), reads.comments(scope.repo, number)]);
  const state = careState({ change, comments }, {
    statusMarker: `<!-- ${ctx.config.markers.prefix}-status -->`,
    needsFixLabel: ctx.config.labels.needsFix,
    gateContexts: [ctx.config.ci.outboxContext, ctx.config.ci.inboxContext].filter(Boolean),
  });
  const waitsOn = await waitingOn(state.status?.waitsOn, reads);
  return { prd, ...(scope.target === null ? {} : { target: scope.target }), ...state, ...(waitsOn === null ? {} : { waitsOn }) };
}

/** What a round's printing reads: the PRD, where its PR lives, and the wave's claims. */
type StateRun = { prd: PrdNumber; scope: Scope; claims: Awaited<ReturnType<typeof waveClaims>>; ctx: Context; reads: LoopReads; stdout: CommandIo['stdout'] };

/** Issue #1178: a sub-PR's care state, its `slice` named, and its round, its threads only. */
async function printSubPr(number: PrNumber, slice: WorkSliceId, { prd, scope, claims, ctx, reads, stdout }: StateRun): Promise<number> {
  const state = await readCare(prd, number, { scope, ctx, reads });
  println(stdout, JSON.stringify({ ...state, slice, wave: claims.wave, round: decideSubPrRound(state) }, null, 2));
  return 0;
}

/** The feature PR's (or the watched landing PR's) care state and its round; exit 1 with no PR. */
async function printFeature(flag: string | undefined, run: StateRun & { stderr: CommandIo['stderr'] }): Promise<number> {
  const { prd, scope, claims, ctx, reads, stdout, stderr } = run;
  const landed = claims.landings !== null && claims.landings.length > 1 ? claims.landings : null;
  const number = await watchedPr({ flag, landed, find: async () => (await findPr(scope, reads))?.number ?? null });
  if (number === null) {
    const from = landed === null ? scope.branch : landed.map((landing) => landing.branch).join(', ');
    println(stderr, `omni care: PRD ${prd} has no feature PR yet (no pull request from ${from}).`);
    return 1;
  }
  const { waitsOn, ...state } = await readCare(prd, number, { scope, ctx, reads });
  const chain = landed === null ? [] : landingChain(landed, scope.defaultBranch);
  const full = { ...state, wave: claims.wave, ...(landed === null ? {} : { landings: landed, chain }), ...(waitsOn === undefined ? {} : { waitsOn }) };
  println(stdout, JSON.stringify({ ...full, round: decideRound(full) }, null, 2));
  return 0;
}

/** The CI actions of a mission pull request's round (bug #3471): its base is never merged in, nor its threads judged. */
const MISSION_ACTIONS: ReadonlySet<string> = new Set(['fix-ci', 'rerun', 'status']);

/** Bug #3471: a mission pull request's care state, `--pr` with no PRD: that pull request alone, its round its CI and its status. */
async function printMissionPull(flag: string, { ctx, reads, stdout }: Pick<Io, 'ctx' | 'reads' | 'stdout'>): Promise<number> {
  const scope: Scope = { repo: repoSlug('care', ctx, undefined), defaultBranch: ctx.config.repo.defaultBranch, branch: '', target: null };
  const { waitsOn, ...state } = await readCare(null, prArg('care', '--pr', flag), { scope, ctx, reads });
  const full = { ...state, wave: { holdsClaims: false, claimed: [] }, ...(waitsOn === undefined ? {} : { waitsOn }) };
  const round = decideRound(full);
  println(stdout, JSON.stringify({ ...full, round: { ...round, actions: round.actions.filter((action) => MISSION_ACTIONS.has(action.kind)) } }, null, 2));
  return 0;
}

async function runState(args: string[], { ctx, stdout, stderr, exec, env, reads }: Io): Promise<number> {
  const { positional, flags } = parseArgs('care', args, { values: ['pr', 'repo'] });
  if (positional.length === 0 && flags.pr !== undefined && flags.repo === undefined) return printMissionPull(flags.pr, { ctx, reads, stdout });
  if (positional.length !== 1) throw usageError(USAGE);
  const prd = prdArg('care', '<prd>', positional[0]);
  const scope = scopeOf(prd, flags.repo, { ctx, exec, env });
  const claims = await waveClaims(prd, { ctx, reads, repo: flags.repo, target: scope.target });
  const run: StateRun = { prd, scope, claims, ctx, reads, stdout };
  const named = flags.pr === undefined ? null : prArg('care', '--pr', flags.pr);
  const slice = named === null ? null : claims.sliceOf(named);
  if (named !== null && slice !== null) return printSubPr(named, slice, run);
  return printFeature(flags.pr, { ...run, stderr });
}

/** A plan's slices, its `## Repositories` order and its graded landings, with the PRD's topic. */
function readPlanOf(prd: PrdNumber, ctx: Context) {
  const planPath = ctx.layout.planPath(prd);
  if (planPath === null) throw usageError(`omni care list: PRD ${prd} has no inbox or shipped folder.`);
  const markdown = readFileSync(join(ctx.root, planPath), 'utf8');
  const slices = parsePlanSlices(markdown);
  return {
    slices,
    repositories: parsePlanRepositories(markdown).map((row) => row.repo),
    landings: gradedLandings(slices, parsePlanLandings(markdown)),
    topic: topicFor(prd, ctx),
  };
}

/** The earliest wave among `slices`, or `null` when none has one. */
function earliestWave(slices: readonly Slice[]): number | null {
  const waves = slices.flatMap((slice) => (slice.wave === null ? [] : [slice.wave]));
  return waves.length === 0 ? null : Math.min(...waves);
}

/** One target's pull requests to place: its feature PR, or one per landing of its own chain. */
async function stepsOf(slug: string, plan: ReturnType<typeof readPlanOf>, { ctx, reads }: { ctx: Context; reads: LoopReads }): Promise<TargetStep[]> {
  const name = shortName(slug);
  const mine = plan.slices.filter((slice) => slice.repo === name);
  if (mine.length === 0) return [];
  const chain = landingPlan({ ...plan, branches: ctx.config.branches, defaultBranch: ctx.config.repo.defaultBranch, repo: name });
  const steps: TargetStep[] = [];
  for (const step of chain) {
    steps.push({
      name,
      slug,
      planLanding: step.planLanding,
      wave: earliestWave(mine.filter((slice) => slice.landing === step.planLanding)),
      landing: chain.length > 1 ? { landing: step.landing, count: step.count, name: step.name } : null,
      found: await readFound(() => findPr({ repo: slug, branch: step.branch }, reads)),
    });
  }
  return steps;
}

/** What the bug-fix part of the list reads with. */
type BugReader = { planSlug: string; targetName: (slug: string) => string | null; reads: LoopReads };

/** A linked bug whose issue could not be read, as the one entry it lists. */
function unreadableBug({ planSlug }: BugReader, bug?: IssueNumber): CareListEntry {
  return { repo: planSlug, number: null, kind: 'bug-fix', target: null, state: 'unreadable', url: null, ...(bug === undefined ? {} : { bug }) };
}

/** One linked bug's pull requests: its fix plan's, in order, then its record PRs, which close the
 * issue from its own repository (the loop's facts name a closing change by its number alone). */
async function bugEntries(issue: IssueNumber, reader: BugReader): Promise<CareListEntry[]> {
  const { planSlug, targetName, reads } = reader;
  let view: Awaited<ReturnType<LoopReads['issue']>>;
  try {
    view = await reads.issue(planSlug, issue);
  } catch (error) {
    if (stopsEverything(error)) throw error;
    return [unreadableBug(reader, issue)];
  }
  const entryOf = async (kind: 'bug-fix' | 'bug-record', slug: string, pr: PrNumber) =>
    foundEntry({ repo: slug, kind, target: targetName(slug), bug: issue }, await readFound(() => viewPr(slug, pr, reads)), pr);
  const fixPlan = view.comments.find((comment) => comment.body.includes(FIX_PLAN_MARKER));
  const entries: (CareListEntry | null)[] = [];
  for (const { slug, pr } of fixPlanRows(fixPlan?.body)) entries.push(await entryOf('bug-fix', slug, pr));
  for (const pr of view.closedBy) entries.push(await entryOf('bug-record', planSlug, pr));
  return entries.filter((entry) => entry !== null);
}

/** The pull requests of every bug linked to PRD `prd`, one group per bug, in issue order. */
async function linkedBugs(prd: PrdNumber, label: string, reader: BugReader): Promise<CareListEntry[][]> {
  let issues: Awaited<ReturnType<LoopReads['issues']>>;
  try {
    issues = await reader.reads.issues({ repo: reader.planSlug, label, state: 'all' });
  } catch (error) {
    if (stopsEverything(error)) throw error;
    return [[unreadableBug(reader)]];
  }
  const groups: CareListEntry[][] = [];
  for (const issue of issues.filter((one) => linksPrd(one.body, prd)).sort((left, right) => left.number - right.number)) {
    groups.push(await bugEntries(issue.number, reader));
  }
  return groups;
}

/** One line of the list, for a person. */
function listLine(entry: CareListEntry, index: number): string {
  const where = entry.number === null ? entry.repo : `${entry.repo}#${entry.number}`;
  const landing = entry.landing ? ` — landing ${entry.landing.landing}/${entry.landing.count} ${entry.landing.name}` : '';
  const target = entry.target === null ? '' : ` — ${entry.target}`;
  return `  ${index + 1}. ${entry.kind.padEnd('bug-record'.length)} ${where} — ${entry.state}${target}${landing}`;
}

/** Every pull request of a mega care run of PRD `prd`, in merge order. */
async function careList(prd: PrdNumber, { ctx, reads }: { ctx: Context; reads: LoopReads }): Promise<CareListEntry[]> {
  const targets = targetsOf(ctx) ?? [];
  const planSlug = repoSlug('care', ctx, undefined);
  const plan = readPlanOf(prd, ctx);
  const known = new Map(targets.map((target) => [target.repo, shortName(target.repo)]));
  const bugs = await linkedBugs(prd, ctx.config.labels.bug, { planSlug, targetName: (slug) => known.get(slug) ?? null, reads });
  const planPr = foundEntry({ repo: planSlug, kind: 'plan' as const, target: null }, await readFound(() => findPr({ repo: planSlug, branch: featureBranchFor(prd, ctx) }, reads)));
  const steps: TargetStep[] = [];
  for (const { repo } of targets) steps.push(...(await stepsOf(repo, plan, { ctx, reads })));
  return mergeOrder({ repositories: plan.repositories, targets: steps, bugs, plan: planPr });
}

async function runList(args: string[], { ctx, stdout, reads }: Io): Promise<number> {
  const { positional, flags } = parseArgs('care', args, { booleans: ['json'] });
  if (positional.length !== 1) throw usageError(USAGE);
  const prd = prdArg('care', '<prd>', positional[0]);
  if (ctx.config.plan === undefined) throw usageError('omni care list: not a plan repository — its config has no plan section.');
  const entries = await careList(prd, { ctx, reads });
  if (flags.json) {
    println(stdout, JSON.stringify(entries, null, 2));
    return 0;
  }
  println(stdout, `omni care list — PRD ${prd}: ${entries.length} pull request${entries.length === 1 ? '' : 's'}, in merge order.`);
  entries.forEach((entry, index) => {
    println(stdout, listLine(entry, index));
  });
  return 0;
}

/** The flags `omni care reply` takes. */
type ReplyFlags = { verdict?: string; body?: string; file?: string; thread?: string; repo?: string };

/** The reply's body from `--verdict` and `--body` or `--file`, ending with the care marker. */
function replyBodyOf(flags: ReplyFlags, ctx: Context): string {
  if (!isOneOf(CARE_VERDICTS, flags.verdict)) {
    throw usageError(`omni care reply: --verdict must be one of ${CARE_VERDICTS.join(', ')}.`);
  }
  if ((flags.body === undefined) === (flags.file === undefined)) {
    throw usageError('omni care reply: give the text with exactly one of --body or --file.');
  }
  const text = flags.body ?? readUserFile('care', ctx, flags.file ?? '');
  if (!text.trim()) throw usageError('omni care reply: the reply is empty.');
  return careReplyBody(text, flags.verdict ?? '');
}

async function runReply(args: string[], io: CommandIo, free: TargetsIo): Promise<number> {
  const { ctx, stdout } = io;
  const { positional, flags } = parseArgs('care', args, { values: ['verdict', 'body', 'file', 'thread', 'repo', 'prd'] });
  if (positional.length) throw usageError(USAGE);
  const body = replyBodyOf(flags, ctx);
  if (flags.thread === undefined) {
    println(stdout, body);
    return 0;
  }
  if (flags.verdict === 'later') return postLater({ thread: flags.thread, body, prdFlag: flags.prd, repo: flags.repo }, { ...io, reads: loopReadsFor(ctx, free) });
  return postReply({ thread: flags.thread, verdict: flags.verdict ?? '', body }, io);
}

/** Posts `body` on `thread` and resolves it when `resolve`; the reply's url. Throws GitHub's refusal. */
function post({ thread, body, resolve }: { thread: string; body: string; resolve: boolean }, gh: Gh): string | null {
  const posted = GhReplyMutationSchema.parse(graphql({ query: REPLY_MUTATION, variables: { thread, body } }, gh));
  if (resolve) graphql({ query: RESOLVE_MUTATION, variables: { thread } }, gh);
  return posted.data?.addPullRequestReviewThreadReply?.comment?.url ?? null;
}

/** Exit 1, one line, when `error` is GitHub refusing a GraphQL call; any other error is thrown on. */
function refused(error: unknown, stderr: CommandIo['stderr']): number {
  if (!(error instanceof Error) || error.name !== 'GitHubError') throw error;
  println(stderr, `omni care reply: GitHub refused it: ${error.message}`);
  return 1;
}

/** Posts the reply on its thread and resolves it unless asked; prints what it did as JSON. */
function postReply({ thread, verdict, body }: { thread: string; verdict: string; body: string }, { ctx, stdout, stderr, exec, env }: CommandIo): number {
  const resolve = verdict !== 'asked';
  try {
    const url = post({ thread, body, resolve }, { exec, env: githubEnv(ctx, { exec, env }) });
    println(stdout, JSON.stringify({ thread, verdict, url, resolved: resolve }));
    return 0;
  } catch (error) {
    return refused(error, stderr);
  }
}

/** The comment `thread` asks with, as the loop's reads return it word for word, and the thread's url;
 * or why it cannot be read: the reads failed, no pull request of PRD `prd` holds it, or it has none. */
async function readAsked(prd: PrdNumber, thread: string, { ctx, reads, repo }: { ctx: Context; reads: LoopReads; repo: string | undefined }): Promise<{ asked: string; url: string } | { why: string }> {
  let changes: Awaited<ReturnType<typeof prdReviews>>;
  try {
    changes = await prdReviews(repoSlug('care', ctx, repo), featureBranchFor(prd, ctx), reads);
  } catch (error) {
    if (error instanceof LoopReadError) return { why: `could not read thread ${thread}: ${error.line}` };
    throw error;
  }
  for (const change of changes) {
    const found = change.review.threads.find((one) => one.id === thread);
    const asked = found === undefined ? null : askedComment(found.comments);
    if (asked !== null) return { asked: asked.body, url: threadUrl(change.url, thread) };
  }
  return { why: `could not read thread ${thread}` };
}

/** PRD 2739: reads the thread, prepares the point and its high item, posts the `later` reply, resolves
 * the thread, then writes both; a thread it cannot read, or an item the outbox check refuses, posts nothing. */
async function postLater({ thread, body, prdFlag, repo }: { thread: string; body: string; prdFlag: string | undefined; repo: string | undefined }, io: Io): Promise<number> {
  const { ctx, stdout, stderr, exec, env, reads } = io;
  if (prdFlag === undefined) throw usageError('omni care reply: a later reply keeps its point for PRD n: pass --prd <n>.');
  const prd = prdArg('care', '--prd', prdFlag);
  if (ctx.layout.outboxDir(prd) === null) throw usageError(`omni care reply: PRD ${prd} has no inbox or shipped folder.`);
  const read = await readAsked(prd, thread, { ctx, reads, repo });
  if ('why' in read) {
    println(stderr, `omni care reply: not judged: ${read.why}`);
    return 1;
  }
  const { asked, url: threadAt } = read;
  const note = replyText(body);
  const dir = join(ctx.root, ctx.config.paths.delivery, FOLLOW_UPS_DIR);
  const point = planReviewPoint(dir, { source: reviewSource(prd, threadAt), date: new Date().toISOString().slice(0, 10), asked, note });
  const followUp = relative(ctx.root, point.file);
  const item = await preparePostpone(ctx, prd, { threadId: thread, url: threadAt, followUp, asked, note });
  if (!item.ok) {
    println(stderr, 'omni care reply: the item it would record fails "check outbox", so nothing was posted:');
    for (const violation of item.violations) println(stderr, `  - ${violation}`);
    return 2;
  }
  let url: string | null;
  try {
    url = post({ thread, body, resolve: true }, { exec, env: githubEnv(ctx, { exec, env }) });
  } catch (error) {
    return refused(error, stderr);
  }
  writeReviewPoint(point);
  const file = await item.write();
  println(stdout, JSON.stringify({ thread, verdict: 'later', url, resolved: true, followUp, item: { id: item.id, rank: item.rank, file } }));
  return 0;
}

/** `run`, reading the loop through the free io's `LoopReads`: a read that cannot be made prints its one
 * line on stderr, exit 1. */
function readingLoop(run: (args: string[], io: Io) => Promise<number>): TargetsSubcommand['run'] {
  return async (args, io, free) => {
    try {
      return await run(args, { ...io, reads: loopReadsFor(io.ctx, free) });
    } catch (error) {
      if (!(error instanceof LoopReadError)) throw error;
      println(io.stderr, error.line);
      return 1;
    }
  };
}

/** The subcommands of `omni care`: `state` and `list` read a plan repository's targets, `reply` none. */
const SUBCOMMANDS: Record<string, TargetsSubcommand> = {
  state: { run: readingLoop(runState), targets: () => true },
  list: { run: readingLoop(runList), targets: () => true },
  reply: { run: runReply, targets: () => false },
};

export const care = {
  withoutContext: true,
  run: (args: string[], io: TargetsIo): Promise<number> => runWithTargets('care', USAGE, SUBCOMMANDS, args, io),
} satisfies FreeCommand;

// `omni rework plan <prd> [--json]` and `omni rework close <id> --prd <n> --pr <n>` — the CLI half
// of `/omni:yolo-fix`: deriving what a drifted PRD needs reworked, then recording that a sub-PR
// closed one of those drifts. Both commands are thin over `kit/lib/policy/rework.ts`, which is the
// whole derivation and the whole amendment; nothing here decides anything the library does not
// already decide.
//
// `omni rework plan <key>-<n> --plan <file> [--json]` (bug #3468) derives a product PRD's reworks from
// its settlements on the Omni page, read through its `server` outbox store, and the plan `omni dossier
// get <key>-<n> plan` wrote to `<file>`: every drifted answer, wherever it was given. It runs before a
// context exists, like `omni adopt`, so that a test can hand it the sign-in; it loads the context itself.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillBranch } from '../../lib/board.ts';
import { parseFolderName } from '../../lib/layout.ts';
import { closeDriftedEntry, planRework } from '../../lib/policy/rework.ts';
import { errorCode, errorMessage, parseArgs, prArg, prdArg, prdIdArg, println, readUserFile, usageError } from '../args.ts';
import type { FreeCommand, FreeIo, Out } from '../io.ts';
import { loadContext } from '../../lib/context.ts';
import type { Context } from '../../lib/context.ts';
import { isProductPrdId } from '../../lib/ids.ts';
import type { PrdNumber, ProductPrdId } from '../../lib/ids.ts';
import type { Rework, ReworkPlan } from '../../lib/policy/rework.ts';
import { serverFailure } from '../../lib/outbox/server-store.ts';
import { outboxStore } from '../../lib/outbox/stores.ts';
import type { OutboxSignIn } from '../../lib/outbox/stores.ts';

const USAGE = 'usage: omni rework plan <prd> [--json] | omni rework plan <key>-<n> --plan <file> [--json] | omni rework close <id> --prd <n> --pr <n>';
const PLAN_USAGE = 'usage: omni rework plan <prd> [--json] | omni rework plan <key>-<n> --plan <file> [--json]';
const CLOSE_USAGE = 'usage: omni rework close <id> --prd <n> --pr <n>';

/** `path`'s text, or `''` when it does not exist yet — a PRD not yet drifted has no `settled.md`. */
function readIfExists(ctx: Context, path: string): string {
  try {
    return readFileSync(join(ctx.root, path), 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return '';
    throw error;
  }
}

/** The PRD folder's own topic, which fills `{topic}` in `branches.feature` — the same reading
 * `omni board` already does. */
function topicFor(prd: PrdNumber, { ctx }: { ctx: Context }): string | null {
  const where = ctx.layout.whereIs(prd);
  const parsed = where ? parseFolderName(where.name) : null;
  return parsed ? parsed.topic : null;
}

function territoryOf(rework: Rework): string {
  return rework.territory.map((path) => `\`${path}\``).join(', ') || '(none declared)';
}

function printPlan(stdout: Out, result: ReworkPlan): void {
  if (result.reworks.length === 0) {
    for (const line of result.report) println(stdout, line);
    return;
  }
  println(
    stdout,
    `omni rework plan — PRD ${result.prd}: ${result.reworks.length} drifted item(s) of ${result.settledCount} settled item(s).`,
  );
  for (const rework of result.reworks) {
    println(stdout, `- ${rework.id} (wave ${rework.wave}) — reworks ${rework.itemId}`);
    println(stdout, `  branch: ${rework.branch ?? '(unknown — no feature branch resolved)'}`);
    println(stdout, `  territory: ${territoryOf(rework)}`);
    if ('repo' in rework) println(stdout, `  repo: ${rework.repo ?? '(unknown — the plan names no repository for its slice)'}`);
  }
}

/** What a verb of `omni rework` runs on. */
type ReworkIo = { ctx: Context; stdout: Out; stderr: Out; signIn: OutboxSignIn };

/** Prints `result`, as JSON or as lines. */
function report(stdout: Out, result: ReworkPlan, json: boolean): number {
  if (json) println(stdout, JSON.stringify(result, null, 2));
  else printPlan(stdout, result);
  return 0;
}

/** `omni rework plan <key>-<n> --plan <file>`: the reworks of a product PRD's drifted settlements on the
 * Omni page, each in the repository and territory of the plan row of its slice. */
async function runProductPlan(prd: ProductPrdId, planFile: string, json: boolean, { ctx, stdout, signIn }: ReworkIo): Promise<number> {
  const planMarkdown = readUserFile('rework plan', ctx, planFile);
  const entries = await outboxStore(ctx, prd, signIn).settledEntries(prd);
  const result = planRework({
    entries,
    planMarkdown,
    prd,
    featureBranch: fillBranch(ctx.config.branches.feature, { topic: prd }),
    markers: ctx.markers,
    branches: ctx.config.branches,
    // A product PRD's plan names a repository per slice: each rework lands in its own.
    planRepository: true,
  });
  return report(stdout, result, json);
}

async function runPlan(args: string[], io: ReworkIo): Promise<number> {
  const { ctx, stdout, stderr } = io;
  const { positional, flags } = parseArgs('rework plan', args, { values: ['plan'], booleans: ['json'] });
  if (positional.length !== 1) throw usageError(PLAN_USAGE);
  const named = prdIdArg('rework plan', '<prd>', positional[0]);
  if (isProductPrdId(named)) {
    if (typeof flags.plan !== 'string') throw usageError(`omni rework plan: a product PRD's plan is on its page: --plan <file> names the one omni dossier get ${named} plan wrote. ${PLAN_USAGE}`);
    return runProductPlan(named, flags.plan, flags.json === true, io).catch((error: unknown) => serverFailure('rework plan', error, stderr));
  }
  if (flags.plan !== undefined) throw usageError(PLAN_USAGE);
  const prd = named;

  const planPath = ctx.layout.planPath(prd);
  if (planPath === null) throw usageError(`omni rework plan: PRD ${prd} has no inbox or shipped folder.`);

  const outboxDir = ctx.layout.outboxDir(prd);
  const settledText = outboxDir ? readIfExists(ctx, `${outboxDir}/settled.md`) : '';
  const planMarkdown = readIfExists(ctx, planPath);
  const topic = topicFor(prd, { ctx });
  const featureBranch = topic ? fillBranch(ctx.config.branches.feature, { topic }) : null;

  const result = planRework({
    settledText,
    planMarkdown,
    prd,
    featureBranch,
    markers: ctx.markers,
    branches: ctx.config.branches,
    // In a plan repository (PRD 563) each rework names the repository its item was raised in.
    planRepository: Boolean(ctx.config.plan),
  });

  return report(stdout, result, flags.json === true);
}

function runClose(args: string[], { ctx, stdout }: ReworkIo): number {
  const { positional, flags } = parseArgs('rework close', args, { values: ['pr', 'prd'] });
  if (positional.length !== 1 || flags.pr === undefined || flags.prd === undefined) {
    throw usageError(CLOSE_USAGE);
  }
  const id = positional[0] ?? '';
  const prd = prdArg('rework close', '--prd', flags.prd);
  const pr = prArg('rework close', '--pr', flags.pr);
  const pullRequest = `#${pr}`;

  // Item ids are unique only within one PRD (`<slice>-<nn>-<slug>`, and slice numbering restarts
  // per PRD) — `--prd` is required so this only ever reads and amends ITS OWN PRD's ledger, never
  // another PRD's, however similar an id might look.
  const outboxDir = ctx.layout.outboxDir(prd);
  if (outboxDir === null) throw usageError(`omni rework close: PRD ${prd} has no inbox or shipped folder.`);
  const settledFile = `${outboxDir}/settled.md`;
  const text = readIfExists(ctx, settledFile);

  let closedText;
  try {
    closedText = closeDriftedEntry(text, { id, pullRequest, markers: ctx.markers });
  } catch (error) {
    throw usageError(errorMessage(error).split('\n')[0] ?? '');
  }

  writeFileSync(join(ctx.root, settledFile), closedText);
  println(
    stdout,
    `omni rework close — PRD ${prd}: ${id} closed by ${pullRequest}; ${settledFile} amended. Commit the amendment.`,
  );
  return 0;
}

export const rework = {
  withoutContext: true,
  async run(args: string[], { cwd, stdout, stderr, exec, ...signIn }: FreeIo & OutboxSignIn): Promise<number> {
    const [sub, ...rest] = args;
    if (sub !== 'plan' && sub !== 'close') throw usageError(USAGE);
    const io = { ctx: loadContext(cwd, { exec }), stdout, stderr, signIn };
    return sub === 'plan' ? runPlan(rest, io) : runClose(rest, io);
  },
} satisfies FreeCommand;

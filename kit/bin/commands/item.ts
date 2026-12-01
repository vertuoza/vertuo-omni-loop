// `omni item new --prd <n> --slice <id> --file <file> [--adopt | --out <dir>] [--json]` — records one decision
// as an outbox item, through the recording policy in `kit/lib/policy/outbox-policy.ts`. The
// `--file` JSON file carries `renderOutboxItem`'s fields minus `prd`, `slice` and `laws` (this
// command supplies all three) and minus `id` (this command picks the next free one) and `rank`
// (`decideRecording` decides it). `decideRecording` is always run — every one of its own inputs is
// optional with a safe default, so a JSON file that names none of them still "carries what it
// needs": a plain question with no `bears-on` and no named risk.
//
// `--excuses <path>` (PRD 2898, s1), given once per path, writes the item's `excuses:` field: the exact
// paths whose finding of the ready checks 4 and 5 the item excuses once a person agreed to it. Each is
// refused, nothing written, exit 2, when it is a folder (on disk, or by a trailing `/`), a pattern, a
// path outside the repository root, or given twice. The field is written before the item is graded, so
// the gate grades the text that is written.
//
// `--out <dir>` (PRD 563, s3) writes the item into `<dir>` instead of the PRD's outbox: the same
// checks, the same id (the folder's own items count as spent) and the same file name, so a slice
// built in another repository can hand its items to `omni item relay` below. It never adopts:
// `--out` with `--adopt` is a usage error.
//
// `introFun` and `punchlineFun` (PRD #50, slice s1) are optional, together or neither. The schema
// itself holds each to `funLineProblems` (the plain-words rules, 120 characters at most), so a line
// that breaks one is refused naming its field — a one-line usage error, exit 2, nothing written or
// adopted — before the recording policy ever runs.
//
// This command follows `decision.writesItem`, exactly as the policy states it:
// - `writesItem: false` (only `breaksNamedLaw` against a law `laws` can name) — nothing is
//   written, and the reason is printed; exit 1.
// - `writesItem: true` and `outcome: 'record'` — the item is rendered at the rank the policy chose
//   and written, unless that rank is `medium` and `--adopt` was passed, in which case it is
//   adopted straight to the ledger through `adoptItem` and no open file is ever created (so a
//   parallel wave's slices never race to append the same PRD's `settled.md`); without `--adopt`, a
//   medium item stays an open file for the orchestrator to adopt once the wave has merged.
// - `writesItem: true` and `outcome: 'stop'` (a principles conflict, rank `high`) or `'blocked'`
//   (`needsHumanAction`, rank `human-action`) — the item is rendered and written exactly as a
//   `record` would be, but the slice cannot carry on: a one-line reason goes to stderr and the
//   exit code is 1, so the caller (`do-work`) gets both the file and the non-zero exit.
//
// `--json` prints exactly one JSON object on stdout instead of the plain-text lines above:
// `{ outcome, rank, id, file, adopted, reason }` — `outcome` is `'record'`, `'stop'` or
// `'blocked'` (the same three values `decideRecording` returns), or `null` for a failure that
// never reached the recording policy at all (below); `id` and `file` are `null` when nothing was
// written; `adopted` is `true` only when `--adopt` adopted a `medium` item, and then `file` is
// `null` since no open file remains; `reason` is `null` on a plain successful record, and a
// one-line (or `; `-joined multi-line) reason otherwise. Exit codes are unchanged. This lets a
// caller (`do-work`) branch on structured output instead of parsing stderr wording.
//
// `outcome: null` covers the two ways nothing is written despite `decideRecording` never objecting:
// - **Before anything is written**, the rendered item is graded with the exact same
//   `checkItemText` `omni check outbox` runs on every open item (a below-floor rank, a malformed
//   options section, a backticked code name or file path in a plain-words section…). A violation
//   here is a usage error: nothing is written — not an open file, not an adoption — every
//   violation is printed on stderr, one per line (or joined into `reason` under `--json`), and the
//   exit code is 2, whether or not `--json` was passed; `outcome: 'record'` is never reached.
// - **After `--adopt`**, the ledger can still refuse the adoption (a malformed `settled.md`, say);
//   nothing is written then either, `adopted` stays `false`, and the exit code is 1.
//
// Every read and write of the outbox — the ids already spent, the item written, the adoption, the
// relay — goes through the PRD's outbox store (PRD 1548, s6). Since s7, `--prd <key>-<n>` names a
// product PRD, whose outbox is its rows on the Omni page (the `server` store): the item is graded
// exactly as above, as `<key>-<n>/<id>`, before anything is sent, and a good one becomes a row. While
// the server cannot be reached, `item new` and `item relay` hold, exit 1, with the held line. Both run
// before a context exists, like `omni status`, so that a test can hand them `tokens`, `home`, `fetch`,
// `callMs` and `now`; they load the context themselves.
import { defined } from '../../lib/narrow.ts';
import { z } from 'zod';
import { lawsFor } from '../../lib/laws.ts';
import { funLineProblems, parseOutboxItem } from '../../lib/outbox/outbox.ts';
import type { SettledEntryView } from '../../lib/outbox/comment.ts';
import type { OutboxItem } from '../../lib/types.ts';
import { checkItemText } from '../../lib/outbox/check-outbox.ts';
import { excuseProblem, withExcuses } from '../../lib/outbox/excuses.ts';
import type { OutboxStore, OutFolder } from '../../lib/outbox/store.ts';
import { OutboxServerError, serverFailure } from '../../lib/outbox/server-store.ts';
import { outboxStore } from '../../lib/outbox/stores.ts';
import type { OutboxSignIn } from '../../lib/outbox/stores.ts';
import { decideRecording, renderOutboxItem } from '../../lib/policy/outbox-policy.ts';
import { KIT_MESSAGES } from '../../lib/schema/messages.ts';
import { errorMessage, inRoot, parseArgs, prdIdArg, println, readUserFile, sliceArg, usageError } from '../args.ts';
import { loadContext } from '../../lib/context.ts';
import type { Context } from '../../lib/context.ts';
import type { FreeCommand, FreeIo, Out } from '../io.ts';
import { isProductPrdId, OutboxItemIdSchema } from '../../lib/ids.ts';
import type { OutboxItemId, PrdNumber, ProductPrdId, WorkSliceId } from '../../lib/ids.ts';

const NEW_USAGE = 'usage: omni item new --prd <n>|<key>-<n> --slice <id> --file <file> [--excuses <path>]… [--adopt | --out <dir>] [--json]';
const RELAY_USAGE = 'usage: omni item relay <dir> --prd <n>|<key>-<n>';
const ASKED_USAGE = 'usage: omni item asked --prd <n>|<key>-<n> --slice <id>';
const USAGE = `${NEW_USAGE} | ${RELAY_USAGE.slice('usage: '.length)} | ${ASKED_USAGE.slice('usage: '.length)}`;

const SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** An intro or a punchline: optional, and held to `funLineProblems` here, so a refusal names `field`. */
function funLine(field: string) {
  return z
    .string()
    .trim()
    .min(1, `${field} must not be empty`)
    .superRefine((value, refinement) => {
      for (const problem of funLineProblems(value)) {
        refinement.addIssue({ code: 'custom', message: `${field} ${problem}` });
      }
    })
    .optional();
}

/** The intro and the punchline come together, or neither does — the parser refuses one alone. */
function funPair(input: { introFun?: string | undefined; punchlineFun?: string | undefined }, refinement: z.RefinementCtx): void {
  const [given, missing] =
    input.introFun === undefined ? ['punchlineFun', 'introFun'] : ['introFun', 'punchlineFun'];
  if ((input.introFun === undefined) === (input.punchlineFun === undefined)) return;
  refinement.addIssue({
    code: 'custom',
    path: [missing],
    message: `${missing} is required when ${given} is given — the intro and the punchline come together, or neither does`,
  });
}

const ItemInputSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .regex(SLUG_SHAPE, 'slug must be kebab-case (lowercase letters, digits and single hyphens)'),
    wave: z.coerce.number({ message: 'wave must be a number' }).int().positive(),
    raised: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'raised must be a YYYY-MM-DD date')
      .optional(),
    bearsOn: z.string().trim().min(1, 'bearsOn must not be empty').optional(),
    breaksNamedLaw: z.boolean().optional(),
    needsHumanAction: z.boolean().optional(),
    hardToRevert: z.boolean().optional(),
    principlesConflict: z.array(z.string().trim().min(1)).optional(),
    questionPlain: z.string().trim().min(1, 'questionPlain is required'),
    decisionPlain: z.string().trim().min(1, 'decisionPlain is required'),
    introFun: funLine('introFun'),
    punchlineFun: funLine('punchlineFun'),
    decide: z.string().trim().min(1, 'decide is required'),
    meanwhile: z.string().trim().min(1, 'meanwhile is required'),
    cost: z.string().trim().min(1, 'cost is required'),
    gaps: z.array(z.string().trim().min(1)).min(1, 'gaps needs at least one entry'),
    options: z
      .array(z.string().trim().min(1))
      .min(2, 'options needs two to four entries')
      .max(4, 'options needs two to four entries')
      .optional(),
    personSteps: z.string().trim().min(1, 'personSteps must not be empty').optional(),
  })
  .strict()
  .superRefine(funPair);

/** The label a non-zero, item-written exit carries — `decision.outcome` is always `'stop'` or
 * `'blocked'` here; `'record'` never reaches this. */
const NONZERO_OUTCOME_LABEL: Record<string, string> = { stop: 'must stop', blocked: 'is blocked' };

/** The JSON `--json` prints for one outcome. */
type JsonOutcome = {
  outcome: string | null;
  rank?: string | null;
  id?: string | null;
  file?: string | null;
  adopted?: boolean;
  reason?: string | null;
};

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The parsed, validated JSON, or a one-line `UsageError` naming the field that is missing or
 * malformed. */
function readItemInput(ctx: Context, path: string): z.infer<typeof ItemInputSchema> {
  const text = readUserFile('item new', ctx, path);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw usageError(`omni item new: ${path} is not valid JSON (${errorMessage(error)}).`);
  }
  const result = ItemInputSchema.safeParse(parsed, { error: KIT_MESSAGES });
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue && issue.path.length > 0 ? issue.path.join('.') : '(json)';
    throw usageError(`omni item new: ${path}: "${field}" — ${issue?.message}.`);
  }
  return result.data;
}

/** Every two-digit number this slice has already spent, whatever slug it was raised with — an
 * open file's own number, or one `settled.md` already carries. */
function spentNumbers(spent: ReadonlySet<string>, slice: WorkSliceId): Set<string | undefined> {
  const prefix = `${slice}-`;
  const shape = /^-(\d{2})-/;
  const numbers = new Set<string | undefined>();
  for (const id of spent) {
    if (!id.startsWith(prefix)) continue;
    const match = id.slice(prefix.length - 1).match(shape);
    if (match) numbers.add(match[1]);
  }
  return numbers;
}

/** The next free `<slice>-<nn>-<slug>` id, `nn` the smallest two-digit number this slice has not
 * already spent under ANY slug (as an open file or in `settled.md`, as the store counts them) — a
 * running counter per slice, not per slug. */
async function nextItemId(prd: PrdNumber | ProductPrdId, slice: WorkSliceId, slug: string, { store, out }: { store: OutboxStore; out: OutFolder | null }): Promise<OutboxItemId> {
  const spent = spentNumbers(await store.spentIds(prd, out), slice);
  for (let n = 1; n <= 99; n += 1) {
    const nn = String(n).padStart(2, '0');
    if (spent.has(nn)) continue;
    const id = OutboxItemIdSchema.safeParse(`${slice}-${nn}-${slug}`);
    if (!id.success) throw usageError(`omni item new: slice ${slice} names no item id — an item is raised on a slice like s1, or on a rework of one.`);
    return id.data;
  }
  throw usageError(`omni item new: ${slice} under PRD ${prd} has already spent every number 01-99.`);
}

/** The one JSON object `--json` prints on stdout, per outcome. */
function jsonOutcome({ outcome, rank = null, id = null, file = null, adopted = false, reason = null }: JsonOutcome): string {
  return JSON.stringify({ outcome, rank, id, file, adopted, reason });
}

type ItemInput = z.infer<typeof ItemInputSchema>;
type Decision = ReturnType<typeof decideRecording>;
/** What a command runs on: its context, where it prints, and how a product PRD's store signs in. */
type ItemIo = { ctx: Context; stdout: Out; stderr: Out; signIn: OutboxSignIn };
/** What `item new` was asked: the PRD, the slice, where the item goes (the PRD's outbox folder, or a
 * product PRD's id), and how to answer. */
type NewRequest = { prd: PrdNumber | ProductPrdId; slice: WorkSliceId; asJson: boolean; adopt: boolean; outboxDir: string; out: OutFolder | null; file: string; excuses: string[] };

const EXCUSES_FLAG = '--excuses';

/** `args` without its `--excuses <path>` pairs, and those paths, in order: the one flag given once per value. */
function takeExcuses(args: readonly string[]): { rest: string[]; excuses: string[] } {
  const rest: string[] = [];
  const excuses: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg !== EXCUSES_FLAG) {
      rest.push(arg);
      continue;
    }
    const path = args[index + 1];
    if (path === undefined || path.startsWith('--')) throw usageError(`omni item new: ${EXCUSES_FLAG} needs a value.`);
    excuses.push(path);
    index += 1;
  }
  return { rest, excuses };
}

/** The `--excuses` paths, each checked: a usage error naming the first one refused. */
function checkedExcuses(ctx: Context, excuses: readonly string[]): string[] {
  for (const [index, path] of excuses.entries()) {
    const problem = excuseProblem(ctx.root, path, index, excuses);
    if (problem !== null) throw usageError(`omni item new: ${EXCUSES_FLAG} ${problem}.`);
  }
  return [...excuses];
}

/** `item new`'s arguments, checked: a usage error for any that is missing or clashes. */
function newRequest(args: string[], ctx: Context): NewRequest {
  const { rest, excuses } = takeExcuses(args);
  const { positional, flags } = parseArgs('item new', rest, {
    values: ['prd', 'slice', 'file', 'out'],
    booleans: ['adopt', 'json'],
  });
  if (positional.length !== 0 || flags.prd === undefined || flags.slice === undefined || flags.file === undefined) {
    throw usageError(NEW_USAGE);
  }
  if (flags.out !== undefined && flags.adopt) {
    throw usageError('omni item new: --out never adopts — pass --out or --adopt, not both; a relayed medium item stays open for the wave to adopt.');
  }
  const prd = prdIdArg('item new', '--prd', flags.prd);
  const outboxDir = isProductPrdId(prd) ? prd : ctx.layout.outboxDir(prd);
  if (outboxDir === null) throw usageError(`omni item new: PRD ${prd} has no inbox or shipped folder.`);

  // `--out` (PRD 563) writes into a folder outside the outbox, shown as the caller spelled it.
  const out = flags.out === undefined ? null : { abs: inRoot(ctx, flags.out), shown: flags.out };
  return { prd, slice: sliceArg('item new', '--slice', flags.slice), asJson: Boolean(flags.json), adopt: Boolean(flags.adopt), outboxDir, out, file: flags.file, excuses: checkedExcuses(ctx, excuses) };
}

/** The recording policy's decision on `input`: a usage error when it refuses the input. */
function decisionOn(input: ItemInput, laws: ReturnType<typeof lawsFor>): Decision {
  try {
    return decideRecording({
      bearsOn: input.bearsOn ?? 'none',
      breaksNamedLaw: input.breaksNamedLaw ?? false,
      needsHumanAction: input.needsHumanAction ?? false,
      hardToRevert: input.hardToRevert ?? false,
      principlesConflict: input.principlesConflict ?? [],
      laws,
    });
  } catch (error) {
    throw usageError(`omni item new: ${errorMessage(error)}`);
  }
}

/** A usage error when the input lacks what the rank `decision` settled needs. */
function requireSections(input: ItemInput, decision: Decision): void {
  const humanAction = decision.rank === 'human-action';
  if (humanAction && !input.personSteps) {
    throw usageError('omni item new: "personSteps" is required — the decision settled at rank "human-action", which carries no options.');
  }
  if (!humanAction && !input.options) {
    throw usageError('omni item new: "options" is required unless the decision settles at rank "human-action".');
  }
}

/** The item's text, at the rank `decision` settled. */
function renderedItem(input: ItemInput, decision: Decision, { id, prd, slice, laws }: { id: OutboxItemId; prd: PrdNumber | ProductPrdId; slice: WorkSliceId; laws: ReturnType<typeof lawsFor> }): string {
  const humanAction = decision.rank === 'human-action';
  try {
    return renderOutboxItem({
      id,
      prd,
      slice,
      wave: input.wave,
      raised: input.raised ?? todayUtc(),
      bearsOn: input.bearsOn ?? 'none',
      rank: defined(decision.rank, 'the rank of a decision that writes an item'),
      questionPlain: input.questionPlain,
      decisionPlain: input.decisionPlain,
      introFun: input.introFun,
      punchlineFun: input.punchlineFun,
      decide: input.decide,
      meanwhile: input.meanwhile,
      cost: input.cost,
      gaps: input.gaps,
      options: humanAction ? null : input.options,
      personSteps: humanAction ? input.personSteps : null,
      laws,
    });
  } catch (error) {
    throw usageError(`omni item new: ${errorMessage(error)}`);
  }
}

/** Prints why nothing was written: one JSON line under `--json`, else `heading` then each line on stderr. */
function nothingWritten({ asJson, stdout, stderr }: { asJson: boolean; stdout: Out; stderr: Out }, heading: string, lines: string[]): void {
  if (asJson) {
    println(stdout, jsonOutcome({ outcome: null, reason: lines.join('; ') }));
    return;
  }
  println(stderr, heading);
  for (const line of lines) println(stderr, `  - ${line}`);
}

/** Adopts a medium item straight to the ledger: no open item file is written. */
async function adoptNew(text: string, id: string, decision: Decision, { store, asJson, stdout, stderr }: { store: OutboxStore; asJson: boolean; stdout: Out; stderr: Out }): Promise<number> {
  const result = await store.adopt(text);
  if (!result.ok) {
    nothingWritten({ asJson, stdout, stderr }, 'omni item new — nothing was written:', result.errors);
    return 1;
  }
  if (asJson) {
    println(stdout, jsonOutcome({ outcome: decision.outcome, rank: decision.rank, id, adopted: true }));
  } else {
    println(
      stdout,
      `omni item new — ${id} adopted straight to ${result.settledFile}; no open item file was written.`,
    );
  }
  return 0;
}

/** Writes the item. A `stop` or `blocked` outcome writes it as a `record` would, but exits 1 with the reason. */
async function writeNew(item: { prd: PrdNumber | ProductPrdId; id: OutboxItemId; text: string }, decision: Decision, { store, out, asJson, stdout, stderr }: { store: OutboxStore; out: OutFolder | null; asJson: boolean; stdout: Out; stderr: Out }): Promise<number> {
  const { id } = item;
  const file = await store.writeItem(item, out);
  const stopped = decision.outcome !== 'record';
  if (asJson) {
    println(stdout, jsonOutcome({ outcome: decision.outcome, rank: decision.rank, id, file, ...(stopped ? { reason: decision.reason } : {}) }));
  } else {
    println(stdout, file);
    if (stopped) println(stderr, `omni item new — the slice ${NONZERO_OUTCOME_LABEL[decision.outcome]}: ${decision.reason}`);
  }
  return stopped ? 1 : 0;
}

/** `item new`'s exit when the Omni page failed it: the reason as one JSON line under `--json`, and
 * always on stderr, exit 1. */
function serverFailed(error: unknown, { asJson, stdout, stderr }: { asJson: boolean; stdout: Out; stderr: Out }): number {
  if (asJson && error instanceof OutboxServerError) println(stdout, jsonOutcome({ outcome: null, reason: error.message }));
  return serverFailure('item new', error, stderr);
}

async function runNew(args: string[], { ctx, stdout, stderr, signIn }: ItemIo): Promise<number> {
  const request = newRequest(args, ctx);
  const { asJson } = request;
  return recordNew(request, { ctx, stdout, stderr, signIn }).catch((error: unknown) => serverFailed(error, { asJson, stdout, stderr }));
}

async function recordNew(request: NewRequest, { ctx, stdout, stderr, signIn }: ItemIo): Promise<number> {
  const { prd, slice, asJson } = request;
  const input = readItemInput(ctx, request.file);
  const laws = lawsFor(ctx);
  const decision = decisionOn(input, laws);

  if (!decision.writesItem) {
    if (asJson) {
      println(stdout, jsonOutcome({ outcome: decision.outcome, reason: decision.reason }));
    } else {
      println(stderr, `omni item new — nothing was written (${decision.outcome}): ${decision.reason}`);
    }
    return 1;
  }

  requireSections(input, decision);
  const store = outboxStore(ctx, prd, signIn);
  const id = await nextItemId(prd, slice, input.slug, { store, out: request.out });
  const text = withExcuses(renderedItem(input, decision, { id, prd, slice, laws }), request.excuses);

  // The same grading `omni check outbox` runs on every open item, run here before anything is
  // written — a raised item that `check outbox` would immediately reject (a below-floor rank, a
  // malformed options section, a backticked code name in a plain-words section…) is caught at the
  // source instead of surfacing later as a separate, harder-to-attribute failure. This is a
  // usage error: nothing is written, every violation goes to stderr, one per line, and the exit
  // code is 2 — `outcome: 'record'` (or `'stop'` / `'blocked'`) is never reached, `--json` or not.
  // A product PRD's item is graded as its ref on the Omni page, `<key>-<n>/<id>` (PRD 1548 s7).
  const violations = checkItemText(isProductPrdId(prd) ? `${prd}/${id}` : `${request.outboxDir}/${id}.md`, text, { ctx, laws });
  if (violations.length > 0) {
    nothingWritten({ asJson, stdout, stderr }, 'omni item new: the rendered item fails "check outbox" — nothing was written:', violations);
    return 2;
  }

  // `outcome !== 'record'` means `'stop'` (a principles conflict) or `'blocked'`
  // (`needsHumanAction`) — both `writesItem: true`. The item is written exactly as a `record`
  // would be, but the slice cannot carry on: a non-zero exit, with the reason on stderr, is the
  // whole difference.
  if (decision.outcome === 'record' && decision.rank === 'medium' && request.adopt) {
    return adoptNew(text, id, decision, { store, asJson, stdout, stderr });
  }
  // The store writes `<id>.md` into the PRD's outbox, or `--out`'s folder, creating it if needed,
  // and answers the path as the caller named it: repo-relative for the outbox, `--out`'s own
  // spelling otherwise.
  return writeNew({ prd, id, text }, decision, { store, out: request.out, asJson, stdout, stderr });
}

// `omni item relay <dir> --prd <n>` (PRD 563, s3) — moves every item and account a slice built in
// a target wrote to scratch into the PRD's outbox, through `relayFolder`. Each move is printed on
// stdout; each refused file on stderr with its reason, left in place, and the exit is 2 while the
// others still move. An empty folder relays nothing, exit 0.
/** `item relay`'s arguments, checked: the PRD and the folder, as named and as found. */
function relayRequest(args: string[], ctx: Context): { prd: PrdNumber | ProductPrdId; named: string; dir: string } {
  const { positional, flags } = parseArgs('item relay', args, { values: ['prd'] });
  const [named] = positional;
  if (positional.length !== 1 || named === undefined || flags.prd === undefined) throw usageError(RELAY_USAGE);
  const prd = prdIdArg('item relay', '--prd', flags.prd);
  if (!isProductPrdId(prd) && ctx.layout.outboxDir(prd) === null) throw usageError(`omni item relay: PRD ${prd} has no inbox or shipped folder.`);
  return { prd, named, dir: inRoot(ctx, named) };
}

async function runRelay(args: string[], { ctx, stdout, stderr, signIn }: ItemIo): Promise<number> {
  const { prd, named, dir } = relayRequest(args, ctx);
  const relayed = await outboxStore(ctx, prd, signIn).relay(prd, dir, lawsFor(ctx)).catch((error: unknown) => serverFailure('item relay', error, stderr));
  if (typeof relayed === 'number') return relayed;
  if (relayed === null) throw usageError(`omni item relay: ${named} is not a folder.`);
  const { moved, refused } = relayed;
  if (moved.length === 0 && refused.length === 0) {
    println(stdout, `omni item relay — nothing to relay in ${named}.`);
    return 0;
  }
  for (const { from, to } of moved) println(stdout, `moved ${from} → ${to}`);
  for (const { file, reason } of refused) println(stderr, `refused ${file} — ${reason}`);
  return refused.length > 0 ? 2 : 0;
}

// `omni item asked --prd <n>|<key>-<n> --slice <id>` (bug #3465) — what slice `<id>` already asked, so a rebuild
// asks no question twice: one line per item raised on the slice, open or settled, `<id> · <open|verdict> ·
// <the question>`, then `  answer: <text>` under a settled one that recorded an answer. A product PRD's items
// are its rows on the Omni page, read back with their answers; a repository PRD's, its outbox and ledger.
/** The lines `item asked` prints for `slice`: each item it raised, in id order, and the answer a settled one got. */
function askedLines(slice: WorkSliceId, open: readonly OutboxItem[], settled: readonly SettledEntryView[]): string[] {
  const mine = (id: string) => id.startsWith(`${slice}-`);
  const question = (text: string) => {
    const parsed = parseOutboxItem(text);
    return (parsed.ok ? parsed.item.sections.questionPlain : undefined) ?? '(no question in plain words)';
  };
  const asked = [
    ...open.filter((one) => mine(one.id)).map((one) => ({ id: one.id, lines: [`${one.id} · open · ${one.sections.questionPlain ?? '(no question in plain words)'}`] })),
    ...settled.filter((entry) => mine(entry.id)).map((entry) => ({
      id: entry.id,
      lines: [`${entry.id} · ${entry.verdict ?? 'settled'} · ${question(entry.itemText)}`, ...(entry.answerText.trim() === '' ? [] : [`  answer: ${entry.answerText.trim().replace(/\s+/g, ' ')}`])],
    })),
  ];
  return asked.sort((a, b) => a.id.localeCompare(b.id)).flatMap((one) => one.lines);
}

async function runAsked(args: string[], { ctx, stdout, stderr, signIn }: ItemIo): Promise<number> {
  const { positional, flags } = parseArgs('item asked', args, { values: ['prd', 'slice'] });
  if (positional.length !== 0 || flags.prd === undefined || flags.slice === undefined) throw usageError(ASKED_USAGE);
  const prd = prdIdArg('item asked', '--prd', flags.prd);
  const slice = sliceArg('item asked', '--slice', flags.slice);
  if (!isProductPrdId(prd) && ctx.layout.outboxDir(prd) === null) throw usageError(`omni item asked: PRD ${prd} has no inbox or shipped folder.`);
  const store = outboxStore(ctx, prd, signIn);
  const read = await Promise.all([store.openItems(prd), store.settledEntries(prd)]).catch((error: unknown) => serverFailure('item asked', error, stderr));
  if (typeof read === 'number') return read;
  const lines = askedLines(slice, ...read);
  if (lines.length === 0) println(stdout, `nothing asked on ${slice} of PRD ${prd} yet`);
  for (const line of lines) println(stdout, line);
  return 0;
}

const SUBCOMMANDS = { new: runNew, relay: runRelay, asked: runAsked } as const;

export const item = {
  withoutContext: true,
  async run(args: string[], { cwd, stdout, stderr, exec, ...signIn }: FreeIo & OutboxSignIn): Promise<number> {
    const [sub, ...rest] = args;
    if (sub !== 'new' && sub !== 'relay' && sub !== 'asked') throw usageError(USAGE);
    return SUBCOMMANDS[sub](rest, { ctx: loadContext(cwd, { exec }), stdout, stderr, signIn });
  },
} satisfies FreeCommand;

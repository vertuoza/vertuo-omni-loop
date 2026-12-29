// `omni bug <n> [--base <ref>] [--body-file <file>]` — the proof step of a bug fix (PRD #556), run on
// its fix branch, shaped like `omni visual`: one folder under `<paths.delivery>/bugs/` for issue <n>,
// holding a complete bug.md whose reproduction file the range `<base>..HEAD` changes, and every commit
// of that range signed, and (PRD 1342) every change to a law the range makes answered in the folder's
// outbox, and (PRD 2100) the pull request's body carrying its `## Proof` (`kit/lib/bug/proof-body.ts`):
// the body in `--body-file`, else the open pull request of the current branch, read through `gh`.
// Prints `ok`, or `not ok` then one `- ` line per failed check (`kit/lib/bug/verdict.ts`). It runs no
// test. `--base` defaults to `<repo.remote>/<repo.defaultBranch>`; a bad ref, or a `--body-file` that
// cannot be read, is a usage error, exit 2.
//
// `omni bug film <n> --before <file> --after <file> [--out <dir>]` (PRD 1972) makes the before/after GIF
// and the run's folder: see `./bug-film.ts`.
//
// `omni bug open-fixes <n> [<file>…] [--keys <KEY>,…]` (bug #3627) is step 3's search for an open fix,
// before the branch and again before the fix is pushed: the same `gh pr list` read and the same rule as the
// **Open pull requests** line (`kit/lib/bug/open-fixes.ts`), on the suspect files and the ticket keys given.
// It prints `none` (exit 0), or one `#<m> — <title> — <why>` line per hit (exit 1), or `not judged: <why>`
// when gh could not read them (exit 1, never `none`). A pull request whose head is the current branch never
// counts. Exit 2 on a usage error.
//
// `omni bug check --product <key> <file>` and `omni bug push --product <key> (--new | --bug <n>) <file>`
// (PRD 2011, s6) are the same grade and the push for a bug record born on the server, a dossier of its
// product with no issue and no folder: `<file>` is its bug.md anywhere. A check grades the rows against
// the product's own repositories, which the app answers (`../../lib/bug/product.ts`), never
// `plan.targets`; a push checks first, so a row outside the product is refused by name and nothing is
// written. It prints the bug's id (`mobile-B74`). Without `--product` every verb runs exactly as before.
//
// `omni bug check --product <key> <file> --body-file <body>` (PRD 2578) also grades the body of the fix
// pull request of the target where the bug shows: its `## Proof`, by the same rule as `omni bug <n>`.
// A product bug has no record pull request, so that is where its proof sits. It needs `--pr <owner/repo>#<n>`
// (PRD 2741), that fix pull request, and refuses a proof citing any commit but its head.
//
// With `--pr`, with or without `--product`, level A is judged by the target's own `bug-fix.proof` hooks
// (bug #3670): its default branch's config and the files its pull request changes, read through `gh`. A
// target with no Omni config has no hook; hooks that could not be read are a fault, never none.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Fetch, TokenStore } from '../../lib/ask/client.ts';
import { signedInClient } from '../../lib/ask/credentials.ts';
import { gradeBugFile, bugSeqArg, bugPushedLines, pushProductBug } from '../../lib/bug/product.ts';
import type { PullRef } from '../../lib/bug/fixes.ts';
import { z } from 'zod';
import { fixesPulls, rowHeadFaults } from '../../lib/bug/fixes.ts';
import { evidenceFaults } from '../../lib/bug/evidence.ts';
import { openFixFaults, openFixHits, readOpenPulls, ticketKeys } from '../../lib/bug/open-fixes.ts';
import type { OpenPulls } from '../../lib/bug/open-fixes.ts';
import { isTestPath } from '../../lib/bug/test-paths.ts';
import { citedCommit, openPullRequest, proofFaults, proofSection } from '../../lib/bug/proof-body.ts';
import type { Head, ProofSource } from '../../lib/bug/proof-body.ts';
import { bugRoot, bugVerdict, parseSections } from '../../lib/bug/verdict.ts';
import { stillOpenBullets, stillOpenViolations } from '../../lib/bug/still-open.ts';
import { formatFailure, formatPass } from '../../lib/check-report.ts';
import { CONFIG_FILE, parseConfig } from '../../lib/config.ts';
import { resolveFlow, resolveTerritory } from '../../lib/flow/resolve.ts';
import { parseIssue, type IssueNumber } from '../../lib/ids.ts';
import { isProductKey } from '../../lib/product/checkout.ts';
import { issueArg, list, parseArgs, println, readUserFile, usageError } from '../args.ts';
import { branchPaths, fixLaws, loggedPaths, rangeBase, rangeCommits } from '../branch-range.ts';
import { synchronous } from '../synchronous.ts';
import { loadContext } from '../../lib/context.ts';
import type { Context, ExecText } from '../../lib/context.ts';
import type { CommandIo, FreeCommand, FreeIo, Out } from '../io.ts';
import { film } from './bug-film.ts';

/** What a test injects to reach the app: the sign-in, its home, the fetch and the call timeout. */
type BugOptions = { tokens?: TokenStore | undefined; home?: string | undefined; fetch?: Fetch | undefined; callMs?: number | undefined };

const USAGE = [
  'usage: omni bug <n> [--base <ref>] [--body-file <file>]',
  '       omni bug film <n> --before <file> --after <file> [--out <dir>]',
  '       omni bug open-fixes <n> [<file>...] [--keys <KEY>,...]',
  '       omni bug check --body-file <body> --pr <owner/repo>#<n>',
  '       omni bug check --product <key> (--bug <n> | --new) <file> [--body-file <body> --pr <owner/repo>#<n>]',
  '       omni bug push --product <key> (--new | --bug <n>) <file>',
].join('\n');

/** The local head and the commits since `base`, oldest first: what a body given in a file is proven at (PRD 2741). */
function localHead(root: string, base: string, exec: ExecText): Head {
  try {
    const run = (args: string[]) => exec('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const commits = run(['rev-list', '--reverse', `${base}..HEAD`]).split('\n').filter(Boolean);
    return { kind: 'read', sha: run(['rev-parse', 'HEAD']), commits, subject: 'the local HEAD', of: 'this branch' };
  } catch (error) {
    return { kind: 'unread', label: 'this branch', why: error instanceof Error ? error.message.split('\n')[0] ?? 'git failed' : 'git failed' };
  }
}

/**
 * The body to grade, with the head its proof must cite: the local `HEAD` for a body in a file, the open
 * pull request's head otherwise. A `## Fixes` record's code is in its rows' pull requests, not here, so
 * its head is not read (PRD 2741, s2).
 */
function proofSource({ ctx, exec, written, base, fixes }: { ctx: Context; exec: ExecText; written: ProofSource | undefined; base: string; fixes: boolean }): ProofSource {
  const source = written ?? openPullRequest({ root: ctx.root, exec, repo: ctx.config.repo.slug ?? undefined });
  if (fixes || source.kind === 'none') return source.kind === 'pull-request' ? { ...source, head: undefined } : source;
  return source.kind === 'file' ? { ...source, head: localHead(ctx.root, base, exec) } : source;
}

/**
 * The commit that first adds or changes `file` in the range, oldest first, with every path it changes
 * (PRD 3606); `undefined` when no commit of the range touches it.
 */
function reproductionCommit(root: string, base: string, file: string, exec: ExecText): { sha: string; paths: string[] } | undefined {
  const log = exec('git', ['log', '--reverse', '--no-merges', '--no-renames', '--format=%x1e%h', '--name-only', `${base}..HEAD`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  for (const record of log.split('\x1e').filter((part) => part.trim() !== '')) {
    const [sha = '', ...lines] = record.split('\n');
    const paths = lines.map((line) => line.trim()).filter(Boolean);
    if (paths.includes(file)) return { sha: sha.trim(), paths };
  }
  return undefined;
}

/**
 * A reader of the files as the merge-base of `base` and `HEAD` holds them (PRD 3606, N-PRODUCT-14: the
 * checks compare with the base branch): the file's text, `undefined` when git has no such file there.
 */
function baseReader(root: string, base: string, exec: ExecText): (file: string) => string | undefined {
  const run = (args: string[]) => exec('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  let mergeBase = base;
  try {
    mergeBase = run(['merge-base', base, 'HEAD']).trim() || base;
  } catch {
    // no common ancestor: the base itself is what the fix is compared with
  }
  return (file) => {
    try {
      return run(['show', `${mergeBase}:${file}`]);
    } catch {
      return undefined;
    }
  };
}

/**
 * The faults of the **Open pull requests** line (PRD 3606): the open pull requests are listed again through
 * `gh`, and every one that names the issue, names its ticket key or changes a production file of the fix
 * must be named on the line. The key is read from the record's title and its **Ref** line.
 */
function openFixesFaults({ ctx, exec, base, issue, body, pull }: { ctx: Context; exec: ExecText; base: string; issue: IssueNumber; body: string; pull: number | undefined }): string[] {
  const settings = { glossary: ctx.config.paths.glossary, acceptanceDir: ctx.config.acceptance.dir, testPaths: ctx.config.bug.testPaths };
  const paths = branchPaths(ctx.root, base, exec);
  const folder = `${bugRoot(ctx)}/`;
  const record = paths.find((path) => path.startsWith(folder) && path.endsWith('/bug.md') && new RegExp(`^0*${issue}-`).test(path.slice(folder.length)));
  let text = '';
  try {
    text = record === undefined ? '' : readFileSync(join(ctx.root, record), 'utf8');
  } catch {
    // no readable record: no key is searched for
  }
  const title = /^#\s+(.*)$/m.exec(text)?.[1] ?? '';
  const ref = /^[ \t]*[-*][ \t]+\*\*Ref:?\*\*:?[ \t]*(.*)$/m.exec(text)?.[1] ?? '';
  const { branch, opened } = listOpenPulls(ctx, exec);
  const delivery = `${ctx.config.paths.delivery}/`;
  return openFixFaults({
    body,
    issue,
    keys: ticketKeys(`${title}\n${ref}`),
    changed: paths.filter((path) => !path.startsWith(delivery) && !isTestPath(path, settings)),
    pull,
    branch,
    opened,
  });
}

/** The open pull requests, read once through `gh` with their files, and the current branch, whose pull request never counts. */
function listOpenPulls(ctx: Context, exec: ExecText): { branch: string | undefined; opened: OpenPulls } {
  const run = (file: string, args: string[]) => exec(file, args, { cwd: ctx.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
  let branch: string | undefined;
  try {
    branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  } catch {
    branch = undefined;
  }
  return { branch, opened: readOpenPulls(() => run('gh', ['pr', 'list', '--state', 'open', '--limit', '1000', '--json', 'number,title,body,headRefName,files'])) };
}

const OPEN_FIXES_USAGE = 'usage: omni bug open-fixes <n> [<file>...] [--keys <KEY>,...]';

/**
 * `omni bug open-fixes <n> [<file>…] [--keys <KEY>,…]` (bug #3627): the open pull requests already on issue
 * `<n>`'s defect, before the branch is made or the fix is pushed; the exit code (0 none, 1 a hit or no read).
 */
function openFixes(args: string[], { ctx, stdout, exec }: CommandIo): number {
  const { positional, flags } = parseArgs('bug open-fixes', args, { values: ['keys'] });
  const [number, ...files] = positional;
  if (number === undefined) throw usageError(OPEN_FIXES_USAGE);
  const issue = issueArg('bug open-fixes', '<n>', number);
  const keys = list(flags.keys);
  const wrong = keys.find((key) => ticketKeys(key).join() !== key);
  if (wrong !== undefined) throw usageError(`omni bug open-fixes: --keys "${wrong}" is not a ticket key (as PAY-77).`);
  const { branch, opened } = listOpenPulls(ctx, exec);
  if (opened.kind === 'unread') {
    println(stdout, `not judged: ${opened.why}`);
    return 1;
  }
  const changed = files.map((file) => file.replace(/^(\.\/)+/, ''));
  const hits = openFixHits({ issue, keys, changed, branch, pulls: opened.pulls });
  if (hits.length === 0) println(stdout, 'none');
  for (const hit of hits) println(stdout, `#${String(hit.number)} — ${hit.title} — ${hit.why}`);
  return hits.length === 0 ? 0 : 1;
}

/** The `bug-fix.proof` hooks for the paths a fix changes: with any, level A is the proof to reach first. */
function proofHooksFor(config: Context['config'], changed: readonly string[]): string[] {
  if (changed.length === 0) return [];
  const { before, replace, after } = resolveTerritory(resolveFlow(config), changed).hooks['bug-fix.proof'] ?? { before: [], replace: null, after: [] };
  return [...new Set([...before, ...(replace === null ? [] : [replace]), ...after].map((hook) => hook.path))];
}

/** The config a repository's default branch commits, read through `gh`; null when it commits none. */
function targetConfig(repo: string, gh: (args: string[]) => string): Context['config'] | null {
  let source: string;
  try {
    source = gh(['-H', 'Accept: application/vnd.github.raw+json', `repos/${repo}/contents/${CONFIG_FILE}`]);
  } catch (error) {
    if (firstLine(error).includes('HTTP 404')) return null;
    throw error;
  }
  return parseConfig(source, `${repo}'s ${CONFIG_FILE}`, { migrate: true, ignoreUnknownKeys: true });
}

/** Grades the body of a target's pull request against its head and that repository's own `bug-fix.proof` hooks (bug #3670). */
function targetProofFaults(body: string, pr: PullRef, { exec, ctx }: Pick<CommandIo, 'exec' | 'ctx'>): string[] {
  const head = readPullHead({ exec, root: ctx.root, ...pr });
  const gh = (args: string[]) => exec('gh', ['api', ...args], { cwd: ctx.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const grade = (proofHooks: string[]) => proofFaults({ kind: 'file', body, head }, parseIssue(1), { proofHooks });
  try {
    const config = targetConfig(pr.repo, gh);
    if (config === null) return grade([]);
    const changed = gh(['--paginate', `repos/${pr.repo}/pulls/${String(pr.number)}/files?per_page=100`, '--jq', '.[].filename']);
    return grade(proofHooksFor(config, changed.split('\n').filter(Boolean)));
  } catch (error) {
    return [...grade([]), `not judged: could not read the target's bug-fix.proof hooks: ${firstLine(error)}`];
  }
}

/** Grades the fix of issue `<n>` on the current branch; the exit code. */
function grade(args: string[], { ctx, stdout, exec }: CommandIo): number {
  const { positional, flags } = parseArgs('bug', args, { values: ['base', 'body-file'] });
  if (positional.length !== 1) throw usageError(USAGE);
  const issue = issueArg('bug', '<n>', positional[0]);
  const file = flags['body-file'];
  const written: ProofSource | undefined = file === undefined ? undefined : { kind: 'file', body: readUserFile('bug', ctx, file) };
  const base = rangeBase('bug', ctx, flags, exec);
  const graded: { source?: ProofSource; fixes?: boolean } = {};
  const changed = loggedPaths(ctx.root, base, exec);
  const verdict = bugVerdict({
    ctx,
    issue,
    changed,
    commits: ctx.config.signature === null ? undefined : rangeCommits(ctx.root, base, exec),
    laws: fixLaws(ctx, issue, base, exec),
    reproduction: {
      find: (file) => reproductionCommit(ctx.root, base, file, exec),
      settings: { glossary: ctx.config.paths.glossary, acceptanceDir: ctx.config.acceptance.dir, testPaths: ctx.config.bug.testPaths },
    },
    proof: ({ fixes }) => {
      const source = proofSource({ ctx, exec, written, base, fixes });
      Object.assign(graded, { source, fixes });
      // PRD 3606: the lines of a body that was read are read again; a `## Fixes` record's code is in its rows' pull requests.
      const evidence = source.kind === 'none' || fixes
        ? []
        : evidenceFaults({ body: source.body, base, read: baseReader(ctx.root, base, exec), settings: { glossary: ctx.config.paths.glossary, acceptanceDir: ctx.config.acceptance.dir, testPaths: ctx.config.bug.testPaths } });
      const open = source.kind === 'none' || fixes
        ? []
        : openFixesFaults({ ctx, exec, base, issue, body: source.body, pull: source.kind === 'pull-request' ? source.pr : undefined });
      return [...proofFaults(source, issue, { proofHooks: proofHooksFor(ctx.config, changed) }), ...evidence, ...open];
    },
  });
  const rows = graded.fixes === true && graded.source !== undefined ? rowsHeadFaults({ ctx, exec, source: graded.source, folder: verdict.folder }) : [];
  const failures = [...verdict.failures, ...rows];
  println(stdout, failures.length === 0 ? 'ok' : 'not ok');
  for (const failure of failures) println(stdout, `- ${failure}`);
  return failures.length === 0 ? 0 : 1;
}

const HeadAnswerSchema = z.object({ headRefOid: z.string().min(1), commits: z.array(z.object({ oid: z.string() })).optional() });

/** The head of `repo#number` read through `gh pr view`; `unread` with gh's own words when it cannot be (PRD 2741). */
function readPullHead({ exec, root, repo, number }: { exec: ExecText; root: string; repo: string; number: number }): Head {
  const label = `${repo}#${number}`;
  try {
    const text = exec('gh', ['pr', 'view', String(number), '--repo', repo, '--json', 'headRefOid,commits'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const answer = HeadAnswerSchema.safeParse(JSON.parse(text));
    if (!answer.success) return { kind: 'unread', label, why: 'gh gave no head commit' };
    const { headRefOid, commits } = answer.data;
    return { kind: 'read', sha: headRefOid, commits: (commits ?? []).map((commit) => commit.oid), subject: `${label}'s head`, of: label };
  } catch (error) {
    return { kind: 'unread', label, why: firstLine(error) };
  }
}

/** The first line gh said when it failed: its stderr, else the error's own message. */
function firstLine(error: unknown): string {
  const stderr = typeof error === 'object' && error !== null && 'stderr' in error ? String(error.stderr).trim() : '';
  const said = stderr || (error instanceof Error ? error.message : '');
  return said.split('\n')[0] || 'gh failed';
}

/**
 * A `## Fixes` record's proof must cite the head of one of its rows' pull requests (PRD 2741): the code
 * is in those pull requests, not on this branch. Asks gh nothing for a proof that cites no commit (a
 * not-produced one, or the fault `proofFaults` already gave) or a record whose rows name no pull request.
 */
function rowsHeadFaults({ ctx, exec, source, folder }: { ctx: Context; exec: ExecText; source: ProofSource; folder: string | null }): string[] {
  if (source.kind === 'none' || folder === null) return [];
  const section = proofSection(source.body);
  const cited = section === undefined ? undefined : citedCommit(section);
  const fixes = parseSections(readFileSync(join(ctx.root, folder, 'bug.md'), 'utf8')).get('Fixes');
  if (cited === undefined || fixes === undefined) return [];
  const rows = fixesPulls(ctx.config, fixes).map(({ repo, number }) => ({ label: `${repo}#${number}`, head: readPullHead({ exec, root: ctx.root, repo, number }) }));
  return rowHeadFaults(cited, rows);
}

/** Prints the one line a call stops with: exit 1. */
function refuse(stderr: Out, line: string): number {
  println(stderr, line);
  return 1;
}

/** What a product verb is handed: this checkout's context and the injected options. */
type ProductIo = FreeIo & BugOptions & Pick<CommandIo, 'ctx'>;

type ProductArgs = { key: string; file: string; bug: string | null; create: boolean; bodyFile: string | null; pr: PullRef | null };

const PULL_REQUEST = /^([\w.-]+\/[\w.-]+)#(\d+)$/;

type ProductFlags = Partial<Record<'new' | 'bug' | 'body-file' | 'pr', string | true>>;

/** The usage error the flags of `check` earn: the proof's body and the pull request it belongs to go together. */
function checkFault(flags: ProductFlags): string | null {
  const pr = flags.pr;
  const body = flags['body-file'];
  if (flags.new === true && flags.bug !== undefined) return 'omni bug check: --new and --bug are two ways to name the bug: give one.';
  if (body !== undefined && pr === undefined) return 'omni bug check: --body-file needs --pr <owner/repo>#<n>, the fix pull request it belongs to';
  if (pr === undefined) return null;
  if (typeof pr !== 'string' || !PULL_REQUEST.test(pr)) return `omni bug check: --pr "${pr}" is not a pull request (as acme/api#41).`;
  return body === undefined ? 'omni bug check: --pr is for a --body-file.' : null;
}

/** The pull request `--pr` names, or null when none was given. */
function pullArg(value: string | true | undefined): PullRef | null {
  const match = PULL_REQUEST.exec(typeof value === 'string' ? value : '');
  return match === null ? null : { repo: match[1] ?? '', number: Number(match[2]) };
}

/** The usage error a flag combination earns, or null when `check` or `push` may take it. */
function flagFault(verb: 'check' | 'push', flags: ProductFlags): string | null {
  if (verb === 'check') return checkFault(flags);
  if (flags.pr !== undefined) return 'omni bug push: --pr is for check.';
  if (flags['body-file'] !== undefined) return 'omni bug push: --body-file is for check.';
  if (flags.new === true && flags.bug !== undefined) return 'omni bug push: --new and --bug are two ways to name the bug: give one.';
  return flags.new !== true && flags.bug === undefined ? 'omni bug push: say where it goes: --new for the next bug of the product, or --bug <n>.' : null;
}

function productArgs(verb: 'check' | 'push', rest: string[]): ProductArgs {
  const { positional, flags } = parseArgs(`bug ${verb}`, rest, { values: ['product', 'bug', 'body-file', 'pr'], booleans: ['new'] });
  const key = flags.product ?? '';
  if (!isProductKey(key)) throw usageError(`omni bug ${verb}: --product "${key}" needs a product key (lowercase kebab-case, as mobile).`);
  if (positional.length !== 1) throw usageError(USAGE);
  const fault = flagFault(verb, flags);
  if (fault !== null) throw usageError(fault);
  return { key, file: positional[0] ?? '', bug: flags.bug ?? null, create: flags.new === true, bodyFile: flags['body-file'] ?? null, pr: pullArg(flags.pr) };
}

/** What a product verb starts from: its arguments, the record read, the connection and the grade; or its exit code. */
async function prepare(verb: 'check' | 'push', rest: string[], io: ProductIo) {
  const args = productArgs(verb, rest);
  let record: string;
  try {
    record = readFileSync(resolve(io.ctx.root, args.file), 'utf8');
  } catch {
    return refuse(io.stderr, `${args.file} cannot be read`);
  }
  const askUrl = io.ctx.config.ask.url;
  if (!askUrl) return refuse(io.stderr, 'off');
  const client = signedInClient({ askUrl, tokens: io.tokens, home: io.home, fetch: io.fetch ?? globalThis.fetch, callMs: io.callMs });
  if (!client) return refuse(io.stderr, 'no sign-in (omni signin)');
  const repo = io.ctx.config.repo.slug ?? null;
  return { args, askUrl, client, repo, record, graded: await gradeBugFile({ key: args.key, repo, record, client }) };
}

/** The check of the record's `## Still open` points: skipped with `--new`, said so on one line. */
function stillOpenLines(args: ProductArgs, io: ProductIo, record: string): string[] {
  const body = parseSections(record).get('Still open');
  if (stillOpenBullets(body).length === 0) return [];
  if (args.create) {
    println(io.stdout, 'omni bug check: --new, the Still open points are not checked (the bug has no number yet).');
    return [];
  }
  const seq = args.bug === null ? null : bugSeqArg(args.key, args.bug);
  if (seq === null) return [`the Still open points need --bug <n> (or ${args.key}-B<n>) to look for their follow-up files, or --new to skip them.`];
  return stillOpenViolations({ record: 'bug.md', body, source: `${args.key}-B${seq}`, deliveryDir: join(io.ctx.root, io.ctx.config.paths.delivery) });
}

async function checkProduct(rest: string[], io: ProductIo): Promise<number> {
  const prepared = await prepare('check', rest, io);
  if (typeof prepared === 'number') return prepared;
  const { args, graded } = prepared;
  const proof = args.bodyFile === null || args.pr === null ? [] : targetProofFaults(readUserFile('bug check', io.ctx, args.bodyFile), args.pr, io);
  const lines = [...(graded.ok ? graded.violations : graded.lines), ...proof, ...stillOpenLines(args, io, prepared.record)];
  if (lines.length > 0) {
    println(io.stdout, formatFailure(`omni bug check — ${args.file}: violation(s):`, lines.map((line) => `${args.file}: ${line}`)));
    return 1;
  }
  const rows = graded.ok ? graded.rows.length : 0;
  println(io.stdout, formatPass(`omni bug check — ${args.file}: ${rows} Fixes row(s), each in a repository of product ${args.key}.`));
  return 0;
}

/**
 * Grades the `## Proof` of one target's pull request of a mega bug fix (bug 3661): the body in a file,
 * against the head of the pull request `--pr` names. It reads no record and asks the server nothing.
 */
function checkTarget(rest: string[], io: CommandIo): number {
  const { positional, flags } = parseArgs('bug check', rest, { values: ['body-file', 'pr'] });
  const fault = checkFault(flags);
  if (fault !== null) throw usageError(fault);
  const pr = pullArg(flags.pr);
  if (pr === null || flags['body-file'] === undefined || positional.length > 0) throw usageError(USAGE);
  const label = `${pr.repo}#${pr.number}`;
  const faults = targetProofFaults(readUserFile('bug check', io.ctx, flags['body-file']), pr, io);
  println(io.stdout, faults.length === 0
    ? formatPass(`omni bug check — ${label} carries its proof.`)
    : formatFailure(`omni bug check — ${label}: violation(s):`, faults.map((line) => `${label}: ${line}`)));
  return faults.length === 0 ? 0 : 1;
}

async function pushProduct(rest: string[], io: ProductIo): Promise<number> {
  const prepared = await prepare('push', rest, io);
  if (typeof prepared === 'number') return prepared;
  const { args, askUrl, client, repo, graded } = prepared;
  if (!graded.ok) return refuse(io.stderr, graded.lines.join('\n'));
  if (graded.violations.length > 0) {
    return refuse(io.stderr, formatFailure(`omni bug push — ${args.file}: nothing was sent:`, graded.violations.map((line) => `${args.file}: ${line}`)));
  }
  let seq: number | null = null;
  if (!args.create) {
    seq = bugSeqArg(args.key, args.bug ?? '');
    if (seq === null) throw usageError(`omni bug push: --bug "${args.bug}" is not a bug of product ${args.key} (as 74 or ${args.key}-B74).`);
  }
  const sent = await pushProductBug({ key: args.key, seq, repo, graded, askUrl, client });
  if (!sent.ok) return refuse(io.stderr, sent.line);
  println(io.stdout, bugPushedLines(sent.pushed));
  return 0;
}

export const bug = {
  withoutContext: true,
  async run(args: string[], io: FreeIo & BugOptions) {
    if (args[0] === 'check' || args[0] === 'push') {
      if (args.includes('--product')) {
        const productIo = { ...io, ctx: loadContext(io.cwd, { exec: io.exec }) };
        return args[0] === 'check' ? checkProduct(args.slice(1), productIo) : pushProduct(args.slice(1), productIo);
      }
    }
    const commandIo: CommandIo = { ctx: loadContext(io.cwd, { exec: io.exec }), stdout: io.stdout, stderr: io.stderr, exec: io.exec, env: io.env, vars: io.vars };
    if (args[0] === 'check') return synchronous(checkTarget)(args.slice(1), commandIo);
    if (args[0] === 'open-fixes') return synchronous(openFixes)(args.slice(1), commandIo);
    return args[0] === 'film' ? synchronous(film)(args.slice(1), commandIo) : synchronous(grade)(args, commandIo);
  },
} satisfies FreeCommand;

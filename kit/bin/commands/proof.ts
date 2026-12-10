// `omni proof session [<file>]` — writes the signed-in Playwright session `/omni:prove` films with
// (`proof.setup`), to `<file>` or to `$PROOF_STORAGE_STATE`, from the person's own `omni signin`, its
// cookie on the host of `$PROOF_URL` (the address filmed, a preview's) or else of `ask.url`
// (`../../lib/proof/session.ts`). It renews the sign-in first, so the session holds a full hour, and
// prints `signed in as <email> until <HH:MM>`. No sign-in, or one the server refuses, is
// `no sign-in (omni signin)`, and a server that does not answer `unreachable`: exit 1, no file.
//
// `omni proof push [--kind bug] <n> <dir>` — sends a proof run `/omni:prove` recorded to PRD n's dossier on the
// Omni page (PRD 798's spec, "The Omni page"), and prints the Proof tab's link, then the GIF's stable link on a
// second line when the run sent a `preview.gif`. With `--kind bug` (PRD 1972) the run goes to the bug dossier
// of issue n and the first line is the bug page's link; a bug run that also sent `before.webm` or `after.webm`
// (PRD 2100) prints one more line per clip, before first, after the GIF's: its stable link, served by
// `GET /api/proofs/<run>/<clip>`. `--kind prd`, or no `--kind`, sends and prints exactly what it did before.
// Any other kind is a usage error, exit 2.
//
// It reads `<dir>/run.json` and the files it names (`../../lib/proof/run.ts`), refusing before anything
// is sent what the app would refuse: a type other than .webm, .gif, .ts or .txt is `refused (400)`, a
// file over 50 MB `refused (413)`. Then it asks for a signed upload link per file, puts each file to its
// own, and registers the run (`../../lib/proof/push.ts`).
//
// It never blocks the skill that runs it, and speaks as `omni dossier link` does: anything that stops it
// is exit 1 with one line — `none` (PRD n has no dossier; for `--kind bug`, `none (push the dossier
// first: omni dossier push <n> --kind bug)`), `off`, `no sign-in (omni signin)`,
// `unreachable (<the call>[: timed out])`, `refused (<status>)` or `refused (403): <the server's reason>`. A
// local refusal carries its reason after the status. Exit 2 is the kit not installed here, a config that does
// not read, a folder without run.json, or arguments it cannot run.
//
// A call that got no reply, a 5xx or a 429 is tried again first, twice at most for the whole push, 1 s then 2 s
// later, the kit token's exchange and each file's upload included (bug #3626).
//
// It runs before a context exists, like `dossier`, so that a test can hand it `tokens`, `home`, `fetch`,
// `callMs` and `sleep`, the pause between two tries; it loads the context itself.
import { defined } from '../../lib/narrow.ts';
import { writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { askClient, AskCallError } from '../../lib/ask/client.ts';
import type { Fetch, TokenStore } from '../../lib/ask/client.ts';
import { homeTokens } from '../../lib/ask/client-tokens.ts';
import { credentialsHost, signedInClient } from '../../lib/ask/credentials.ts';
import { appRetries } from '../../lib/ask/retry.ts';
import type { Sleep } from '../../lib/ask/retry.ts';
import { dossierSwitch } from '../../lib/config.ts';
import { loadContext } from '../../lib/context.ts';
import { ProofReplyError, pushProof } from '../../lib/proof/push.ts';
import { ProofRunRefused, readRun, RUN_FILE } from '../../lib/proof/run.ts';
import type { ProofRun } from '../../lib/proof/run.ts';
import { SessionRefused, storageState } from '../../lib/proof/session.ts';
import { parseArgs, prdArg, println, usageError } from '../args.ts';
import type { FreeCommand, FreeIo, Out, Vars } from '../io.ts';
import type { PrdNumber } from '../../lib/ids.ts';

/** What a test hands `omni proof` beyond `main()`'s own. */
type ProofOptions = { tokens?: TokenStore | undefined; home?: string | undefined; fetch?: Fetch; callMs?: number | undefined; sleep?: Sleep | undefined };

/** What a call is handed: the streams and the options. */
type CallIo = { stdout: Out; stderr: Out; tokens: TokenStore | undefined; home: string | undefined; fetch: Fetch; callMs: number | undefined; sleep?: Sleep | undefined };

const USAGE = 'usage: omni proof push [--kind bug] <n> <dir> | omni proof session [<file>]';
const NO_SIGN_IN = 'no sign-in (omni signin)';

/** The one line a failed call is reported with, as `omni dossier link` words it. */
function skipLine(error: unknown, { prd, kind }: { prd: PrdNumber; kind: 'bug' | undefined }): string {
  if (error instanceof ProofReplyError) return `refused (${error.message})`;
  if (!(error instanceof AskCallError)) throw error;
  if (error.status === null) return `unreachable (${error.message.replace(/: unreachable$/, '')})`;
  if (error.status === 404) return kind === 'bug' ? `none (push the dossier first: omni dossier push ${prd} --kind bug)` : 'none';
  return error.status === 403 && error.reason ? `refused (403): ${error.reason}` : `refused (${error.status})`;
}

/** The `--kind` a push names: `bug`, or undefined for a PRD's (`prd` or none); another is a usage error. */
function kindOf(kind: string | undefined): 'bug' | undefined {
  if (kind === undefined || kind === 'prd') return undefined;
  if (kind === 'bug') return 'bug';
  throw usageError(`${USAGE} (--kind is prd or bug, not ${kind})`);
}

/** What `omni proof push [--kind bug] <n> <dir>` or `omni proof session [<file>]` names, or a usage error. */
function argsOf(
  args: string[],
  proof: Vars['proof'],
): { verb: 'session'; file: string } | { verb: 'push'; prd: PrdNumber; dir: string; kind: 'bug' | undefined } {
  const { positional, flags } = parseArgs('proof', args, { values: ['kind'] });
  const [verb, first, second, ...rest] = positional;
  const kind = kindOf(flags.kind);
  if (verb === 'session') return { verb, file: sessionFile(first ?? proof?.storageState, second, kind) };
  if (verb !== 'push' || second === undefined || rest.length) throw usageError(USAGE);
  return { verb, prd: prdArg('proof push', '<n>', first), dir: second, kind };
}

/** The file `omni proof session` writes to, or a usage error: it takes one file and no kind. */
function sessionFile(file: string | undefined, extra: string | undefined, kind: 'bug' | undefined): string {
  if (!file || extra !== undefined || kind !== undefined) throw usageError(`${USAGE} (session needs <file> or PROOF_STORAGE_STATE)`);
  return file;
}

/** The run in `dir`, or the one line a local refusal is reported with. */
function localRun(cwd: string, dir: string): { line: string; run?: undefined } | { run: ProofRun; line?: undefined } {
  const folder = isAbsolute(dir) ? dir : resolve(cwd, dir);
  let run;
  try {
    run = readRun(folder);
  } catch (error) {
    if (!(error instanceof ProofRunRefused)) throw error;
    return { line: `refused (${error.status}): ${error.message}` };
  }
  if (!run) throw usageError(`omni proof push: ${dir} holds no ${RUN_FILE}.`);
  return { run };
}

/** Sends the run and prints its links, or the one line that stopped it; the exit code. */
async function send(
  { toggle, repo, prd, kind, run }: { toggle: { askUrl: string }; repo: string; prd: PrdNumber; kind: 'bug' | undefined; run: ProofRun },
  { stdout, stderr, tokens, home, fetch, callMs, sleep }: CallIo,
): Promise<number> {
  const client = signedInClient({ askUrl: toggle.askUrl, tokens, home, fetch, callMs, retries: appRetries(sleep) });
  if (!client) {
    println(stderr, NO_SIGN_IN);
    return 1;
  }
  let pushed;
  try {
    pushed = await pushProof({ client, repo, prd, ...(kind ? { kind } : {}), run });
  } catch (error) {
    println(stderr, skipLine(error, { prd, kind }));
    return 1;
  }
  println(stdout, pushed.tab);
  if (pushed.gif) println(stdout, pushed.gif);
  for (const clip of pushed.clips ?? []) println(stdout, clip);
  return 0;
}

/** `HH:MM`, local time, of a moment in seconds. */
const clock = (seconds: number): string => new Date(seconds * 1000).toTimeString().slice(0, 5);

/** The access token of a sign-in renewed just now, or the one line that stopped it. */
async function renewedToken(
  askUrl: string,
  { tokens, home, fetch, callMs }: Omit<CallIo, 'stdout' | 'stderr'>,
): Promise<{ line: string; host?: undefined; token?: undefined } | { host: string; token: string; line?: undefined }> {
  const host = credentialsHost(askUrl);
  const store = tokens ?? homeTokens(home ? { home } : undefined);
  if (!store.read(host)) return { line: NO_SIGN_IN };
  const outcome = await askClient({ baseUrl: askUrl, host, tokens: store, fetch, ...(callMs ? { callMs } : {}) }).renew();
  if (outcome === 'renewed') return { host, token: defined(store.read(host), `the sign-in of ${host}`).access_token };
  return { line: outcome === 'refused' ? NO_SIGN_IN : 'unreachable' };
}

/** The session a token makes, or null when it is not a sign-in the app would take. */
function sessionFor(token: string, host: string): ReturnType<typeof storageState> | null {
  try {
    return storageState(token, { host });
  } catch (error) {
    if (error instanceof SessionRefused) return null;
    throw error;
  }
}

/**
 * The host of the address a run films (`PROOF_URL`, a preview's), or undefined for ask.url's own. The
 * address is a URL: `main()` refuses one that is not, naming the variable, before any command runs.
 */
function targetHost(url: string | undefined): string | undefined {
  return url ? new URL(url).hostname : undefined;
}

/** Renews the sign-in and writes the session to `file`, or prints the one line that stopped it; the exit code. */
async function writeSession(
  { askUrl, file, target }: { askUrl: string; file: string; target: string | undefined },
  { stdout, stderr, ...io }: CallIo,
): Promise<number> {
  const renewed = await renewedToken(askUrl, io);
  const made = renewed.token ? sessionFor(renewed.token, target ?? renewed.host) : null;
  if (!made) {
    println(stderr, renewed.line ?? NO_SIGN_IN);
    return 1;
  }
  writeFileSync(file, JSON.stringify(made.state), { mode: 0o600 });
  println(stdout, `signed in as ${made.email ?? 'you'} until ${clock(made.expiresAt)}`);
  return 0;
}

export const proof = {
  withoutContext: true,
  async run(args: string[], { cwd, stdout, stderr, exec, vars, tokens, home, fetch = globalThis.fetch, callMs, sleep }: FreeIo & ProofOptions) {
    const parsed = argsOf(args, vars.proof);
    const ctx = loadContext(cwd, { exec });
    if (parsed.verb === 'session') {
      const askUrl = ctx.config.ask.url;
      if (!askUrl) throw usageError('omni proof session: no sign-in server here — set ask.url in the config.');
      const file = isAbsolute(parsed.file) ? parsed.file : resolve(cwd, parsed.file);
      return writeSession({ askUrl, file, target: targetHost(vars.proof?.url) }, { stdout, stderr, tokens, home, fetch, callMs });
    }
    const { prd, dir, kind } = parsed;
    const toggle = dossierSwitch(ctx.config);
    if (!toggle.on) {
      println(stderr, 'off');
      return 1;
    }
    const repo = ctx.config.repo.slug;
    if (!repo) throw usageError('omni proof: no repository slug — set repo.slug in the config.');
    const local = localRun(cwd, dir);
    if (local.run === undefined) {
      println(stderr, local.line);
      return 1;
    }
    return send({ toggle, repo, prd, kind, run: local.run }, { stdout, stderr, tokens, home, fetch, callMs, sleep });
  },
} satisfies FreeCommand;

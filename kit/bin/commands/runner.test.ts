// `omni runner` through `main()` (PRD 1830, s2): a fixture checkout with its own origin, a fake Omni app
// (an injected `fetch`), a fake `claude` on the PATH and a fake tmux that runs the job's command as a
// plain child process. Nothing here calls GitHub, the Omni app or Claude, nor reads the real machine's
// health: each runner samples a fixed machine, quiet unless a test says otherwise (PRD 2102).
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess, ExecFileSyncOptions } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import type { Tokens } from '../../lib/ask/schema.ts';
import { repoOfRemote } from '../../lib/runner/checkouts.ts';
import type { MachineReads } from '../../lib/runner/health.ts';
import { githubTokenFile, saveGithubToken } from '../../lib/runner/github-token.ts';
import { senderLine } from '../../lib/runner/sender.ts';
import { tmuxArgs, tmuxTerminal } from '../../lib/runner/terminal.ts';
import type { JobSession, Terminal } from '../../lib/runner/terminal.ts';
import { main } from '../omni.ts';

const ASK = 'https://omni.test';
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * A checkout `repos/widgets` of `acme/widgets`, its origin a bare repository beside it, and an empty home.
 * With `pin`, the repository's bin carries that omni version, as a built bundle does (PRD 2100, s4).
 */
function fixture({ pin }: { pin?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'omni-runner-'));
  const origin = join(root, 'remote', 'acme', 'widgets.git');
  mkdirSync(origin, { recursive: true });
  git(origin, 'init', '-q', '--bare', '-b', 'main');
  const seed = join(root, 'seed');
  mkdirSync(join(seed, '.omni-loop'), { recursive: true });
  writeFileSync(join(seed, '.omni-loop', 'config.yml'), `kit: 1\nrepo:\n  slug: acme/widgets\nask:\n  url: ${ASK}\n`);
  if (pin !== undefined) {
    mkdirSync(join(seed, '.omni-loop', 'bin'), { recursive: true });
    writeFileSync(join(seed, '.omni-loop', 'bin', 'omni.mjs'), `define_OMNI_BUNDLE_default = { home: "acme/kit", version: "${pin}" };\n`);
  }
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'seed');
  git(seed, 'push', '-q', origin, 'main');
  const repos = join(root, 'repos');
  mkdirSync(repos);
  git(repos, 'clone', '-q', origin, 'widgets');
  mkdirSync(join(repos, 'not-a-checkout'));
  const home = join(root, 'home');
  mkdirSync(home);
  // The fake claude: prints the line it read on its standard input, sleeps when the line says so,
  // then prints a pull request of another repository, and ends on a hand-off naming one of the job's
  // (bug 2365: the job's pull request is one its hand-off or a `gh pr create` names).
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'claude'),
    [
      '#!/bin/sh',
      'line=$(cat)',
      'echo "claude read: $line"',
      'case "$line" in *sleep-*) sleep "${line##*sleep-}" ;; esac',
      // A job held until a file appears: the test, not the clock, says when it ends.
      'case "$line" in *hold-*) until [ -e "${line##*hold-}" ]; do sleep 0.05; done ;; esac',
      'case "$line" in *lines-*) seq -f "line %g" 1 "${line##*lines-}" ;; esac',
      'echo "see https://github.com/acme/other/pull/9"',
      `echo '${JSON.stringify({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0, duration_ms: 1000, result: 'opened https://github.com/acme/widgets/pull/42' })}'`,
      'case "$line" in *push*) git push -q -u origin HEAD 2>/dev/null ;; esac',
      // PRD 2809, s2: work left uncommitted, as a run cut short leaves it.
      'case "$line" in *edit*) echo work > work.md ;; esac',
      'case "$line" in *fail*) exit 3 ;; esac',
      '',
    ].join('\n'),
  );
  chmodSync(join(bin, 'claude'), 0o755);
  return { root, repos, home, bin, checkout: join(repos, 'widgets') };
}

/** The Omni App's grant a fake job carries unless it names its own `github`. */
const DEFAULT_GRANT = { token: ['ghs', 'fakeDefaultTokenOfTheJob0123456789'].join('_'), expiresAt: '2099-01-01T00:00:00Z', login: 'omni-acme[bot]', email: '42+omni-acme[bot]@users.noreply.github.com' };

type Call = { method: string; path: string; body: unknown };

/** The fake Omni app: register answers `r1`, `next` hands each queued job once, then holds briefly. */
function fakeApp({ jobs = [], cancel = false, unreachable = 0, status, ended = false, lost = 0, strict = false, fresh = [] }: {
  jobs?: unknown[]; cancel?: boolean; unreachable?: number; status?: number; ended?: boolean;
  /** How many job reports carrying lines answer 503 first, storing nothing. */
  lost?: number;
  /** An app older than PRD 2175: a job report carrying `released` or `releaseError` answers 400. */
  strict?: boolean;
  /** What a request for a fresh token of a job's app answers (PRD 2433, s3), in turn: a token, or a refusal; none left is a 404. */
  fresh?: ({ token: string; expiresAt: string } | { status: number; error: string })[];
} = {}) {
  const calls: Call[] = [];
  const queue = [...jobs];
  let failures = unreachable;
  let losses = lost;
  /** The lines stored, by their number, each once: a report sent twice adds nothing, as the app's append. */
  const stored = new Map<number, string>();
  const store = (body: unknown): Response | null => {
    const { from, lines } = (body ?? {}) as { from?: number; lines?: string[] };
    if (from === undefined || lines === undefined) return null;
    if (losses > 0) {
      losses -= 1;
      return reply(503, { error: 'down' });
    }
    lines.forEach((text, index) => {
      if (!stored.has(from + index)) stored.set(from + index, text);
    });
    return null;
  };
  const reply = (code: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status: code });
  const next = async (): Promise<Response> => {
    const job = queue.shift();
    // Every job comes with the Omni App's grant (PRD 2573); a job names `github: null` to come without.
    if (job) return reply(200, typeof job === 'object' &&!('github' in job) ? { ...job, github: DEFAULT_GRANT } : job);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return reply(204);
  };
  /** Whether a report carries what a runner released (PRD 2175). */
  const carriesRelease = (body: unknown): boolean => typeof body === 'object' && body !== null && ('released' in body || 'releaseError' in body);
  const report = (body: unknown): Response => {
    if (strict && carriesRelease(body)) return reply(400, { error: 'unknown keys' });
    if (ended) return reply(409, { error: 'This job has ended.' });
    return store(body) ?? reply(200, cancel ? { cancel: true } : {});
  };
  const answers = [...fresh];
  /** A request for a fresh token of a job's app: the next answer in turn. */
  const token = (): Response => {
    const answer = answers.shift();
    if (answer === undefined) return reply(404, { error: 'No fresh token was queued.' });
    return 'token' in answer ? reply(200, answer) : reply(answer.status, { error: answer.error });
  };
  const route = (pathname: string, body: unknown): Promise<Response> | Response => {
    if (status !== undefined) return reply(status, { error: 'no' });
    if (pathname === '/api/runners/register') return reply(200, { id: 'r1' });
    if (pathname === '/api/runners/next') return next();
    if (/^\/api\/runners\/jobs\/[^/]+\/github-token$/.test(pathname)) return token();
    if (pathname.startsWith('/api/runners/jobs/')) return report(body);
    return reply(404);
  };
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const { pathname } = new URL(url);
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ method: init.method ?? 'GET', path: pathname, body });
    if (failures > 0) {
      failures -= 1;
      throw new TypeError('fetch failed');
    }
    return route(pathname, body);
  };
  const updates = () => calls.filter((call) => call.path.startsWith('/api/runners/jobs/') && !call.path.endsWith('/github-token')).map((call) => call.body as Record<string, unknown>);
  /** The requests for a fresh token, by the job they name. */
  const tokenRequests = () => calls.filter((call) => call.path.endsWith('/github-token')).map((call) => call.path.split('/')[4]);
  return { calls, fetch, updates, stored, tokenRequests };
}

/** The fake tmux: runs the session's command as a child process, its variables added to this one's.
 * `dies` starts each session's command as one that ends at once, writing no exit code. `exits` starts it as a job's
 * end, slowed (bug 3546): its exit file created empty, held so for `emptyMs`, then its code written in, the two steps a
 * job's write of its exit code takes, as far apart as a loaded machine can leave them. */
function fakeTerminal({ dies = false, says = null, exits = null }: { dies?: boolean; says?: string | null; exits?: { code: number; emptyMs: number } | null } = {}) {
  const sessions: JobSession[] = [];
  const stopped: string[] = [];
  const children = new Map<string, ChildProcess>();
  const terminal: Terminal = {
    start(session) {
      sessions.push(session);
      const log = session.argv[session.argv.indexOf('--log') + 1] ?? '';
      const exit = session.argv[session.argv.indexOf('--exit') + 1] ?? '';
      const ending = exits === null ? null : [
        `const fs = require('node:fs'); const fd = fs.openSync(${JSON.stringify(exit)}, 'w');`,
        `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${String(exits.emptyMs)});`,
        `fs.writeSync(fd, ${JSON.stringify(`${String(exits.code)}\n`)}); fs.closeSync(fd);`,
      ].join(' ');
      const [file = '', ...args] = says !== null ? [process.execPath, '-e', `require('node:fs').appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(says)})`] : ending !== null ? [process.execPath, '-e', ending] : dies ? ['false'] : session.argv;
      children.set(session.name, spawn(file, args, { cwd: session.cwd, env: { ...process.env, ...session.env }, stdio: 'ignore' }));
    },
    stop(name) {
      stopped.push(name);
      children.get(name)?.kill('SIGKILL');
    },
    alive(name) {
      const child = children.get(name);
      return child !== undefined && child.exitCode === null && child.signalCode === null;
    },
  };
  return { terminal, sessions, stopped };
}

/**
 * The Omni plugin as `claude plugin list --json` shows it, and what `claude plugin update` does to it:
 * each update takes the next of `outcomes` (a version it moves the plugin to, `nothing`, or `fails`),
 * `nothing` once they run out (PRD 2100, s4).
 */
function fakePlugin({ version, installed = true, outcomes = [] }: { version: string; installed?: boolean; outcomes?: string[] }) {
  const state = { version };
  const calls: string[] = [];
  const handle = (args: readonly string[]): string => {
    const call = args.join(' ');
    calls.push(call);
    if (call === 'plugin list --json') return JSON.stringify(installed ? [{ id: 'omni@omni-loop', version: state.version, scope: 'user' }] : []);
    if (call === 'plugin update omni@omni-loop') {
      const outcome = outcomes.shift() ?? 'nothing';
      if (outcome === 'fails') throw Object.assign(new Error('Command failed: claude plugin update'), { stderr: 'could not reach the marketplace\n' });
      if (outcome !== 'nothing') state.version = outcome;
      return 'omni is up to date\n';
    }
    return '';
  };
  return { handle, calls, state, updates: () => calls.filter((call) => call === 'plugin update omni@omni-loop').length };
}

/**
 * GitHub as `gh` shows it to the runner's release (PRD 2175): `pr list` answers `prs`, every one an open
 * draft carrying `omni:in-progress`, `api …/comments` the comments of one, and every other call
 * succeeds. Each call is kept. Nothing reaches GitHub.
 */
function fakeGh(prs: { number: number; comments: string[] }[] = []) {
  const calls: string[] = [];
  /** The `GH_TOKEN` each call ran with (PRD 2433, s3): none for a call that ran as the machine's own `gh`. */
  const tokens: (string | undefined)[] = [];
  const handle = (args: readonly string[], options?: ExecFileSyncOptions): string => {
    const call = args.join(' ');
    calls.push(call);
    tokens.push(options?.env?.GH_TOKEN);
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(prs.map((pr) => ({ number: pr.number, isDraft: true, labels: [{ name: 'omni:in-progress' }] })));
    const comments = /^api repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments/.exec(call);
    if (comments) return `${JSON.stringify(prs.find((pr) => pr.number === Number(comments[1]))?.comments ?? [])}\n`;
    return '';
  };
  return { handle, calls, tokens };
}

/** A claim's status comment, as `/omni:pr` writes it for a runner's job. */
const claimedBy = (job: string): string => `<!-- omni-outbox-status -->\n**Status:** claimed\n- job: ${job} · runner box-1`;

/** `claude` installed and signed in, and tmux, unless told otherwise; `gh` answers from `gh`; every other command runs. */
function fakeExec({ claude = true, signedIn = true, plugin, gh = fakeGh() }: { claude?: boolean; signedIn?: boolean; plugin?: ReturnType<typeof fakePlugin>; gh?: Pick<ReturnType<typeof fakeGh>, 'handle'> } = {}) {
  return (file: string, args: readonly string[], options: ExecFileSyncOptions): string => {
    if (file === 'gh') return gh.handle(args, options);
    if (file === 'claude') {
      if (!claude) throw new Error('spawnSync claude ENOENT');
      if (args[0] === 'auth') return signedIn ? '{"loggedIn": true}' : '{"loggedIn": false}';
      if (plugin && args[0] === 'plugin') return plugin.handle(args);
      return '2.0.0 (Claude Code)';
    }
    if (file === 'tmux') return 'tmux 3.4';
    return execFileSync(file, args, { ...options, encoding: 'utf8' });
  };
}

function memoryTokens(entry: Tokens | null = { access_token: 'access-1', refresh_token: 'refresh-1' }) {
  const store: Record<string, Tokens> = entry ? { 'omni.test': entry } : {};
  return { read: (host: string) => store[host] ?? null, write: (host: string, tokens: Tokens) => { store[host] = tokens; } };
}

function out() {
  const lines: string[] = [];
  return { lines, stream: { write: (text: string) => lines.push(text) }, text: () => lines.join('') };
}

const running: AbortController[] = [];
afterEach(() => {
  for (const stop of running.splice(0)) stop.abort();
});

const GB = 1024 ** 3;

/** A machine of 4 cores at load 1, with `memPercent` of its 16 GB used and 100 GB of disk free. */
function machineAt(memPercent = 50): MachineReads {
  const times = { user: 100, nice: 0, sys: 0, idle: 900, irq: 0 };
  return {
    cpus: () => [{ times }],
    loadavg: () => [1, 1, 1],
    cores: () => 4,
    totalmem: () => 16 * GB,
    freemem: () => ((100 - memPercent) / 100) * 16 * GB,
    meminfo: () => null,
    statfs: () => ({ bsize: 4096, blocks: (200 * GB) / 4096, bavail: (100 * GB) / 4096 }),
  };
}

/** Starts `omni runner` on the fixture: its exit code once stopped, and what it printed. */
function startRunner(
  f: ReturnType<typeof fixture>,
  app: ReturnType<typeof fakeApp>,
  { args = [], slots = 1, exec = fakeExec(), tokens = memoryTokens(), sleep, terminal = fakeTerminal(), env = {}, tickMs = 50, now, machine = machineAt() }: {
    args?: string[]; slots?: number; exec?: ReturnType<typeof fakeExec>; tokens?: ReturnType<typeof memoryTokens>; sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; terminal?: ReturnType<typeof fakeTerminal>;
    env?: Record<string, string>; tickMs?: number; now?: () => number; machine?: MachineReads;
  } = {},
) {
  const stop = new AbortController();
  running.push(stop);
  const stdout = out();
  const stderr = out();
  const done = main(['runner', '--name', 'box-1', '--repos', f.repos, '--slots', String(slots), ...args], {
    cwd: f.root,
    stdout: stdout.stream,
    stderr: stderr.stream,
    exec,
    env: { PATH: `${f.bin}:${String(process.env.PATH)}`, ...env },
    tokens,
    home: f.home,
    fetch: app.fetch,
    terminal: terminal.terminal,
    stop: stop.signal,
    tickMs,
    machine,
    // The tests run inside the kit's own clone: no job of theirs reads its tags.
    kit: null,
    ...(sleep ? { sleep } : {}),
    ...(now ? { now } : {}),
  });
  return { done, stop, stdout, stderr, terminal };
}

/** Waits until `check` holds, or fails after a few seconds. */
async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 8000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const lastStatus = (app: ReturnType<typeof fakeApp>) => app.updates().at(-1)?.status;
const ended = (app: ReturnType<typeof fakeApp>) => () => ['done', 'failed', 'cancelled'].includes(String(lastStatus(app)));

describe('omni runner', () => {
  it('registers, runs a claimed job in its worktree and tmux session, sends its log tail and its pull request, and cleans up after it', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 7, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);

    expect(app.calls[0]).toMatchObject({ method: 'POST', path: '/api/runners/register', body: { name: 'box-1', slots: 1, repos: ['acme/widgets'], githubApp: true } });
    expect(app.calls.find((call) => call.path === '/api/runners/next')).toBeDefined();
    const [session] = run.terminal.sessions;
    const worktree = join(f.home, 'wt', 'widgets-job-7');
    const log = join(f.home, 'logs', 'job-7.log');
    expect(session).toMatchObject({ name: 'job-7', cwd: worktree, env: { OMNI_SENT_BY: 'ada', OMNI_RUNNER: 'box-1' } });
    // The line reaches claude from a file, on its standard input: never on a command line.
    expect(session?.argv.join(' ')).not.toContain('1717');
    expect(session?.argv.slice(-6)).toEqual(['--line', join(f.home, 'logs', 'job-7.line'), '--log', log, '--exit', join(f.home, 'logs', 'job-7.exit')]);
    expect(readFileSync(log, 'utf8')).toContain('claude read: /omni:yolo 1717');

    const updates = app.updates();
    expect(updates[0]).toEqual({ status: 'running', logTail: '' });
    expect(updates.at(-1)).toMatchObject({ status: 'done', exitCode: 0, prUrl: 'https://github.com/acme/widgets/pull/42' });
    expect(updates.at(-1)?.logTail).toContain('claude read: /omni:yolo 1717');
    // PRD 1911: the worktree, its record and its unpushed branch are gone; the logs stay.
    expect(existsSync(worktree)).toBe(false);
    expect(git(f.checkout, 'branch', '--list', 'agent/job-*').trim()).toBe('');
    expect(git(f.checkout, 'worktree', 'list', '--porcelain').split('\n').filter((line) => line.startsWith('worktree '))).toHaveLength(1);
    expect(existsSync(log)).toBe(true);
    expect(run.stdout.text()).toContain('runner box-1 registered · 1 slot · acme/widgets');
    expect(run.stdout.text()).toContain('job 7 done · https://github.com/acme/widgets/pull/42');
    expect(run.stdout.text()).not.toContain('swept:');
  });

  it("keeps a job's branch once the job pushed it", async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 19, line: '/omni:yolo push', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-19'))).toBe(false);
    expect(git(f.checkout, 'branch', '--list', 'agent/job-19').trim()).toBe('agent/job-19');
  });

  it('sweeps once registered, then after each hour, keeping logs --keep-logs days by its clock', async () => {
    const f = fixture();
    const now = Date.parse('2026-10-14T12:00:00Z');
    mkdirSync(join(f.home, 'logs'));
    const logAged = (name: string, days: number): string => {
      const path = join(f.home, 'logs', name);
      writeFileSync(path, 'x'.repeat(2048));
      const at = (now - days * 24 * 60 * 60 * 1000) / 1000;
      utimesSync(path, at, at);
      return path;
    };
    const old = logAged('job-1.log', 40);
    const kept = logAged('job-2.log', 20);
    const runnerLog = logAged('runner.log', 400);
    const hours: number[] = [];
    const sleep = async (ms: number) => {
      if (ms === 60 * 60 * 1000) {
        hours.push(ms);
        if (hours.length === 1) logAged('job-3.log', 31);
        if (hours.length <= 2) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const app = fakeApp();
    const run = startRunner(f, app, { args: ['--keep-logs', '30'], sleep, now: () => now });
    await until(() => hours.length >= 3, 'two hours to pass');
    run.stop.abort();
    expect(await run.done).toBe(0);

    const swept = run.stdout.text().split('\n').filter((line) => line.startsWith('swept:'));
    expect(swept).toEqual(['swept: 0 worktrees, 0 branches, 1 log file · 2 KB freed', 'swept: 0 worktrees, 0 branches, 1 log file · 2 KB freed']);
    expect(run.stdout.text().indexOf('registered')).toBeLessThan(run.stdout.text().indexOf('swept:'));
    expect(existsSync(old)).toBe(false);
    expect(existsSync(join(f.home, 'logs', 'job-3.log'))).toBe(false);
    expect(existsSync(kept)).toBe(true);
    expect(existsSync(runnerLog)).toBe(true);
  });

  it('sweeps at start what a runner that died left: a stopped job\'s worktree and its branch', async () => {
    const f = fixture();
    const worktree = join(f.home, 'wt', 'widgets-job-5');
    git(f.checkout, 'worktree', 'add', '-q', '--no-track', '-b', 'agent/job-5', worktree, 'origin/main');
    const app = fakeApp();
    const run = startRunner(f, app);
    await until(() => run.stdout.text().includes('swept:'), 'the first sweep');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(run.stdout.text()).toMatch(/swept: 1 worktree, 1 branch, 0 log files · \d+ KB freed/);
    expect(existsSync(worktree)).toBe(false);
    expect(git(f.checkout, 'branch', '--list', 'agent/job-5').trim()).toBe('');
  });

  it('starts every job session so that claude waits for its background agents to end (bug 1912)', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 12, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: null }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    // `claude -p` stops a wave's agents 10 minutes after its last turn unless this reads 0.
    expect(run.terminal.sessions[0]?.env).toMatchObject({ CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0' });
  });

  it('sends the log tail every tick while the job runs', async () => {
    const f = fixture();
    // The job runs until four ticks were sent, one with its first line: a job of a fixed second fits
    // fewer ticks under load.
    const go = join(f.root, 'go');
    const line = `/omni:yolo hold-${go}`;
    const app = fakeApp({ jobs: [{ id: 8, line, repo: 'acme/widgets', sentBy: 'ada' }] });
    const ticks = () => app.updates().filter((update) => update.status === 'running');
    const tailed = () => ticks().some((update) => String(update.logTail).includes(`claude read: ${line}`));
    const run = startRunner(f, app);
    await until(() => ticks().length > 3 && tailed(), 'four ticks of the running job, one with its log tail');
    writeFileSync(go, '');
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(ticks().length).toBeGreaterThan(3);
    expect(tailed()).toBe(true);
  });

  it('reports a run that fails with its exit code', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 9, line: '/omni:yolo fail', repo: 'acme/widgets', sentBy: null }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', exitCode: 3 });
    expect(run.terminal.sessions[0]?.env).not.toHaveProperty('OMNI_SENT_BY');
  });

  describe('the live lines (PRD 1904)', () => {
    type Report = { status?: string; logTail?: unknown; from?: number; lines?: string[] };
    const reports = (app: ReturnType<typeof fakeApp>) => app.updates() as Report[];
    const carrying = (app: ReturnType<typeof fakeApp>) => reports(app).filter((report) => report.lines !== undefined);
    const logLines = (f: ReturnType<typeof fixture>, id: number) => readFileSync(join(f.home, 'logs', `job-${String(id)}.log`), 'utf8').split('\n').filter((line, index, all) => index < all.length - 1 || line !== '');
    /** A tick that comes once job `id` wrote its exit code, so every line it printed waits in its log at
     * the runner's first look: a tick on the clock could catch the log half written under load, and cut
     * the reports elsewhere. Every other wait is the clock's, cut short by the stop. */
    const tickOnceEnded = (f: ReturnType<typeof fixture>, id: number) => {
      const tickMs = 1500;
      const exit = join(f.home, 'logs', `job-${String(id)}.exit`);
      const sleep = async (ms: number, signal?: AbortSignal): Promise<void> => {
        if (ms === tickMs) await until(() => existsSync(exit), `job ${String(id)} to write its exit code`);
        else await delay(ms, undefined, { signal }).catch(() => undefined);
      };
      return { tickMs, sleep };
    };

    it("sends a running job's lines after its cursor with from, never one already accepted, each report with its log tail", async () => {
      const f = fixture();
      const app = fakeApp({ jobs: [{ id: 30, line: '/omni:yolo sleep-1', repo: 'acme/widgets', sentBy: 'ada' }] });
      const run = startRunner(f, app);
      await until(ended(app), 'the job to end');
      run.stop.abort();
      expect(await run.done).toBe(0);

      const sent = carrying(app);
      expect(sent.some((report) => report.status === 'running')).toBe(true);
      let next = 1;
      for (const report of sent) {
        expect(report.from).toBe(next);
        expect(report.lines?.length).toBeGreaterThan(0);
        next += report.lines?.length ?? 0;
      }
      expect(sent.flatMap((report) => report.lines)).toEqual(logLines(f, 30));
      expect(sent.flatMap((report) => report.lines)).toContain('claude read: /omni:yolo sleep-1');
      for (const report of reports(app).slice(1)) expect(typeof report.logTail).toBe('string');
    });

    it('follows a report that fails with one carrying the same lines, and no line is stored twice', async () => {
      const f = fixture();
      const app = fakeApp({ jobs: [{ id: 31, line: '/omni:yolo sleep-1', repo: 'acme/widgets', sentBy: 'ada' }], lost: 1 });
      const run = startRunner(f, app);
      await until(ended(app), 'the job to end');
      run.stop.abort();
      await run.done;

      const [failed, again] = carrying(app);
      expect(failed?.from).toBe(1);
      expect(again?.from).toBe(1);
      expect(again?.lines?.slice(0, failed?.lines?.length)).toEqual(failed?.lines);
      expect([...app.stored.keys()]).toEqual(logLines(f, 31).map((_, index) => index + 1));
      expect([...app.stored.values()]).toEqual(logLines(f, 31));
    });

    it('sends 4,500 waiting lines in three reports of at most 2,000 lines and 256 KB, the last with the final status', async () => {
      const f = fixture();
      const app = fakeApp({ jobs: [{ id: 32, line: '/omni:yolo lines-4500', repo: 'acme/widgets', sentBy: 'ada' }] });
      const run = startRunner(f, app, tickOnceEnded(f, 32));
      await until(ended(app), 'the job to end');
      run.stop.abort();
      await run.done;

      const sent = carrying(app);
      expect(sent).toHaveLength(3);
      expect(sent.map((report) => report.from)).toEqual([1, 2001, 4001]);
      for (const report of sent) {
        expect(report.lines?.length).toBeLessThanOrEqual(2000);
        expect(Buffer.byteLength(JSON.stringify(report.lines))).toBeLessThanOrEqual(256 * 1024);
        expect(typeof report.logTail).toBe('string');
      }
      expect(sent.map((report) => report.status)).toEqual(['running', 'running', 'done']);
      expect(reports(app).at(-1)).toBe(sent.at(-1));
      expect(sent.flatMap((report) => report.lines)).toEqual(logLines(f, 32));
      expect(logLines(f, 32)).toContain('line 4500');
    });

    it('flushes in finish() every line left, the last one unended included, before the final status', async () => {
      const f = fixture();
      writeFileSync(join(f.bin, 'claude'), '#!/bin/sh\ncat >/dev/null\nprintf "first\\nlast, no newline"\n');
      const app = fakeApp({ jobs: [{ id: 33, line: '/omni:yolo 1904', repo: 'acme/widgets', sentBy: 'ada' }] });
      const run = startRunner(f, app, tickOnceEnded(f, 33));
      await until(ended(app), 'the job to end');
      run.stop.abort();
      await run.done;

      expect(carrying(app).flatMap((report) => report.lines)).toEqual(['first', 'last, no newline']);
      expect(reports(app).at(-1)).toMatchObject({ status: 'done', from: 1 });
    });
  });

  describe('the Claude token (PRD 1894)', () => {
    const CLAUDE_TOKEN = 'fake-claude-oauth-token-runner-0123456789';

    it("hands CLAUDE_CODE_OAUTH_TOKEN to each job's session when the runner has it, and never prints it", async () => {
      const f = fixture();
      const app = fakeApp({ jobs: [{ id: 21, line: '/omni:yolo 1894', repo: 'acme/widgets', sentBy: 'ada' }] });
      const run = startRunner(f, app, { env: { CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN } });
      await until(ended(app), 'the job to end');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(run.terminal.sessions[0]?.env).toMatchObject({ CLAUDE_CODE_OAUTH_TOKEN: CLAUDE_TOKEN });
      expect(run.stdout.text()).toContain('job 21 done');
      expect(run.stdout.text()).not.toContain(CLAUDE_TOKEN);
      expect(run.stderr.text()).not.toContain(CLAUDE_TOKEN);
      expect(JSON.stringify(app.calls)).not.toContain(CLAUDE_TOKEN);
    });

    for (const [what, env] of [['unset', {}], ['blank', { CLAUDE_CODE_OAUTH_TOKEN: ' ' }]] as const) {
      it(`starts the session with no CLAUDE_CODE_OAUTH_TOKEN when it is ${what}`, async () => {
        const f = fixture();
        const app = fakeApp({ jobs: [{ id: 22, line: '/omni:yolo 1894', repo: 'acme/widgets', sentBy: null }] });
        const run = startRunner(f, app, { env });
        await until(ended(app), 'the job to end');
        run.stop.abort();
        expect(await run.done).toBe(0);
        // PRD 2175: the job's own three variables, beside the PATH and bug 1912's (and the App's, PRD 2573).
        const keys = Object.keys(run.terminal.sessions[0]?.env ?? {});
        expect(keys).toEqual(expect.arrayContaining(['PATH', 'OMNI_JOB', 'OMNI_RUNNER', 'OMNI_UNATTENDED', 'CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS']));
        expect(keys).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
      });
    }
  });

  it('refuses a line the app should never have sent, and starts nothing', async () => {
    const f = fixture();
    const app = fakeApp({
      jobs: [
        { id: 10, line: '/omni:brainstorm an idea', repo: 'acme/widgets', sentBy: 'ada' },
        { id: 11, line: '/omni:yolo 1; rm -rf ~', repo: 'acme/widgets', sentBy: 'ada' },
        { id: 12, line: '/omni:yolo 1', repo: 'acme/elsewhere', sentBy: 'ada' },
      ],
    });
    const run = startRunner(f, app);
    await until(() => app.updates().length === 3, 'three refusals');
    run.stop.abort();
    await run.done;
    expect(app.updates()).toEqual([
      { status: 'failed', reason: 'refused: /omni:brainstorm runs on a runner for a mission\'s PM only' },
      { status: 'failed', reason: 'refused: the arguments hold a character other than letters, digits, spaces and ._/:#-' },
      { status: 'failed', reason: 'acme/elsewhere is not held by this runner' },
    ]);
    expect(run.terminal.sessions).toEqual([]);
  });

  it('gives a job 8 hours when no --timeout is given', async () => {
    const HOUR = 3_600_000;
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 18, line: '/omni:yolo sleep-5', repo: 'acme/widgets', sentBy: 'ada' }] });
    let clock = 0;
    const run = startRunner(f, app, { now: () => clock });
    await until(() => lastStatus(app) === 'running', 'the job to run');
    clock = 8 * HOUR;
    const ticks = app.updates().length;
    await until(() => app.updates().length > ticks, 'the runner to look at the job once more');
    expect(lastStatus(app)).toBe('running');
    clock = 8 * HOUR + 1;
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', reason: 'timeout' });
  });

  it('kills a job past --timeout and reports it failed, reason timeout', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 13, line: '/omni:yolo sleep-5', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { args: ['--timeout', '1s'] });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', reason: 'timeout' });
    expect(run.terminal.stopped).toEqual(['job-13']);
  });

  it('kills a job whose cancel waits and reports it cancelled', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 14, line: '/omni:yolo sleep-5', repo: 'acme/widgets', sentBy: 'ada' }], cancel: true });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'cancelled' });
    expect(run.terminal.stopped).toEqual(['job-14']);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-14'))).toBe(false);
  });

  it('stops a job whose report the app answers 409, and keeps running', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 17, line: '/omni:yolo sleep-5', repo: 'acme/widgets', sentBy: 'ada' }], ended: true });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(run.terminal.stopped).toEqual(['job-17']);
    expect(run.stdout.text()).not.toContain('refused (409)');
  });

  it('fails a job whose session ends before it writes its exit code, at once, not after the timeout', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 18, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { terminal: fakeTerminal({ dies: true }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', reason: 'the job stopped before it wrote its exit code' });
  });

  it('ends a job whose session ends without an exit code after its hand-off on that hand-off, not failed (#2388)', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 19, line: '/omni:yolo 2370', repo: 'acme/widgets', sentBy: 'ada' }] });
    const says = 'What is next?\n09:36:39 /omni:yolo 2370\nSessionEnd hook [omni heartbeat --end] failed: Hook cancelled\n';
    const run = startRunner(f, app, { terminal: fakeTerminal({ says }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'done', outcome: 'held', exitCode: null, reason: 'the job stopped before it wrote its exit code' });
  });

  it('still fails a job whose session ends without an exit code and without a hand-off', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 20, line: '/omni:yolo 2370', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { terminal: fakeTerminal({ says: 'halfway through s2\n' }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', reason: 'the job stopped before it wrote its exit code' });
  });

  it('tries an unreachable app again after 5 s, doubling up to 60 s, while its jobs keep running', async () => {
    const f = fixture();
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      await new Promise((resolve) => setTimeout(resolve, 1));
    };
    const app = fakeApp({ unreachable: 7 });
    const run = startRunner(f, app, { sleep });
    await until(() => run.stdout.text().includes('registered'), 'the runner to register');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(waits.slice(0, 7)).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
    expect(run.stdout.text()).toContain('the app is unreachable');
  });

  it('keeps a running job going while its next call cannot reach the app', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 15, line: '/omni:yolo sleep-1', repo: 'acme/widgets', sentBy: 'ada' }] });
    const flaky = { ...app, fetch: async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      if (pathname === '/api/runners/next' && app.calls.some((call) => call.path === '/api/runners/next')) {
        app.calls.push({ method: 'GET', path: pathname, body: null });
        await new Promise((resolve) => setTimeout(resolve, 5));
        throw new TypeError('fetch failed');
      }
      return app.fetch(url, init);
    } };
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      await new Promise((resolve) => setTimeout(resolve, Math.min(ms, 50)));
    };
    const run = startRunner(f, flaky, { args: ['--slots', '2'], sleep });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'done' });
    expect(waits).toContain(5000);
  });

  it('stops on a refused sign-in with no sign-in (omni setup-token)', async () => {
    const f = fixture();
    const app = fakeApp({ status: 401 });
    const run = startRunner(f, app, { tokens: memoryTokens({ access_token: 'access-1' }) });
    expect(await run.done).toBe(1);
    expect(run.stdout.text().trim().split('\n').at(-1)).toBe('no sign-in (omni setup-token)');
  });

  it('stops at the next call once the routes are gone, refused (404)', async () => {
    const f = fixture();
    const app = fakeApp({ status: 404 });
    const run = startRunner(f, app);
    expect(await run.done).toBe(1);
    expect(run.stdout.text()).toContain('refused (404)');
  });

  it('refuses to register when claude is missing, or signed out', async () => {
    for (const [exec, line] of [
      [fakeExec({ claude: false }), 'omni runner: claude is not installed'],
      [fakeExec({ signedIn: false }), 'omni runner: claude is not signed in'],
    ] as const) {
      const f = fixture();
      const app = fakeApp();
      const run = startRunner(f, app, { exec });
      expect(await run.done).toBe(1);
      expect(run.stderr.text()).toContain(line);
      expect(app.calls).toEqual([]);
    }
  });

  describe('the accounts file (PRD 2537, s2)', () => {
    const accountsAt = (home: string, text: string): void => {
      mkdirSync(join(home, '.config', 'omni'), { recursive: true });
      writeFileSync(join(home, '.config', 'omni', 'accounts.yml'), text);
    };

    it('refuses to register on a malformed file, naming the account and the field', async () => {
      const f = fixture();
      accountsAt(f.home, 'accounts:\n  - id: one\n    instance: i\n    takes: [deploy]\n');
      const app = fakeApp();
      const run = startRunner(f, app);
      expect(await run.done).toBe(1);
      expect(run.stderr.text()).toBe('omni runner: accounts.yml: account one: takes holds "deploy", which is not a skill a runner runs\n');
      expect(app.calls).toEqual([]);
    });

    it('asks nothing of claude when every account runs through T3, and registers', async () => {
      const f = fixture();
      accountsAt(f.home, 'accounts:\n  - id: one\n    instance: i\n');
      const app = fakeApp();
      const run = startRunner(f, app, { exec: fakeExec({ claude: false }) });
      await until(() => app.calls.some((call) => call.path === '/api/runners/register'), 'the runner to register');
      run.stop.abort();
      expect(await run.done).toBe(0);
    });

    it('still wants claude installed when an account runs it directly, but not signed in', async () => {
      const f = fixture();
      accountsAt(f.home, 'accounts:\n  - id: one\n    agent: claude\n');
      const missing = startRunner(f, fakeApp(), { exec: fakeExec({ claude: false }) });
      expect(await missing.done).toBe(1);
      expect(missing.stderr.text()).toContain('claude is not installed');
      const app = fakeApp();
      const signedOut = startRunner(f, app, { exec: fakeExec({ signedIn: false }) });
      await until(() => app.calls.some((call) => call.path === '/api/runners/register'), 'the runner to register');
      signedOut.stop.abort();
      expect(await signedOut.done).toBe(0);
    });

    it('runs a job on the account the session names, with its secret as the token for that run only', async () => {
      const f = fixture();
      const secret = join(f.root, 'secret');
      writeFileSync(secret, 'sk-direct-secret\n');
      accountsAt(f.home, `accounts:\n  - id: keyed\n    agent: claude\n    model: m-1\n    secret: ${secret}\n`);
      const files = { line: join(f.root, 'job.line'), log: join(f.root, 'job.log'), exit: join(f.root, 'job.exit') };
      writeFileSync(files.line, '/omni:yolo 7\n');
      const bin = join(f.root, 'bin-keyed');
      mkdirSync(bin);
      writeFileSync(join(bin, 'claude'), '#!/bin/sh\ncat >/dev/null\necho "token=$CLAUDE_CODE_OAUTH_TOKEN args=$*"\n');
      chmodSync(join(bin, 'claude'), 0o755);
      const path = process.env.PATH;
      process.env.PATH = `${bin}:${String(path)}`;
      try {
        const code = await main(['runner', 'job', '--line', files.line, '--log', files.log, '--exit', files.exit, '--account', 'keyed'], {
          cwd: f.root, stdout: out().stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home,
        });
        expect(code).toBe(0);
      } finally {
        process.env.PATH = path;
      }
      expect(readFileSync(files.exit, 'utf8')).toBe('0\n');
      const log = readFileSync(files.log, 'utf8');
      expect(log).toContain('token=sk-direct-secret');
      expect(log).toContain('--model m-1');
      expect(process.env.CLAUDE_CODE_OAUTH_TOKEN).not.toBe('sk-direct-secret');
    });

    it('checks a bug fix that said pr-opened with the runner\'s omni bug, with an account named or not', async () => {
      const f = fixture();
      accountsAt(f.home, 'accounts:\n  - id: one\n    agent: claude\n');
      const files = { line: join(f.root, 'job.line'), log: join(f.root, 'job.log'), exit: join(f.root, 'job.exit') };
      writeFileSync(files.line, '/omni:bug-fix 41\n');
      const bin = join(f.root, 'bin-bug-check');
      mkdirSync(bin);
      const printed = [
        { type: 'system', subtype: 'init', session_id: 'c3a9e7f1-3449-4000-8000-000000000001', model: 'claude-opus-5-5' },
        { type: 'result', subtype: 'success', is_error: false, session_id: 'c3a9e7f1-3449-4000-8000-000000000001', num_turns: 1, total_cost_usd: 0.1, duration_ms: 1, result: 'Outcome: pr-opened' },
      ];
      writeFileSync(join(f.root, 'printed.jsonl'), `${printed.map((event) => JSON.stringify(event)).join('\n')}\n`);
      writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat >/dev/null\ncat "${join(f.root, 'printed.jsonl')}"\n`);
      chmodSync(join(bin, 'claude'), 0o755);
      const path = process.env.PATH;
      process.env.PATH = `${bin}:${String(path)}`;
      try {
        for (const account of [[], ['--account', 'one']]) {
          writeFileSync(files.log, '');
          const checked: number[] = [];
          const code = await main(['runner', 'job', '--line', files.line, '--log', files.log, '--exit', files.exit, ...account], {
            cwd: f.root, stdout: out().stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home,
            bugCheck: (issue: number) => { checked.push(issue); return Promise.resolve({ ok: false, lines: ['no ## Proof section'] }); },
          });
          expect(code).toBe(0);
          expect(checked).toEqual([41]);
          expect(readFileSync(files.log, 'utf8')).toContain('↻ omni bug 41 refuses the pull request: resumed once to finish its proof');
        }
      } finally {
        process.env.PATH = path;
      }
    });

    it('turns the job over to the next account of the file at the usage limit (PRD 2537, s3)', async () => {
      const f = fixture();
      writeFileSync(join(f.root, 'one'), 'token-one\n');
      writeFileSync(join(f.root, 'two'), 'token-two\n');
      accountsAt(f.home, `accounts:\n  - id: one\n    agent: claude\n    secret: ${join(f.root, 'one')}\n  - id: two\n    agent: claude\n    secret: ${join(f.root, 'two')}\n`);
      const files = { line: join(f.root, 'job.line'), log: join(f.root, 'job.log'), exit: join(f.root, 'job.exit') };
      writeFileSync(files.line, '/omni:yolo 7\n');
      const bin = join(f.root, 'bin-turnover');
      mkdirSync(bin);
      const limit = join(import.meta.dirname, '..', '..', 'lib', 'runner', 'fixtures', 'claude', 'limit.jsonl');
      writeFileSync(join(bin, 'claude'), `#!/bin/sh\ncat >/dev/null\nif [ "$CLAUDE_CODE_OAUTH_TOKEN" = token-one ]; then cat "${limit}"; exit 1; fi\necho "finished on $CLAUDE_CODE_OAUTH_TOKEN"\n`);
      chmodSync(join(bin, 'claude'), 0o755);
      const path = process.env.PATH;
      process.env.PATH = `${bin}:${String(path)}`;
      try {
        const code = await main(['runner', 'job', '--line', files.line, '--log', files.log, '--exit', files.exit, '--account', 'one'], {
          cwd: f.root, stdout: out().stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home,
        });
        expect(code).toBe(0);
      } finally {
        process.env.PATH = path;
      }
      const log = readFileSync(files.log, 'utf8');
      expect(log).toContain('account one reached its usage limit');
      expect(log).toContain('finished on token-two');
      const parts: unknown = JSON.parse(readFileSync(join(f.root, 'job.parts.json'), 'utf8'));
      expect(parts).toMatchObject({ parts: [{ account: 'one', ended: 'limit' }, { account: 'two', ended: 'done' }], reason: null });
      expect(readFileSync(join(f.home, '.config', 'omni', 'accounts-state.json'), 'utf8')).toContain('"one"');
    });

    it('refuses a job on an account the file does not hold', async () => {
      const f = fixture();
      const files = { line: join(f.root, 'job.line'), log: join(f.root, 'job.log'), exit: join(f.root, 'job.exit') };
      const stderr = out();
      const code = await main(['runner', 'job', '--line', files.line, '--log', files.log, '--exit', files.exit, '--account', 'ghost'], {
        cwd: f.root, stdout: out().stream, stderr: stderr.stream, exec: fakeExec(), env: {}, home: f.home,
      });
      expect(code).toBe(1);
      expect(stderr.text()).toBe('omni runner: account ghost cannot run a job here\n');
    });
  });

  it('on Ctrl-C stops taking jobs and waits for the running ones', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 16, line: '/omni:yolo sleep-1', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app);
    await until(() => run.terminal.sessions.length === 1, 'the job to start');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(lastStatus(app)).toBe('done');
    expect(run.stdout.text()).toContain('stopping: waiting for 1 running job');
    expect(run.stdout.text().trim().split('\n').at(-1)).toBe('runner box-1 stopped');
  });

  describe('the limits it pauses at (PRD 2102)', () => {
    const healthReports = (app: ReturnType<typeof fakeApp>) => app.calls.filter((call) => call.path === '/api/runners/r1/health').map((call) => call.body as Record<string, unknown>);
    const nexts = (app: ReturnType<typeof fakeApp>) => app.calls.filter((call) => call.path === '/api/runners/next');

    it('pauses at 85 % of memory, 10 GB of disk and 1.5 × the cores when no flag says otherwise, and reports them', async () => {
      const f = fixture();
      const app = fakeApp();
      const run = startRunner(f, app);
      await until(() => healthReports(app).length > 0 && nexts(app).length > 0, 'a health report and a next');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(healthReports(app)[0]).toMatchObject({ paused: null, limits: { maxMemory: 85, minDiskGb: 10, maxLoad: 1.5 } });
    });

    it('pauses at --max-memory, --min-disk and --max-load, opening no next, and reports why and at which limits', async () => {
      const f = fixture();
      const app = fakeApp();
      const run = startRunner(f, app, { args: ['--max-memory', '70', '--min-disk', '20', '--max-load', '1'], machine: machineAt(75) });
      await until(() => healthReports(app).length > 0, 'a health report');
      await delay(100);
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(healthReports(app)[0]).toMatchObject({ paused: 'memory 75%', limits: { maxMemory: 70, minDiskGb: 20, maxLoad: 1 } });
      expect(nexts(app)).toEqual([]);
      expect(run.stdout.text()).toContain('paused: memory 75%');
    });

    it('takes a decimal limit, and 100 % of memory or 0 GB of disk as no limit at all', async () => {
      const f = fixture();
      const app = fakeApp();
      const run = startRunner(f, app, { args: ['--max-memory', '100', '--min-disk', '0', '--max-load', '2.5'], machine: machineAt(99) });
      await until(() => nexts(app).length > 0, 'a next');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(healthReports(app)[0]).toMatchObject({ paused: null, limits: { maxMemory: 100, minDiskGb: 0, maxLoad: 2.5 } });
    });

    it('refuses a limit out of range in plain words, before it registers', async () => {
      for (const [args, words] of [
        [['--max-memory', '0'], '--max-memory is the share of memory used, in percent, the runner pauses above: a number from 1 to 100, got "0".'],
        [['--max-memory', '101'], '--max-memory is the share of memory used, in percent, the runner pauses above: a number from 1 to 100, got "101".'],
        [['--max-memory', '1e2'], 'a number from 1 to 100, got "1e2".'],
        [['--min-disk', '-1'], '--min-disk is the free disk, in GB, the runner pauses below: a number of 0 or more, got "-1".'],
        [['--min-disk', 'lots'], 'a number of 0 or more, got "lots".'],
        [['--max-load', '0'], '--max-load is the 1-minute load, in times the cores, the runner pauses above: a number above 0, got "0".'],
        [['--max-load', '-2'], 'a number above 0, got "-2".'],
      ] as const) {
        const err = out();
        const app = fakeApp();
        const code = await main(['runner', '--name', 'box-1', '--repos', '.', ...args], { stdout: out().stream, stderr: err.stream, env: {}, fetch: app.fetch });
        expect(code).toBe(2);
        expect(err.text()).toMatch(/^omni runner: /);
        expect(err.text()).toContain(words);
        expect(app.calls).toEqual([]);
      }
    });
  });

  it('refuses a bad --slots, --timeout, --name, --keep-logs or --keep-budget', async () => {
    for (const args of [['--slots', '9'], ['--slots', '0'], ['--timeout', '3d'], ['--name', 'a b'], ['--keep-logs', '0'], ['--keep-logs', 'x'], ['--keep-logs', '1.5'], ['--keep-budget', '-1'], ['--keep-budget', 'x'], ['--keep-budget', '5GB']]) {
      const err = out();
      const code = await main(['runner', '--name', 'box-1', '--repos', '.', ...args], { stdout: out().stream, stderr: err.stream, env: {} });
      expect(code).toBe(2);
      expect(err.text()).toMatch(/^omni runner: /);
    }
  });
});

describe('omni runner: a job\'s work not on origin is saved before its folder goes (PRD 2809, s2)', () => {
  const saveOf = (f: ReturnType<typeof fixture>, id: number): unknown => JSON.parse(readFileSync(join(f.home, 'wt', `widgets-job-${String(id)}.checkpoint.json`), 'utf8'));

  it("keeps a job's folder, its branch and its save when it left work origin lacks", async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 31, line: '/omni:yolo edit', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);
    const folder = join(f.home, 'wt', 'widgets-job-31');
    expect(readFileSync(join(folder, 'work.md'), 'utf8')).toBe('work\n');
    expect(saveOf(f, 31)).toMatchObject({ job: '31', repo: 'acme/widgets', runner: 'box-1', kind: 'local', lost: null, failed: null, branches: [{ branch: 'agent/job-31', files: 1, commits: 0 }] });
    expect(git(f.checkout, 'bundle', 'list-heads', `${folder}.checkpoint.bundle`)).toContain('refs/heads/omni-checkpoint/agent/job-31');
    expect(git(f.checkout, 'branch', '--list', '--format=%(refname:short)', 'agent/job-31').trim()).toBe('agent/job-31');
    expect(run.stdout.text()).toMatch(/job 31: kept its work not on origin until \d{4}-\d\d-\d\d \d\d:\d\d UTC: 1 branch, 1 file, 0 commits · \d+ KB/);
  });

  it('removes the folder as before, writing no save, when the job pushed all it did', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 32, line: '/omni:yolo push', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(existsSync(join(f.home, 'wt', 'widgets-job-32'))).toBe(false);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-32.checkpoint.json'))).toBe(false);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-32.checkpoint.bundle'))).toBe(false);
  });

  it('with --keep-budget 0 removes the save at once, its manifest saying what was lost', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 34, line: '/omni:yolo edit', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { args: ['--keep-budget', '0'] });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(existsSync(join(f.home, 'wt', 'widgets-job-34'))).toBe(false);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-34.checkpoint.bundle'))).toBe(false);
    expect(git(f.checkout, 'branch', '--list', 'agent/job-34').trim()).toBe('');
    expect(saveOf(f, 34)).toMatchObject({ lost: { why: 'over the keep budget of 0 KB' }, branches: [{ branch: 'agent/job-34', files: 1 }] });
    expect(run.stdout.text()).toContain('job 34: its kept save went over the keep budget of 0 KB: lost 1 branch, 1 file, 0 commits');
  });

  it("saves a stranded folder's work before the sweep removes anything, then keeps it, saved once", async () => {
    const f = fixture();
    const folder = join(f.home, 'wt', 'widgets-job-5');
    git(f.checkout, 'worktree', 'add', '-q', '--no-track', '-b', 'agent/job-5', folder, 'origin/main');
    writeFileSync(join(folder, 'left.md'), 'left behind\n');
    const hours: number[] = [];
    const sleep = async (ms: number) => {
      if (ms === 60 * 60 * 1000) {
        hours.push(ms);
        if (hours.length <= 1) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const app = fakeApp();
    const run = startRunner(f, app, { sleep });
    await until(() => hours.length >= 2, 'two sweeps');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(readFileSync(join(folder, 'left.md'), 'utf8')).toBe('left behind\n');
    expect(saveOf(f, 5)).toMatchObject({ job: '5', kind: 'local', branches: [{ branch: 'agent/job-5', files: 1 }] });
    expect(git(f.checkout, 'branch', '--list', '--format=%(refname:short)', 'agent/job-5').trim()).toBe('agent/job-5');
    expect(run.stdout.text().match(/job 5: kept its work not on origin/g)).toHaveLength(1);
    expect(run.stdout.text()).not.toContain('swept:');
  });
});

describe('omni runner: the code a job wrote (bug 3546)', () => {
  it('reports the code a job wrote, never exit code 1, when it looks at the exit file before the code is in it', async () => {
    for (const { id, code, status } of [{ id: 31, code: 3, status: 'failed' }, { id: 32, code: 0, status: 'done' }]) {
      const f = fixture();
      const app = fakeApp({ jobs: [{ id, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }] });
      const run = startRunner(f, app, { terminal: fakeTerminal({ exits: { code, emptyMs: 300 } }) });
      await until(ended(app), `job ${String(id)} to end`);
      run.stop.abort();
      await run.done;
      expect(app.updates().at(-1)).toMatchObject({ status, exitCode: code });
    }
  });

  it('reports the code a job wrote when the job ends between the runner\'s look at its exit file and its look at its session', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 33, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }] });
    let exit = '';
    // The job's exit file is there, still empty, at the runner's first look; the job writes its code and ends before
    // the runner asks whether its session is alive.
    const terminal: Terminal = {
      start(session) {
        exit = session.argv[session.argv.indexOf('--exit') + 1] ?? '';
        writeFileSync(exit, '');
      },
      stop() {},
      alive() {
        writeFileSync(exit, '3\n');
        return false;
      },
    };
    const run = startRunner(f, app, { terminal: { terminal, sessions: [], stopped: [] } });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', exitCode: 3, reason: 'exit code 3' });
  });
});

describe('omni runner: a dead job\'s claims (PRD 2175, s2)', () => {
  /** A worktree a runner that died left for job `id`, on its branch. */
  const strand = (f: ReturnType<typeof fixture>, id: string): void => {
    git(f.checkout, 'worktree', 'add', '-q', '--no-track', '-b', `agent/job-${id}`, join(f.home, 'wt', `widgets-job-${id}`), 'origin/main');
  };

  it('starts every job session with OMNI_JOB, OMNI_RUNNER and OMNI_UNATTENDED, a job with no sender too', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 21, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: null }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(run.terminal.sessions[0]?.env).toMatchObject({ OMNI_JOB: '21', OMNI_RUNNER: 'box-1', OMNI_UNATTENDED: '1' });
    expect(run.terminal.sessions[0]?.env).not.toHaveProperty('OMNI_SENT_BY');
  });

  it('releases the claims a failed job still holds, and its last report carries them', async () => {
    const f = fixture();
    const gh = fakeGh([{ number: 1908, comments: [claimedBy('22')] }, { number: 1909, comments: [claimedBy('other')] }]);
    const app = fakeApp({ jobs: [{ id: 22, line: '/omni:yolo fail', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { exec: fakeExec({ gh }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', exitCode: 3, released: [1908], releaseError: null });
    expect(gh.calls).toContain('pr list --repo acme/widgets --state open --label omni:in-progress --limit 100 --json number,labels');
    expect(gh.calls).toContain('pr edit 1908 --repo acme/widgets --remove-label omni:in-progress --add-label omni:released');
    expect(gh.calls.filter((call) => call.startsWith('pr edit'))).toHaveLength(1);
    expect(gh.calls.find((call) => call.startsWith('pr comment 1908'))).toContain('Released: runner job `22` on `box-1` ended (`exit code 3`)');
    expect(run.stdout.text()).toContain('job 22 released #1908');
  });

  it('releases on every ending: done, timeout and cancelled, each named in the alarm', async () => {
    const cases = [
      { id: 23, line: '/omni:yolo 1717', args: [], cancel: false, reason: 'done' },
      { id: 24, line: '/omni:yolo sleep-5', args: ['--timeout', '1s'], cancel: false, reason: 'timeout' },
      { id: 25, line: '/omni:yolo sleep-5', args: [], cancel: true, reason: 'cancelled' },
    ];
    for (const { id, line, args, cancel, reason } of cases) {
      const f = fixture();
      const gh = fakeGh([{ number: 40, comments: [claimedBy(String(id))] }]);
      const app = fakeApp({ jobs: [{ id, line, repo: 'acme/widgets', sentBy: 'ada' }], cancel });
      const run = startRunner(f, app, { args, exec: fakeExec({ gh }) });
      await until(ended(app), `job ${String(id)} to end`);
      run.stop.abort();
      await run.done;
      expect(app.updates().at(-1)).toMatchObject({ released: [40], releaseError: null });
      expect(gh.calls.find((call) => call.startsWith('pr comment 40'))).toContain(`ended (\`${reason}\`)`);
    }
  });

  it('reports a release that failed, and the job\'s status still reaches the app', async () => {
    const f = fixture();
    const refusing = {
      calls: [] as string[],
      handle: (): string => {
        throw Object.assign(new Error('Command failed: gh'), { stderr: 'HTTP 401: Bad credentials\n' });
      },
    };
    const app = fakeApp({ jobs: [{ id: 26, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }] });
    const run = startRunner(f, app, { exec: fakeExec({ gh: refusing }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    await run.done;
    expect(app.updates().at(-1)).toMatchObject({ status: 'done', released: [], releaseError: 'HTTP 401: Bad credentials' });
    expect(run.stdout.text()).toContain('job 26 could not release its claims: HTTP 401: Bad credentials');
  });

  it('sends the last report again without what it released to an app that refuses it, and keeps running', async () => {
    const f = fixture();
    const gh = fakeGh([{ number: 1908, comments: [claimedBy('27')] }]);
    const app = fakeApp({ jobs: [{ id: 27, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }], strict: true });
    const run = startRunner(f, app, { exec: fakeExec({ gh }) });
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);
    const last = app.updates().at(-1);
    expect(last).toMatchObject({ status: 'done', prUrl: 'https://github.com/acme/widgets/pull/42' });
    expect(last).not.toHaveProperty('released');
    expect(run.stdout.text()).not.toContain('refused (400)');
  });

  it('releases, at the first sweep, the claims of a job a runner that died left, and reports them as runner lost', async () => {
    const f = fixture();
    strand(f, 'old1');
    const gh = fakeGh([{ number: 1908, comments: [claimedBy('old1')] }]);
    const app = fakeApp();
    const run = startRunner(f, app, { exec: fakeExec({ gh }) });
    await until(() => app.calls.some((call) => call.path === '/api/runners/jobs/old1'), 'the lost job\'s report');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(app.calls.find((call) => call.path === '/api/runners/jobs/old1')?.body).toEqual({ status: 'failed', released: [1908], releaseError: null });
    expect(gh.calls.find((call) => call.startsWith('pr comment 1908'))).toContain('ended (`runner lost`)');
    expect(run.stdout.text()).toContain('job old1 released #1908');
  });

  it('sends nothing for a lost job that held no claim', async () => {
    const f = fixture();
    strand(f, 'old2');
    const app = fakeApp();
    const run = startRunner(f, app);
    await until(() => run.stdout.text().includes('swept:'), 'the first sweep');
    run.stop.abort();
    await run.done;
    expect(app.calls.filter((call) => call.path.startsWith('/api/runners/jobs/'))).toEqual([]);
  });

  it('prints one line when the app refuses a lost job\'s release report, and keeps running', async () => {
    const f = fixture();
    strand(f, 'old3');
    const app = fakeApp({ strict: true });
    const run = startRunner(f, app, { exec: fakeExec({ gh: fakeGh([{ number: 5, comments: [claimedBy('old3')] }]) }) });
    await until(() => run.stdout.text().includes('its release was not reported'), 'the refused report');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(run.stdout.text()).toContain('job old3: its release was not reported (refused (400))');
  });

  // A job that ran as an app is released as that app, or not at all (PRD 2433, s3): never as the machine's own login.
  describe('as the app the job ran as', () => {
    const TOKEN = ['ghs', 'fakeTokenOfTheJobBeingReleased0123456789'].join('_');
    const GRANT = { token: TOKEN, expiresAt: '2099-01-01T00:00:00Z', login: 'omni-acme[bot]', email: '42+omni-acme[bot]@users.noreply.github.com' };

    /** The token file a runner `runner` left for job `id`, its token expiring on `expiresAt`, last written `ageDays` days ago. */
    function leftToken(f: ReturnType<typeof fixture>, id: string, { expiresAt = GRANT.expiresAt, runner = 'box-1', ageDays = 0 } = {}): string {
      const file = githubTokenFile(f.home, id);
      if (file === null) throw new Error('no file');
      saveGithubToken(file, runner, { token: TOKEN, expiresAt });
      const written = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
      utimesSync(file, written, written);
      return file;
    }

    it('releases the claims of a job that ran as an app with its token, and the report names nobody else', async () => {
      const f = fixture();
      const gh = fakeGh([{ number: 1908, comments: [claimedBy('41')] }]);
      const app = fakeApp({ jobs: [{ id: 41, line: '/omni:yolo fail', repo: 'acme/widgets', sentByKey: 'deploy bot', github: GRANT }] });
      const run = startRunner(f, app, { exec: fakeExec({ gh }) });
      await until(ended(app), 'the job to end');
      run.stop.abort();
      await run.done;
      expect(app.updates().at(-1)).toMatchObject({ status: 'failed', exitCode: 3, released: [1908], releaseError: null });
      expect(gh.calls.filter((call) => call.startsWith('pr edit'))).toHaveLength(1);
      expect(gh.tokens.length).toBeGreaterThan(0);
      expect(new Set(gh.tokens)).toEqual(new Set([TOKEN]));
      expect(JSON.stringify(app.calls)).not.toContain(TOKEN);
      expect(run.stdout.text() + run.stderr.text()).not.toContain(TOKEN);
    });

    it('releases the claims of a job a runner that died left with the token it kept, then forgets the token', async () => {
      const f = fixture();
      strand(f, 'old4');
      const file = leftToken(f, 'old4');
      const gh = fakeGh([{ number: 1908, comments: [claimedBy('old4')] }]);
      const app = fakeApp();
      const run = startRunner(f, app, { exec: fakeExec({ gh }) });
      await until(() => app.calls.some((call) => call.path === '/api/runners/jobs/old4'), 'the lost job’s report');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(app.calls.find((call) => call.path === '/api/runners/jobs/old4')?.body).toEqual({ status: 'failed', released: [1908], releaseError: null });
      expect(new Set(gh.tokens)).toEqual(new Set([TOKEN]));
      expect(existsSync(file)).toBe(false);
      expect(JSON.stringify(app.calls) + run.stdout.text()).not.toContain(TOKEN);
    });

    it('releases nothing, and says why, for a job a runner left whose token expired and no fresh one comes: never as the machine', async () => {
      const f = fixture();
      strand(f, 'old5');
      const file = leftToken(f, 'old5', { expiresAt: '2020-01-01T00:00:00Z' });
      const gh = fakeGh([{ number: 1908, comments: [claimedBy('old5')] }]);
      const app = fakeApp({ fresh: [{ status: 409, error: 'This job ended more than 10 minutes ago.' }] });
      const run = startRunner(f, app, { exec: fakeExec({ gh }) });
      await until(() => app.calls.some((call) => call.path === '/api/runners/jobs/old5'), 'the lost job’s report');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(app.tokenRequests()).toEqual(['old5']);
      expect(app.calls.find((call) => call.path === '/api/runners/jobs/old5')?.body).toEqual({
        status: 'failed',
        released: [],
        releaseError: 'github app: its token expired and no fresh one came (This job ended more than 10 minutes ago.)',
      });
      expect(gh.calls).toEqual([]);
      expect(existsSync(file)).toBe(false);
    });

    it('does not release as the machine a job whose old token file the same sweep removes: it is known to have run as an app', async () => {
      const f = fixture();
      strand(f, 'old6');
      const file = leftToken(f, 'old6', { ageDays: 30 });
      const gh = fakeGh([{ number: 1908, comments: [claimedBy('old6')] }]);
      const app = fakeApp();
      const run = startRunner(f, app, { exec: fakeExec({ gh }) });
      await until(() => app.calls.some((call) => call.path === '/api/runners/jobs/old6'), 'the lost job’s report');
      run.stop.abort();
      expect(await run.done).toBe(0);
      expect(app.calls.find((call) => call.path === '/api/runners/jobs/old6')?.body).toEqual({
        status: 'failed',
        released: [],
        releaseError: 'github app: the job has no token kept on this machine',
      });
      expect(gh.calls).toEqual([]);
      expect(existsSync(file)).toBe(false);
    });
  });
});

describe('omni runner: the Omni plugin (PRD 2100, s4)', () => {
  const PINNED = '0.0.450';
  const jobsOn = (...ids: number[]) => ids.map((id) => ({ id, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada' }));
  /** The calls of `claude plugin` the runner makes at start: its sweep reads the plugin, updates it, reads it again. */
  const SWEEP_CALLS = ['plugin list --json', 'plugin marketplace update omni-loop', 'plugin update omni@omni-loop', 'plugin list --json'];
  const failure = (app: ReturnType<typeof fakeApp>) => app.updates().find((update) => update.status === 'failed')?.reason;
  const stop = async (run: ReturnType<typeof startRunner>) => {
    run.stop.abort();
    expect(await run.done).toBe(0);
  };

  it("brings an older plugin up to the job repository's omni before claude starts, once for two slots, and prints the change", async () => {
    const f = fixture({ pin: PINNED });
    // The update the sweep runs at start changes nothing, so the jobs find the plugin old; the next moves it.
    const plugin = fakePlugin({ version: '0.0.440', outcomes: ['nothing', PINNED] });
    const started: string[] = [];
    const base = fakeTerminal();
    const terminal = {
      ...base,
      terminal: {
        ...base.terminal,
        start(session: JobSession) {
          started.push(plugin.state.version);
          base.terminal.start(session);
        },
      },
    };
    const app = fakeApp({ jobs: jobsOn(1, 2) });
    const run = startRunner(f, app, { slots: 2, exec: fakeExec({ plugin }), terminal });
    await until(() => run.stdout.text().includes('job 1 done') && run.stdout.text().includes('job 2 done'), 'both jobs to end');
    await stop(run);

    expect(plugin.updates()).toBe(2);
    expect(started).toEqual([PINNED, PINNED]);
    expect(run.stdout.text().match(/omni plugin v0\.0\.440 → v0\.0\.450/g)).toHaveLength(1);
  });

  it('fails a job whose plugin is still older after the update, with the reason, before claude starts', async () => {
    const f = fixture({ pin: PINNED });
    const plugin = fakePlugin({ version: '0.0.440' });
    const app = fakeApp({ jobs: jobsOn(3) });
    const run = startRunner(f, app, { exec: fakeExec({ plugin }) });
    await until(ended(app), 'the job to end');
    await stop(run);

    const reason = "omni plugin v0.0.440 is older than acme/widgets's omni v0.0.450: claude plugin update failed: omni is up to date";
    expect(failure(app)).toBe(reason);
    expect(run.terminal.sessions).toEqual([]);
    expect(run.stdout.text()).toContain(`job 3 failed · ${reason}`);
    expect(existsSync(join(f.home, 'wt', 'widgets-job-3'))).toBe(false);
    expect(git(f.checkout, 'branch', '--list', 'agent/job-*').trim()).toBe('');
  });

  it('says the update failed, and fails the job with the line the update ended on', async () => {
    const f = fixture({ pin: PINNED });
    const plugin = fakePlugin({ version: '0.0.440', outcomes: ['fails', 'fails'] });
    const app = fakeApp({ jobs: jobsOn(4) });
    const run = startRunner(f, app, { exec: fakeExec({ plugin }) });
    await until(ended(app), 'the job to end');
    await stop(run);

    expect(failure(app)).toBe("omni plugin v0.0.440 is older than acme/widgets's omni v0.0.450: claude plugin update failed: could not reach the marketplace");
    expect(run.terminal.sessions).toEqual([]);
    expect(run.stdout.text().match(/^omni plugin update failed: could not reach the marketplace$/gm)).toHaveLength(2);
  });

  it('fails a job whose plugin is not installed with the line to install it, and updates nothing for it', async () => {
    const f = fixture({ pin: PINNED });
    const plugin = fakePlugin({ version: '0.0.440', installed: false });
    const app = fakeApp({ jobs: jobsOn(5) });
    const run = startRunner(f, app, { exec: fakeExec({ plugin }) });
    await until(ended(app), 'the job to end');
    await stop(run);

    expect(failure(app)).toBe('the omni plugin is not installed: claude plugin install omni@omni-loop');
    expect(run.terminal.sessions).toEqual([]);
    expect(plugin.updates()).toBe(1);
  });

  it.each(['0.0.450', '0.0.462'])('starts no update for a plugin at %s, as new as the pinned omni or newer', async (version) => {
    const f = fixture({ pin: PINNED });
    const plugin = fakePlugin({ version });
    const app = fakeApp({ jobs: jobsOn(6) });
    const run = startRunner(f, app, { exec: fakeExec({ plugin }) });
    await until(ended(app), 'the job to end');
    await stop(run);

    expect(lastStatus(app)).toBe('done');
    expect(plugin.calls).toEqual([...SWEEP_CALLS, 'plugin list --json']);
  });

  it('asks nothing of a repository that pins no omni', async () => {
    const f = fixture();
    const plugin = fakePlugin({ version: '0.0.1' });
    const app = fakeApp({ jobs: jobsOn(7) });
    const run = startRunner(f, app, { exec: fakeExec({ plugin }) });
    await until(ended(app), 'the job to end');
    await stop(run);

    expect(lastStatus(app)).toBe('done');
    expect(plugin.calls).toEqual(SWEEP_CALLS);
  });

  it('runs a job whose plugin list does not read, with its log starting on the line that says so', async () => {
    const f = fixture({ pin: PINNED });
    const app = fakeApp({ jobs: jobsOn(9) });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    await stop(run);

    expect(lastStatus(app)).toBe('done');
    const log = readFileSync(join(f.home, 'logs', 'job-9.log'), 'utf8').split('\n');
    expect(log[0]).toBe('omni plugin version not read: claude plugin list was unreadable');
    expect(log).toContain('claude read: /omni:yolo 1717');
  });

  it('updates the plugin at start and every hour, and prints a line only on a change or a failure', async () => {
    const f = fixture();
    const plugin = fakePlugin({ version: '0.0.440', outcomes: ['0.0.441', 'nothing', 'fails'] });
    const hours: number[] = [];
    const sleep = async (ms: number) => {
      if (ms === 60 * 60 * 1000) {
        hours.push(ms);
        if (hours.length <= 2) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    const run = startRunner(f, fakeApp(), { exec: fakeExec({ plugin }), sleep });
    await until(() => hours.length >= 3, 'two hours to pass');
    await stop(run);

    const lines = run.stdout.text().split('\n').filter((line) => line.startsWith('omni plugin'));
    expect(lines).toEqual(['omni plugin v0.0.440 → v0.0.441', 'omni plugin update failed: could not reach the marketplace']);
    expect(plugin.updates()).toBeGreaterThanOrEqual(3);
  });
});

describe('omni runner sender', () => {
  const sender = async (env: Record<string, string>) => {
    const stdout = out();
    const code = await main(['runner', 'sender'], { stdout: stdout.stream, stderr: out().stream, env });
    return { code, text: stdout.text() };
  };

  it("prints the line /omni:pr writes when the job's sender and runner are set, and nothing otherwise", async () => {
    expect(await sender({ OMNI_SENT_BY: 'ada', OMNI_RUNNER: 'box-1' })).toEqual({ code: 0, text: 'Sent from the Omni app by @ada on runner box-1\n' });
    expect(await sender({ OMNI_SENT_BY: 'ada' })).toEqual({ code: 0, text: '' });
    expect(await sender({})).toEqual({ code: 0, text: '' });
  });

  it('reads a login given with its @ once', () => {
    expect(senderLine({ sentBy: '@ada', runner: 'box-1' })).toBe('Sent from the Omni app by @ada on runner box-1');
    expect(senderLine({ sentBy: ' ', runner: 'box-1' })).toBeNull();
  });

  it("names the API key of a key's job, never the login that may come with it (PRD 2433)", async () => {
    const line = 'Sent through the Omni API by API key deploy bot on runner box-1\n';
    expect(await sender({ OMNI_SENT_BY_KEY: 'deploy bot', OMNI_RUNNER: 'box-1' })).toEqual({ code: 0, text: line });
    expect(await sender({ OMNI_SENT_BY: 'ada', OMNI_SENT_BY_KEY: 'deploy bot', OMNI_RUNNER: 'box-1' })).toEqual({ code: 0, text: line });
    expect(await sender({ OMNI_SENT_BY_KEY: 'deploy bot' })).toEqual({ code: 0, text: '' });
  });
});

/**
 * `omni runner github-token` (PRD 2433, s2): what the credential helper and the `gh` of a job running as a GitHub App
 * read the job's token through. The token is a fake one, in a token file of a temporary home.
 */
describe('omni runner github-token (PRD 2433, s2 and s3)', () => {
  const TOKEN = ['ghs', 'fakeTokenOfTheJobInTheCommandTests0123456789'].join('_');
  const FRESH = ['ghs', 'fakeFreshTokenOfTheJobInTheCommandTests98765'].join('_');
  const JOB = { OMNI_JOB: '7', OMNI_RUNNER: 'box-1' };
  const MIN = 60_000;
  const NOW = Date.parse('2026-10-22T12:00:00.000Z');
  const at = (ms: number): string => new Date(NOW + ms).toISOString();

  /** A home holding job 7's token, which expires `expiresIn` after `NOW`, and the Omni page the runner kept to ask for a fresh one. */
  function homeWithToken(runner = 'box-1', { expiresIn = 60 * MIN, page = ASK }: { expiresIn?: number; page?: string | null } = {}): string {
    const home = mkdtempSync(join(tmpdir(), 'omni-github-token-'));
    const file = githubTokenFile(home, '7');
    if (file === null) throw new Error('no file');
    saveGithubToken(file, runner, { token: TOKEN, expiresAt: at(expiresIn) }, page ?? undefined);
    return home;
  }

  /** `omni runner github-token` in a session of job 7, at `now` (a fixed `NOW` unless given), the app being `app` when one is. */
  const token = async (args: string[], env: Record<string, string>, home: string, extra: { app?: ReturnType<typeof fakeApp>; now?: () => number } = {}) => {
    const stdout = out();
    const stderr = out();
    const code = await main(['runner', 'github-token', ...args], {
      stdout: stdout.stream,
      stderr: stderr.stream,
      env,
      home,
      now: extra.now ?? (() => NOW),
      tokens: memoryTokens(),
      ...(extra.app === undefined ? {} : { fetch: extra.app.fetch }),
    });
    return { code, stdout: stdout.text(), stderr: stderr.text() };
  };

  it('prints the current token of the job the session runs, and nothing else', async () => {
    expect(await token([], JOB, homeWithToken())).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' });
  });

  it('answers git’s credential helper call: the app’s token as the password, nothing on store or erase', async () => {
    const home = homeWithToken();
    expect(await token(['--git', 'get'], JOB, home)).toEqual({ code: 0, stdout: `username=x-access-token\npassword=${TOKEN}\n`, stderr: '' });
    for (const action of [['--git', 'store'], ['--git', 'erase'], ['--git']]) expect(await token(action, JOB, home)).toEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('refuses in one line, with no token and exit 1: outside a runner job, with no runner, another runner’s, a job with no app', async () => {
    const home = homeWithToken('box-2');
    const refusals = [
      await token([], {}, home),
      await token([], { OMNI_JOB: '7' }, home),
      await token([], JOB, home),
      await token([], { OMNI_JOB: '8', OMNI_RUNNER: 'box-2' }, home),
      await token(['--git', 'get'], JOB, home),
    ];
    expect(refusals.map((refusal) => [refusal.code, refusal.stdout])).toEqual(Array(5).fill([1, '']));
    expect(refusals.map((refusal) => refusal.stderr)).toEqual([
      'omni runner: this session is not a runner job.\n',
      'omni runner: this runner job names no runner.\n',
      "omni runner: the token of job 7 is another runner's.\n",
      'omni runner: job 8 does not run as a GitHub App.\n',
      "omni runner: the token of job 7 is another runner's.\n",
    ]);
    expect(JSON.stringify(refusals)).not.toContain(TOKEN);
  });

  it('is a usage error, exit 2, with a stray argument', async () => {
    const result = await token(['stray'], JOB, homeWithToken());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('usage: omni runner github-token');
    expect(result.stdout).toBe('');
  });

  describe('a token with less than 5 minutes left (s3)', () => {
    it('is replaced by a fresh one the Omni page gives, which is kept beside it, and printed', async () => {
      const home = homeWithToken('box-1', { expiresIn: 4 * MIN });
      const app = fakeApp({ fresh: [{ token: FRESH, expiresAt: at(64 * MIN) }] });
      expect(await token([], JOB, home, { app })).toEqual({ code: 0, stdout: `${FRESH}\n`, stderr: '' });
      expect(app.tokenRequests()).toEqual(['7']);
      expect(app.calls.find((call) => call.path.endsWith('/github-token'))).toMatchObject({ method: 'POST', path: '/api/runners/jobs/7/github-token', body: null });
      const kept = githubTokenFile(home, '7');
      expect(JSON.parse(kept === null ? 'null' : readFileSync(kept, 'utf8'))).toEqual({
        runner: 'box-1',
        page: ASK,
        tokens: [{ token: TOKEN, expiresAt: at(4 * MIN) }, { token: FRESH, expiresAt: at(64 * MIN) }],
      });
      // Called again, it is the fresh token it prints, and the app is not asked.
      expect(await token([], JOB, home, { app })).toEqual({ code: 0, stdout: `${FRESH}\n`, stderr: '' });
      expect(app.tokenRequests()).toEqual(['7']);
    });

    it('answers git’s credential helper with the fresh token as well', async () => {
      const home = homeWithToken('box-1', { expiresIn: MIN });
      const app = fakeApp({ fresh: [{ token: FRESH, expiresAt: at(61 * MIN) }] });
      expect(await token(['--git', 'get'], JOB, home, { app })).toEqual({ code: 0, stdout: `username=x-access-token\npassword=${FRESH}\n`, stderr: '' });
      // Git's store and erase ask nothing of the app.
      expect(await token(['--git', 'store'], JOB, home, { app })).toEqual({ code: 0, stdout: '', stderr: '' });
      expect(app.tokenRequests()).toEqual(['7']);
    });

    it('asks nothing while it has 5 minutes left', async () => {
      const app = fakeApp({ fresh: [{ token: FRESH, expiresAt: at(65 * MIN) }] });
      expect(await token([], JOB, homeWithToken('box-1', { expiresIn: 5 * MIN }), { app })).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' });
      expect(app.tokenRequests()).toEqual([]);
    });

    it('prints the token it still has when the app refuses, and waits a minute before asking again: the one wait is shared', async () => {
      const home = homeWithToken('box-1', { expiresIn: 4 * MIN });
      const app = fakeApp({ fresh: [{ status: 409, error: 'This job ended more than 10 minutes ago.' }, { token: FRESH, expiresAt: at(64 * MIN) }] });
      let now = NOW;
      const call = () => token([], JOB, home, { app, now: () => now });
      expect(await call()).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' });
      now = NOW + MIN - 1;
      expect(await call()).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' });
      expect(app.tokenRequests()).toEqual(['7']);
      now = NOW + MIN;
      expect(await call()).toEqual({ code: 0, stdout: `${FRESH}\n`, stderr: '' });
      expect(app.tokenRequests()).toEqual(['7', '7']);
    });

    it('refuses in one line, github app: <why>, once it expired and no fresh one came, with no token in it', async () => {
      const home = homeWithToken('box-1', { expiresIn: 2 * MIN });
      const app = fakeApp({ fresh: [{ status: 409, error: `This job ended more than 10 minutes ago, for ${TOKEN}.` }] });
      const result = await token([], JOB, home, { app, now: () => NOW + 2 * MIN });
      expect(result).toEqual({
        code: 1,
        stdout: '',
        stderr: 'omni runner: github app: its token expired and no fresh one came (This job ended more than 10 minutes ago, for ***.)\n',
      });
      const credential = await token(['--git', 'get'], JOB, home, { app, now: () => NOW + 2 * MIN });
      expect(credential.code).toBe(1);
      expect(credential.stdout).toBe('');
      expect(JSON.stringify([result, credential])).not.toContain(TOKEN);
    });

    it('refuses the same way when the file names no Omni page to ask, once the token expired', async () => {
      const home = homeWithToken('box-1', { expiresIn: MIN, page: null });
      const app = fakeApp({ fresh: [{ token: FRESH, expiresAt: at(61 * MIN) }] });
      expect(await token([], JOB, home, { app })).toEqual({ code: 0, stdout: `${TOKEN}\n`, stderr: '' });
      expect(await token([], JOB, home, { app, now: () => NOW + 2 * MIN })).toEqual({
        code: 1,
        stdout: '',
        stderr: 'omni runner: github app: its token expired and no fresh one came (this job names no Omni page to ask)\n',
      });
      expect(app.tokenRequests()).toEqual([]);
    });

    it('asks nothing of another runner’s job, and answers no token for it', async () => {
      const home = homeWithToken('box-2', { expiresIn: MIN });
      const app = fakeApp({ fresh: [{ token: FRESH, expiresAt: at(61 * MIN) }] });
      expect(await token([], JOB, home, { app })).toEqual({ code: 1, stdout: '', stderr: "omni runner: the token of job 7 is another runner's.\n" });
      expect(app.tokenRequests()).toEqual([]);
    });
  });
});

/**
 * A job the app hands over with a GitHub App grant (PRD 2433, s2), end to end on fakes: the real `omni runner job`,
 * a fake `gh`, the real `git` and a fake token. Run from the session's own environment, git's credential helper,
 * the `gh` first on its PATH and its identity all answer as the app, through `omni runner github-token`.
 */
describe('omni runner: a job that runs as a GitHub App (PRD 2433, s2)', () => {
  const TOKEN = ['ghs', 'fakeTokenOfTheJobRunningAsTheApp0123456789'].join('_');
  // Far from expiring: the runner and the session run on the real clock here, and a token with less than 5
  // minutes left is refreshed (s3), which the tests of the refresh itself own.
  const GRANT = { token: TOKEN, expiresAt: '2099-01-01T00:00:00Z', login: 'omni-acme[bot]', email: '42+omni-acme[bot]@users.noreply.github.com' };

  it('answers as the app from inside the session: git credentials, gh, the commit identity, the HTTPS remotes', async () => {
    const f = fixture();
    writeFileSync(join(f.bin, 'gh'), '#!/bin/sh\necho "real gh | GH_TOKEN=$GH_TOKEN | $*"\n');
    chmodSync(join(f.bin, 'gh'), 0o755);
    const app = fakeApp({ jobs: [{ id: 31, line: '/omni:yolo sleep-4', repo: 'acme/widgets', sentBy: null, sentByKey: 'deploy bot', github: GRANT }] });
    const run = startRunner(f, app);
    await until(() => run.terminal.sessions.length > 0, 'the session to start');
    const session = run.terminal.sessions[0];
    // The session's own variables, on a home with no git configuration of its own, and no prompt to fall back on.
    const env = { ...process.env, ...session?.env, HOME: f.home, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' };
    const sh = (file: string, args: string[], input?: string): string => execFileSync(file, args, { env, encoding: 'utf8', ...(input === undefined ? {} : { input }) });
    expect(sh('gh', ['issue', 'list'])).toBe(`real gh | GH_TOKEN=${TOKEN} | issue list\n`);
    expect(sh('gh', ['auth', 'token'])).toBe(`${TOKEN}\n`);
    const credential = sh('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n');
    expect(credential).toContain('username=x-access-token\n');
    expect(credential).toContain(`password=${TOKEN}\n`);
    expect(sh('git', ['var', 'GIT_AUTHOR_IDENT'])).toMatch(/^omni-acme\[bot\] <42\+omni-acme\[bot\]@users\.noreply\.github\.com> /);
    expect(sh('git', ['var', 'GIT_COMMITTER_IDENT'])).toMatch(/^omni-acme\[bot\] <42\+omni-acme\[bot\]@users\.noreply\.github\.com> /);
    expect(sh('git', ['config', '--get-all', 'url.https://github.com/.insteadOf']).split('\n').filter(Boolean)).toEqual(['git@github.com:', 'ssh://git@github.com/']);
    // The job names its key, and only its key.
    expect(session?.env).toMatchObject({ OMNI_SENT_BY_KEY: 'deploy bot', OMNI_GITHUB_APP: 'omni-acme[bot]' });
    expect(session?.env).not.toHaveProperty('OMNI_SENT_BY');
    expect(JSON.stringify(session)).not.toContain(TOKEN);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);
    // Once the job is reported, its token is forgotten, and nothing the runner said or sent held it.
    const kept = githubTokenFile(f.home, '31');
    expect(kept !== null && existsSync(kept)).toBe(false);
    expect(JSON.stringify(app.calls)).not.toContain(TOKEN);
    expect(run.stdout.text() + run.stderr.text()).not.toContain(TOKEN);
  });

  it('ends a job that carries no app failed before its session starts (PRD 2573)', async () => {
    const f = fixture();
    const app = fakeApp({ jobs: [{ id: 32, line: '/omni:yolo 1717', repo: 'acme/widgets', sentBy: 'ada', github: null }] });
    const run = startRunner(f, app);
    await until(ended(app), 'the job to end');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(run.terminal.sessions).toEqual([]);
    expect(app.updates().at(-1)).toMatchObject({ status: 'failed', reason: 'github app: the job came without its App' });
  });
});

/**
 * `omni runner ask` and `omni runner answers` (PRD 2255, s2): run in a job's session, on the `acme/widgets`
 * checkout whose config names the Omni page, against a stubbed app that answers the job's questions route.
 */
describe('omni runner ask and omni runner answers (PRD 2255, s2)', () => {
  const QUESTIONS = {
    questions: [
      {
        question: 'How should the planning query treat an assignment the user may not see?',
        header: 'Planning',
        options: [
          { label: 'Make project nullable', description: 'The column accepts no project and the query reads it.' },
          { label: 'Filter it out', description: 'The query skips the assignments the user may not see.' },
          { label: 'Design it first', description: 'Stop here and brainstorm the behaviour' },
        ],
        multiSelect: false,
      },
    ],
  };
  const LEAD = 'The planning query fails for 31 tenants, and the fix is a choice a person has to make.';
  // The app's row (apps/galaxy/src/runners/runners.contract.ts, JobQuestionsSchema): each question's text to its answer.
  const ANSWERS = { 'How should the planning query treat an assignment the user may not see?': 'Filter it out' };
  const ROW = { job: 'job-7', issue: 314, lead: LEAD, questions: QUESTIONS.questions, state: 'answered', answers: ANSWERS, byLogin: 'ada' };

  /** The stubbed app: every call is recorded, and `reply` answers the questions route. */
  function app(reply: (call: Call) => Response | Promise<Response> = () => new Response('{}', { status: 200 })) {
    const calls: (Call & { authorization: string | null })[] = [];
    const fetch = async (url: string, init: RequestInit): Promise<Response> => {
      const headers = new Headers(init.headers);
      const call = { method: init.method ?? 'GET', path: new URL(url).pathname, body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : null };
      calls.push({ ...call, authorization: headers.get('authorization') });
      return reply(call);
    };
    return { calls, fetch };
  }
  const refusal = (code: number, words?: string) => () => new Response(words === undefined ? null : JSON.stringify({ error: words }), { status: code });

  /** `omni runner <args>` in the checkout, as a job's session runs it: the pauses between its tries are recorded, never slept. */
  async function run(f: ReturnType<typeof fixture>, args: string[], { stub = app(), env = { OMNI_JOB: 'job-7' } }: { stub?: ReturnType<typeof app>; env?: Record<string, string> } = {}) {
    const stdout = out();
    const stderr = out();
    const pauses: number[] = [];
    const code = await main(['runner', ...args], {
      cwd: f.checkout,
      stdout: stdout.stream,
      stderr: stderr.stream,
      env: { PATH: String(process.env.PATH), ...env },
      tokens: memoryTokens(),
      home: f.home,
      fetch: stub.fetch,
      sleep: (ms: number) => {
        pauses.push(ms);
        return Promise.resolve();
      },
    });
    return { code, out: stdout.text(), err: stderr.text(), calls: stub.calls, pauses };
  }

  /** The checkout, with the questions file and the lead file the skill writes in its scratch folder. */
  function asking(questions: unknown = QUESTIONS, lead = `${LEAD}\n`) {
    const f = fixture();
    writeFileSync(join(f.root, 'questions.json'), typeof questions === 'string' ? questions : JSON.stringify(questions));
    writeFileSync(join(f.root, 'lead.txt'), lead);
    const ask = (...more: string[]) => ['ask', '--file', join(f.root, 'questions.json'), '--issue', '314', '--lead', join(f.root, 'lead.txt'), ...more];
    return { f, ask };
  }

  describe('ask', () => {
    it("posts the issue, the lead and the questions on the job's route with the runner's sign-in, exits 0, and prints the line the comment ends on", async () => {
      const { f, ask } = asking();
      const result = await run(f, ask());
      expect(result).toMatchObject({ code: 0, err: '', out: 'Waiting for an answer on Omni: https://omni.test/app/runners?answer=job-7\n' });
      expect(result.calls).toEqual([{ method: 'POST', path: '/api/runners/jobs/job-7/questions', authorization: 'Bearer access-1', body: { issue: 314, lead: LEAD, questions: QUESTIONS.questions } }]);
    });

    it('reads its files from the folder it runs in when they are named relative to it', async () => {
      const { f } = asking();
      const result = await run(f, ['ask', '--file', '../../questions.json', '--issue', '314', '--lead', '../../lead.txt']);
      expect(result).toMatchObject({ code: 0, err: '' });
      expect(result.calls).toHaveLength(1);
    });

    it('refuses more than 4 questions, naming the field, and sends nothing', async () => {
      const five = { questions: Array.from({ length: 5 }, () => QUESTIONS.questions[0]) };
      const { f, ask } = asking(five);
      const result = await run(f, ask());
      expect(result).toMatchObject({ code: 1, out: '', calls: [] });
      expect(result.err).toBe(`omni runner: ${join(f.root, 'questions.json')} does not read: questions: at most 4 questions, got 5.\n`);
    });

    it('refuses an option with no label, naming the field as omni ask does, and sends nothing', async () => {
      const [first] = QUESTIONS.questions;
      const unlabelled = { questions: [{ ...first, options: [{ label: 'Filter it out', description: 'x' }, { label: '', description: 'y' }] }] };
      const { f, ask } = asking(unlabelled);
      const result = await run(f, ask());
      expect(result).toMatchObject({ code: 1, out: '', calls: [] });
      expect(result.err).toContain('does not read: questions.0.options.1.label:');
    });

    it('refuses a file that is not JSON, one that is not there, and an empty lead, each in one line', async () => {
      const notJson = asking('not json');
      expect(await run(notJson.f, notJson.ask())).toMatchObject({ code: 1, err: `omni runner: ${join(notJson.f.root, 'questions.json')} does not read: (file): not JSON.\n`, calls: [] });
      const missing = asking();
      const gone = await run(missing.f, ['ask', '--file', join(missing.f.root, 'none.json'), '--issue', '314', '--lead', join(missing.f.root, 'lead.txt')]);
      expect(gone).toMatchObject({ code: 1, calls: [] });
      expect(gone.err).toBe(`omni runner: cannot read ${join(missing.f.root, 'none.json')}.\n`);
      const blank = asking(QUESTIONS, '  \n');
      const empty = await run(blank.f, blank.ask());
      expect(empty).toMatchObject({ code: 1, calls: [] });
      expect(empty.err).toBe(`omni runner: ${join(blank.f.root, 'lead.txt')} is empty: the lead says why the fix stopped.\n`);
    });

    it('refuses to ask outside a runner job, with no OMNI_JOB, and sends nothing', async () => {
      const { f, ask } = asking();
      for (const env of [{}, { OMNI_JOB: '  ' }]) {
        expect(await run(f, ask(), { env })).toEqual({ code: 1, out: '', err: 'omni runner: no job to ask on: OMNI_JOB is not set, this is not a runner job.\n', calls: [], pauses: [] });
      }
    });

    it("exits 1 with the app's words on a 409, on a 404, and with `refused (<status>)` from an app that has none", async () => {
      const { f, ask } = asking();
      const conflict = await run(f, ask(), { stub: app(refusal(409, 'This job already asked.')) });
      expect(conflict).toMatchObject({ code: 1, out: '', err: 'omni runner: This job already asked.\n' });
      const notFound = await run(f, ask(), { stub: app(refusal(404, 'No such job.')) });
      expect(notFound).toMatchObject({ code: 1, out: '', err: 'omni runner: No such job.\n' });
      const old = await run(f, ask(), { stub: app(refusal(404)) });
      expect(old).toMatchObject({ code: 1, out: '', err: 'omni runner: refused (404)\n' });
    });

    it('exits 1 in one line when the app is down, after trying twice more, 1 s then 2 s later (bug #3626)', async () => {
      const { f, ask } = asking();
      const result = await run(f, ask(), { stub: app(refusal(503, 'down')) });
      expect(result).toMatchObject({ code: 1, out: '', err: 'omni runner: POST /api/runners/jobs/job-7/questions: 503\n', pauses: [1000, 2000] });
      expect(result.calls).toHaveLength(3);
    });

    it('is a usage error, exit 2, without its three flags, with a bad issue number, or with a stray argument', async () => {
      const { f, ask } = asking();
      for (const args of [['ask'], ['ask', '--file', 'q.json', '--issue', '314'], [...ask(), 'extra'], ask().map((arg) => (arg === '314' ? 'three' : arg))]) {
        const result = await run(f, args);
        expect(result, args.join(' ')).toMatchObject({ code: 2, out: '', calls: [] });
        expect(result.err).toMatch(/^(usage: )?omni runner/);
      }
      expect((await run(f, ['ask'])).err).toBe('usage: omni runner ask --file <file> --issue <n> --lead <file>\n');
    });
  });

  describe('answers', () => {
    it("prints the job's questions and their answers as the app holds them, and exits 0", async () => {
      const stub = app(() => new Response(JSON.stringify(ROW), { status: 200 }));
      const result = await run(asking().f, ['answers', 'job-7'], { stub });
      expect(result).toMatchObject({ code: 0, err: '' });
      expect(JSON.parse(result.out)).toEqual(ROW);
      expect(result.out.trim().split('\n')).toHaveLength(1);
      expect(result.calls).toEqual([{ method: 'GET', path: '/api/runners/jobs/job-7/questions', authorization: 'Bearer access-1', body: null }]);
    });

    it('exits 1 with one line when the job has no row, with the app\'s words or without', async () => {
      const { f } = asking();
      const words = await run(f, ['answers', 'job-7'], { stub: app(refusal(404, 'No questions on this job.')) });
      expect(words).toMatchObject({ code: 1, out: '', err: 'omni runner: No questions on this job.\n' });
      const none = await run(f, ['answers', 'job-7'], { stub: app(refusal(404)) });
      expect(none).toMatchObject({ code: 1, out: '', err: 'omni runner: no questions found for job job-7.\n' });
    });

    it('exits 1 with one line when the app answers something that is no row of questions', async () => {
      const result = await run(asking().f, ['answers', 'job-7'], { stub: app() });
      expect(result).toMatchObject({ code: 1, out: '', err: 'omni runner: refused (the app answered no questions)\n' });
    });

    it('is a usage error, exit 2, without a job or with two', async () => {
      const { f } = asking();
      for (const args of [['answers'], ['answers', 'job-7', 'job-8'], ['answers', 'job-7', '--file', 'x']]) {
        const result = await run(f, args);
        expect(result, args.join(' ')).toMatchObject({ code: 2, out: '', calls: [] });
        expect(result.err).toMatch(/^(usage: )?omni runner/);
      }
      expect((await run(f, ['answers'])).err).toBe('usage: omni runner answers <job>\n');
    });
  });

  // `omni runner ci <job>` (PRD 3480): what a parked bug fix waits on, read back by the run that continues it.
  describe('ci', () => {
    const PARK = {
      job: 'job-7',
      ciWait: { repo: 'acme/widgets', pr: 42, wait: 'red', reproduction: '1a2b3c4', fix: null, test: 'parses an empty basket', attempt: 0 },
      parkedAt: '2027-01-30T10:00:00.000Z',
      minutes: 14,
    };

    it("prints the job's park and the minutes since it as one line of JSON, and exits 0", async () => {
      const stub = app(() => new Response(JSON.stringify(PARK), { status: 200 }));
      const result = await run(fixture(), ['ci', 'job-7'], { stub });
      expect(result).toMatchObject({ code: 0, err: '' });
      expect(JSON.parse(result.out)).toEqual(PARK);
      expect(result.out.trim().split('\n')).toHaveLength(1);
      expect(result.calls).toEqual([{ method: 'GET', path: '/api/runners/jobs/job-7/ci-wait', authorization: 'Bearer access-1', body: null }]);
    });

    it('exits 1 with one line when the job did not park, with the app\'s words or without', async () => {
      const f = fixture();
      const words = await run(f, ['ci', 'job-7'], { stub: app(refusal(404, 'This job did not park for CI.')) });
      expect(words).toMatchObject({ code: 1, out: '', err: 'omni runner: This job did not park for CI.\n' });
      const none = await run(f, ['ci', 'job-7'], { stub: app(refusal(404)) });
      expect(none).toMatchObject({ code: 1, out: '', err: 'omni runner: no park found for job job-7.\n' });
    });

    it('exits 1 with one line when the app answers something that is no park', async () => {
      const result = await run(fixture(), ['ci', 'job-7'], { stub: app() });
      expect(result).toMatchObject({ code: 1, out: '', err: 'omni runner: refused (the app answered no park)\n' });
    });

    // Bug #3626: one call that timed out, or a 5xx, stopped the continuation of a parked bug fix on stop rule 6.
    it('reads the park once a timed-out call and a 502 pass, and exits 0', async () => {
      let tries = 0;
      const stub = app(() => {
        tries += 1;
        if (tries === 1) throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
        return tries === 2 ? new Response(null, { status: 502 }) : new Response(JSON.stringify(PARK), { status: 200 });
      });
      const result = await run(fixture(), ['ci', 'job-7'], { stub });
      expect(result).toMatchObject({ code: 0, err: '', pauses: [1000, 2000] });
      expect(JSON.parse(result.out)).toEqual(PARK);
      expect(result.calls).toHaveLength(3);
    });

    it('gives up in one line naming the call and that it timed out, never `unreachable`', async () => {
      const stub = app(() => {
        throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
      });
      const result = await run(fixture(), ['ci', 'job-7'], { stub });
      expect(result).toMatchObject({ code: 1, out: '', err: 'omni runner: GET /api/runners/jobs/job-7/ci-wait: timed out\n' });
      expect(result.calls).toHaveLength(3);
    });

    it('is a usage error, exit 2, without a job or with two', async () => {
      const f = fixture();
      for (const args of [['ci'], ['ci', 'job-7', 'job-8'], ['ci', 'job-7', '--file', 'x']]) {
        const result = await run(f, args);
        expect(result, args.join(' ')).toMatchObject({ code: 2, out: '', calls: [] });
        expect(result.err).toMatch(/^(usage: )?omni runner/);
      }
      expect((await run(f, ['ci'])).err).toBe('usage: omni runner ci <job>\n');
    });
  });
});

/**
 * `omni runner log <job>` (bug #3330): what `/omni:repair` reads of the job it repairs, from any runner of the workspace, through the
 * app's lines route with the runner's sign-in: the job's status, its reason, its line and its log's last lines, every secret masked.
 */
describe('omni runner log (bug #3330)', () => {
  // A token-shaped fake, built at runtime so no token-shaped text is committed.
  const FAKE_TOKEN = ['ghp', 'abcdefghijklmnopqrstuvwxyz12'].join('_');
  const LINE = '/omni:ultra-yolo omni-loop-29 --base-of demo-org/widgets=mission/12-faster-quotes';
  const page = (lines: string[], from: number, more: boolean, over: Record<string, unknown> = {}) =>
    ({ status: 'failed', reason: 'runner lost', line: LINE, lines: lines.map((text, k) => ({ seq: from + k, text, at: '2026-11-26T09:00:00Z' })), more, first: 1, logTail: null, ...over });

  async function log(pages: unknown[], args = ['log', 'job-7']) {
    const f = fixture();
    const calls: string[] = [];
    const fetch = (url: string): Promise<Response> => {
      const at = new URL(url);
      calls.push(`${at.pathname}${at.search}`);
      return Promise.resolve(new Response(JSON.stringify(pages.shift() ?? page([], 1, false)), { status: 200 }));
    };
    const stdout = out();
    const stderr = out();
    const code = await main(['runner', ...args], { cwd: f.checkout, stdout: stdout.stream, stderr: stderr.stream, env: { PATH: String(process.env.PATH) }, tokens: memoryTokens(), home: f.home, fetch });
    return { code, out: stdout.text(), err: stderr.text(), calls };
  }

  it("prints the job's status, reason, line and its log's last lines, read page by page, and exits 0", async () => {
    const result = await log([page(['one', 'two'], 1, true), page(['three', `token ${FAKE_TOKEN}`], 3, false)]);
    expect(result).toMatchObject({ code: 0, err: '' });
    expect(result.calls).toEqual(['/api/runners/jobs/job-7/lines?after=0', '/api/runners/jobs/job-7/lines?after=2']);
    expect(result.out).toBe(`job job-7: failed, runner lost\nline: ${LINE}\nlog (last 4 lines):\none\ntwo\nthree\ntoken [masked]\n`);
  });

  it('prints the tail the job kept when it holds no line, and says none was kept when it holds neither', async () => {
    const tail = await log([page([], 1, false, { status: 'done', reason: null, logTail: 'a\nb' })]);
    expect(tail.out).toBe(`job job-7: done\nline: ${LINE}\nlog (last 2 lines):\na\nb\n`);
    const none = await log([{ status: 'failed', lines: [], more: false, first: null, logTail: null }]);
    expect(none.out).toBe('job job-7: failed\nlog: none kept\n');
  });

  it('keeps the last 200 lines of a long log', async () => {
    const many = Array.from({ length: 250 }, (_, k) => `l${String(k + 1)}`);
    const result = await log([page(many, 1, false)]);
    expect(result.out.split('\n').slice(2, 4)).toEqual(['log (last 200 lines):', 'l51']);
  });

  it('exits 1 with one line when the app does not know the job, and 2 without a job', async () => {
    const f = fixture();
    const stderr = out();
    const code = await main(['runner', 'log', 'job-9'], { cwd: f.checkout, stdout: out().stream, stderr: stderr.stream, env: { PATH: String(process.env.PATH) }, tokens: memoryTokens(), home: f.home, fetch: () => Promise.resolve(new Response(null, { status: 404 })) });
    expect([code, stderr.text()]).toEqual([1, 'omni runner: no job job-9 in this workspace.\n']);
    expect(await log([], ['log'])).toMatchObject({ code: 2, err: 'usage: omni runner log <job>\n', calls: [] });
  });
});

describe('the runner pieces', () => {
  it('starts a tmux session detached, named, in its folder, with its variables, and the command as separate arguments', () => {
    expect(tmuxArgs({ name: 'job-7', cwd: '/w', env: { OMNI_RUNNER: 'box-1' }, argv: ['node', 'omni.mjs', 'runner', 'job'] })).toEqual([
      'new-session', '-d', '-s', 'job-7', '-c', '/w', '-e', 'OMNI_RUNNER=box-1', 'node', 'omni.mjs', 'runner', 'job',
    ]);
  });

  it('reads a tmux session as alive while a pane runs, and as ended once every pane is dead or the session is gone', () => {
    const panes = (out: string | null) => tmuxTerminal(() => {
      if (out === null) throw new Error("can't find session: job-7");
      return out;
    });
    expect(panes('0\n').alive('job-7')).toBe(true);
    expect(panes('1\n').alive('job-7')).toBe(false);
    expect(panes(null).alive('job-7')).toBe(false);
  });

  it("reads a checkout's origin as owner/name", () => {
    expect(repoOfRemote('git@github.com:acme/widgets.git\n')).toBe('acme/widgets');
    expect(repoOfRemote('https://github.com/acme/widgets')).toBe('acme/widgets');
    expect(repoOfRemote('/tmp/remote/acme/widgets.git')).toBe('acme/widgets');
    expect(repoOfRemote('widgets')).toBeNull();
  });
});

// `omni runner send` and `omni runner follow` (PRD 2251, s3) against a fake page: the terminal's own sign-in,
// no runner, no tmux, nothing from GitHub.
type FakeJob = { id: string; status: string; runner: string | null; outcome?: string | null; reason?: string | null; exitCode?: number | null; line?: string };

/** A fake page: `jobs` is what each read of the PRD's jobs answers, in turn (the last one again once they run out). */
function fakePage({ jobs = [[]], lines = [[]], runners = [], dossier = `${ASK}/prd/2251`, down = 0, sendStatus = 200 }: {
  jobs?: FakeJob[][]; lines?: { seq: number; text: string }[][]; runners?: unknown[]; dossier?: string | null; down?: number; sendStatus?: number;
} = {}) {
  const calls: Call[] = [];
  let reads = 0;
  let linesRead = 0;
  let unreachable = down;
  /** The next read of the PRD's jobs. */
  const jobsRead = (): unknown => {
    const read = jobs[Math.min(reads, jobs.length - 1)] ?? [];
    reads += 1;
    return { jobs: read.map((job) => ({ line: '/omni:yolo 2251', prUrl: null, exitCode: null, reason: null, outcome: null, queuedAt: 't', ...job })) };
  };
  /** The next read of a job's lines. */
  const linesAnswer = (): unknown => {
    const page = lines[Math.min(linesRead, lines.length - 1)] ?? [];
    linesRead += 1;
    return { status: 'running', lines: page, more: false, first: 1, logTail: null };
  };
  /** What the page answers a call, by its route: a status and a body. */
  const answer = (pathname: string, method: string): [number, unknown] => {
    if (pathname === '/api/runners') return [200, { runners }];
    if (pathname === '/api/dossiers') return dossier === null ? [404, { error: 'none' }] : [200, { url: dossier }];
    if (pathname.endsWith('/lines')) return [200, linesAnswer()];
    if (pathname !== '/api/runners/jobs') return [404, {}];
    if (method !== 'POST') return [200, jobsRead()];
    return sendStatus === 200 ? [200, { job: { id: 'job-9' } }] : [sendStatus, { error: 'Not in this workspace.' }];
  };
  const fetch = (url: string, init: RequestInit): Promise<Response> => {
    const { pathname, search } = new URL(url);
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ method: init.method ?? 'GET', path: `${pathname}${search}`, body });
    if (unreachable > 0) {
      unreachable -= 1;
      return Promise.reject(new TypeError('fetch failed'));
    }
    const [code, value] = answer(pathname, init.method ?? 'GET');
    return Promise.resolve(new Response(JSON.stringify(value), { status: code }));
  };
  return { calls, fetch };
}

/** `omni runner <args>` from the fixture's checkout, as a terminal runs it. */
async function terminal(f: ReturnType<typeof fixture>, page: { fetch: (url: string, init: RequestInit) => Promise<Response> }, args: string[], extra: { tokens?: ReturnType<typeof memoryTokens>; stop?: AbortSignal; sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; mergedOf?: () => Promise<{ merged: number; total: number } | null> } = {}) {
  const stdout = out();
  const stderr = out();
  const code = await main(['runner', ...args], {
    cwd: f.checkout,
    stdout: stdout.stream,
    stderr: stderr.stream,
    exec: fakeExec(),
    env: { PATH: String(process.env.PATH) },
    tokens: extra.tokens ?? memoryTokens(),
    home: f.home,
    fetch: page.fetch,
    followMs: 1,
    mergedOf: extra.mergedOf ?? (() => Promise.resolve(null)),
    ...(extra.stop ? { stop: extra.stop } : {}),
    ...(extra.sleep ? { sleep: extra.sleep } : {}),
  });
  return { code, stdout: stdout.text(), stderr: stderr.text() };
}

describe('omni runner send', () => {
  it('refuses a line no runner runs before any call', async () => {
    const page = fakePage();
    for (const line of ['yolo 7', '/omni:brainstorm 7', '/omni:yolo 7; rm -rf /']) {
      const run = await terminal(fixture(), page, ['send', line]);
      expect(run.code, line).toBe(1);
      expect(run.stderr).toMatch(/^omni runner: /);
    }
    expect(page.calls).toEqual([]);
  });

  it('sends a repository\'s own skill to the app, which decides, and prints its refusal (PRD 2313)', async () => {
    const page = fakePage();
    const run = await terminal(fixture(), page, ['send', '/validate-prd 347']);
    expect(run).toMatchObject({ code: 0, stdout: 'job-9\n' });
    expect(page.calls).toEqual([{ method: 'POST', path: '/api/runners/jobs', body: { line: '/validate-prd 347', repo: 'acme/widgets', target: { kind: 'any' } } }]);
    const refused = await terminal(fixture(), fakePage({ sendStatus: 403 }), ['send', '/validate-prd 347']);
    expect(refused).toMatchObject({ code: 1, stderr: 'omni runner: Not in this workspace.\n' });
  });

  it('still refuses a malformed or a fixed skill\'s bare line locally', async () => {
    const page = fakePage();
    for (const line of ['/Bad_Name 1', '/validate-prd 347; rm -rf /', '/yolo 7', `/validate-prd ${'1'.repeat(200)}`]) {
      const run = await terminal(fixture(), page, ['send', line]);
      expect(run.code, line).toBe(1);
      expect(run.stderr).toMatch(/^omni runner: /);
    }
    expect(page.calls).toEqual([]);
  });

  it('queues the line for any runner and prints the job id, then the line that follows it', async () => {
    const page = fakePage();
    const run = await terminal(fixture(), page, ['send', '/omni:yolo 2251']);
    expect(run).toMatchObject({ code: 0, stdout: 'job-9\nfollow it: omni runner follow 2251\n' });
    expect(page.calls).toEqual([{ method: 'POST', path: '/api/runners/jobs', body: { line: '/omni:yolo 2251', repo: 'acme/widgets', target: { kind: 'any' } } }]);
  });

  it('prints the follow line that follows the job it sent, when the line names a PRD (#2592)', async () => {
    const f = fixture();
    const sent = await terminal(f, fakePage(), ['send', '/omni:pr-care 2537 --once']);
    const follow = /^follow it: omni runner (follow \S+)$/m.exec(sent.stdout)?.[1];
    expect(sent).toMatchObject({ code: 0, stdout: 'job-9\nfollow it: omni runner follow 2537\n' });
    const page = fakePage({ jobs: [[{ id: 'job-9', status: 'done', runner: 'box-1', line: '/omni:pr-care 2537 --once' }]] });
    const run = await terminal(f, page, (follow ?? '').split(' '));
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('Done');
    expect(page.calls[0]?.path).toBe('/api/runners/jobs?repo=acme%2Fwidgets&prd=2537');
  });

  it('prints the job id alone for a line that names no PRD: a bug fix, a repository\'s own skill', async () => {
    for (const line of ['/omni:bug-fix 612', '/omni:visual-fix 7', '/validate-prd 347']) {
      const run = await terminal(fixture(), fakePage(), ['send', line]);
      expect(run, line).toMatchObject({ code: 0, stdout: 'job-9\n' });
    }
  });

  it('sends to a runner by its name first, else to a fleet, else refuses', async () => {
    const runners = [
      { id: 'r-1', name: 'box-1', fleet: 'nimbus-agents', state: 'online', used: 0, slots: 4, repos: ['acme/widgets'] },
      { id: 'r-2', name: 'nimbus-agents', fleet: null, state: 'online', used: 0, slots: 4, repos: [] },
    ];
    const byRunner = fakePage({ runners });
    await terminal(fixture(), byRunner, ['send', '/omni:yolo 2251', '--to', 'box-1']);
    expect(byRunner.calls.at(-1)?.body).toMatchObject({ target: { kind: 'runner', runner: 'r-1' } });
    const first = fakePage({ runners });
    await terminal(fixture(), first, ['send', '/omni:yolo 2251', '--to', 'nimbus-agents']);
    expect(first.calls.at(-1)?.body).toMatchObject({ target: { kind: 'runner', runner: 'r-2' } });
    const byFleet = fakePage({ runners: [runners[0]] });
    await terminal(fixture(), byFleet, ['send', '/omni:yolo 2251', '--to', 'nimbus-agents']);
    expect(byFleet.calls.at(-1)?.body).toMatchObject({ target: { kind: 'fleet', fleet: 'nimbus-agents' } });
    const unknown = fakePage({ runners });
    const run = await terminal(fixture(), unknown, ['send', '/omni:yolo 2251', '--to', 'nobody']);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('no runner or fleet named "nobody"');
    expect(unknown.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('queues a lead\'s child job on its target repository with --parent and --repo (PRD omni-loop-36 s4)', async () => {
    const page = fakePage();
    const line = '/omni:ultra-wave omni-loop-36 --only acme/api --cap 2';
    const run = await terminal(fixture(), page, ['send', line, '--parent', 'lead-1', '--repo', 'acme/api']);
    expect(run.code).toBe(0);
    expect(run.stdout.split('\n')[0]).toBe('job-9');
    expect(page.calls).toEqual([{ method: 'POST', path: '/api/runners/jobs', body: { line, repo: 'acme/api', target: { kind: 'any' }, parent: 'lead-1' } }]);
    const here = fakePage();
    await terminal(fixture(), here, ['send', '/omni:yolo 2251', '--parent', 'lead-1']);
    expect(here.calls.at(-1)?.body).toEqual({ line: '/omni:yolo 2251', repo: 'acme/widgets', target: { kind: 'any' }, parent: 'lead-1' });
  });

  it('prints the page\'s refusal of a lead that ended, and refuses a malformed --repo before any call', async () => {
    const ended = await terminal(fixture(), fakePage({ sendStatus: 409 }), ['send', '/omni:yolo 2251', '--parent', 'lead-1']);
    expect(ended.code).toBe(1);
    expect(ended.stderr).toMatch(/^omni runner: /);
    const page = fakePage();
    const malformed = await terminal(fixture(), page, ['send', '/omni:yolo 2251', '--repo', 'not a repo']);
    expect(malformed.code).toBe(2);
    expect(malformed.stderr).toContain('--repo takes one repository, as <owner>/<name>');
    expect(page.calls).toEqual([]);
  });

  it('prints the page\'s refusal, and holds when signed out', async () => {
    const refused = await terminal(fixture(), fakePage({ sendStatus: 403 }), ['send', '/omni:yolo 2251']);
    expect(refused).toMatchObject({ code: 1, stderr: 'omni runner: Not in this workspace.\n' });
    const signedOut = await terminal(fixture(), fakePage(), ['send', '/omni:yolo 2251'], { tokens: memoryTokens(null) });
    expect(signedOut).toMatchObject({ code: 1, stdout: 'no sign-in (omni signin) · held\n' });
  });
});

describe('omni runner follow', () => {
  const running = (over: Partial<FakeJob> = {}): FakeJob => ({ id: 'job-1', status: 'running', runner: 'box-1', ...over });

  it('prints each milestone once, in order, and exits 0 on done', async () => {
    const f = fixture();
    const page = fakePage({
      jobs: [[{ id: 'job-1', status: 'queued', runner: null }], [running()], [running()], [running({ status: 'done', outcome: 'ready' })]],
      lines: [[], [{ seq: 1, text: '10:00:00 ◌ PRD 2251 · waiting for Paul' }], [{ seq: 2, text: '10:05:00 PR: https://github.com/acme/widgets/pull/42' }], [{ seq: 3, text: '10:09:00 PR: https://github.com/acme/widgets/pull/42' }]],
    });
    const run = await terminal(f, page, ['follow', '2251']);
    expect(run.code).toBe(0);
    expect(run.stdout.split('\n')).toEqual(['queued', 'claimed by box-1', 'waiting for approval', 'PR: https://github.com/acme/widgets/pull/42', `Ready · ${ASK}/prd/2251`, '']);
    expect(page.calls.find((call) => call.path.startsWith('/api/runners/jobs?'))?.path).toBe('/api/runners/jobs?repo=acme%2Fwidgets&prd=2251');
    expect(existsSync(join(f.checkout, '.omni-loop', 'local', 'runner-follow', '2251.json'))).toBe(false);
  });

  it('reads only the lines after the last one it saw', async () => {
    const page = fakePage({
      jobs: [[running()], [running({ status: 'done' })]],
      lines: [[{ seq: 1, text: 'a' }, { seq: 2, text: 'b' }], []],
    });
    await terminal(fixture(), page, ['follow', '2251']);
    expect(page.calls.filter((call) => call.path.includes('/lines')).map((call) => call.path)).toEqual([
      '/api/runners/jobs/job-1/lines?after=0', '/api/runners/jobs/job-1/lines?after=2',
    ]);
  });

  it('keeps the last milestone for the HUD while it follows', async () => {
    const f = fixture();
    const file = join(f.checkout, '.omni-loop', 'local', 'runner-follow', '2251.json');
    const kept: unknown[] = [];
    const page = fakePage({ jobs: [[running()], [running({ status: 'done' })]] });
    await terminal(f, page, ['follow', '2251'], { sleep: () => { kept.push(JSON.parse(readFileSync(file, 'utf8'))); return Promise.resolve(); } });
    expect(kept).toMatchObject([{ prd: 2251, runner: 'box-1', line: 'claimed by box-1' }]);
  });

  it('prints the board count when it goes up', async () => {
    const counts = [{ merged: 0, total: 2 }, { merged: 1, total: 2 }];
    const page = fakePage({ jobs: [[running()], [running()], [running({ status: 'done' })]] });
    const run = await terminal(fixture(), page, ['follow', '2251'], { mergedOf: () => Promise.resolve(counts.shift() ?? { merged: 1, total: 2 }) });
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('claimed by box-1\n1/2 slices merged\n');
  });

  it.each([
    ['failed', { status: 'failed', reason: 'timeout' }, 'Failed: timeout'],
    ['cancelled', { status: 'cancelled' }, 'Cancelled'],
    ['runner lost', { status: 'failed', reason: 'runner lost' }, 'Runner lost'],
  ] as const)('exits 1 when the job %s', async (_name, over, words) => {
    const page = fakePage({ jobs: [[running(over)]] });
    const run = await terminal(fixture(), page, ['follow', '2251']);
    expect(run.code).toBe(1);
    expect(run.stdout).toContain(`${words} · ${ASK}/prd/2251\n`);
  });

  it('exits 0 on a done job that held or waits on answers, naming each ending', async () => {
    for (const [outcome, words] of [['held', 'Held'], ['answers', 'Waiting on answers']] as const) {
      const run = await terminal(fixture(), fakePage({ jobs: [[running({ status: 'done', outcome })]] }), ['follow', '2251']);
      expect(run.code).toBe(0);
      expect(run.stdout).toContain(`${words} · `);
    }
  });

  it('ends a stopped job on its slice count and the line to send again, and exits 1 (PRD 2375)', async () => {
    const page = fakePage({ jobs: [[running({ status: 'done', outcome: 'stopped', line: '/omni:yolo 2338' })]] });
    const run = await terminal(fixture(), page, ['follow', '2251'], { mergedOf: () => Promise.resolve({ merged: 0, total: 5 }) });
    expect(run.code).toBe(1);
    expect(run.stdout).toContain(`Stopped mid-way · 0 / 5 slices merged · ${ASK}/prd/2251\nsend it again: omni runner send '/omni:yolo 2338'\n`);
    const alone = await terminal(fixture(), fakePage({ jobs: [[running({ status: 'done', outcome: 'stopped' })]] }), ['follow', '2251'], { mergedOf: () => Promise.resolve(null) });
    expect(alone.stdout).toContain(`Stopped mid-way · ${ASK}/prd/2251\n`);
  });

  it('keeps waiting while the PRD has no job, then follows the one that appears', async () => {
    const page = fakePage({ jobs: [[], [], [running({ status: 'done' })]] });
    const run = await terminal(fixture(), page, ['follow', '2251']);
    expect(run.code).toBe(0);
    expect(run.stdout.split('\n').slice(0, 2)).toEqual(['waiting for a job of PRD 2251', 'queued']);
    expect(run.stdout.match(/waiting for a job/g)).toHaveLength(1);
  });

  it('follows the newest job and never a second one', async () => {
    const page = fakePage({ jobs: [[running({ id: 'job-2' }), running({ id: 'job-1', status: 'failed', reason: 'timeout' })], [running({ id: 'job-2', status: 'done' }), running({ id: 'job-1', status: 'failed' })]] });
    const run = await terminal(fixture(), page, ['follow', '2251']);
    expect(run.code).toBe(0);
    expect(page.calls.some((call) => call.path.includes('/job-1/'))).toBe(false);
    expect(page.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('ends held, not failed, when the page stays unreadable, and carries on through a short outage', async () => {
    const held = await terminal(fixture(), fakePage({ down: 99 }), ['follow', '2251']);
    expect(held).toMatchObject({ code: 1, stdout: 'server unreachable · held, not failed\n' });
    expect(held.stdout).not.toContain('Failed');
    const brief = await terminal(fixture(), fakePage({ down: 2, jobs: [[running({ status: 'done' })]] }), ['follow', '2251']);
    expect(brief.code).toBe(0);
  });

  it('keeps following through a slow patch of the app, every read timing out for a minute, then reads the ending (#2552)', async () => {
    const page = fakePage({ jobs: [[running({ status: 'done', outcome: 'ready' })]] });
    let slow = 6;
    const slowPage = {
      fetch: (url: string, init: RequestInit): Promise<Response> => {
        if (slow === 0) return page.fetch(url, init);
        slow -= 1;
        return Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      },
    };
    const run = await terminal(fixture(), slowPage, ['follow', '2251']);
    expect(run.stdout).not.toContain('server unreachable');
    expect(run).toMatchObject({ code: 0, stdout: `queued\nclaimed by box-1\nReady · ${ASK}/prd/2251\n` });
  });

  it('ends held on the twelfth failed read in a row, and follows on after eleven (#2552)', async () => {
    const done = [[running({ status: 'done' })]];
    const eleven = await terminal(fixture(), fakePage({ down: 11, jobs: done }), ['follow', '2251']);
    expect(eleven.code).toBe(0);
    const twelve = await terminal(fixture(), fakePage({ down: 12, jobs: done }), ['follow', '2251']);
    expect(twelve).toMatchObject({ code: 1, stdout: 'server unreachable · held, not failed\n' });
  });

  it('refuses a page that has no routes, and holds when signed out', async () => {
    const page = { fetch: () => Promise.resolve(new Response('{}', { status: 404 })) };
    expect((await terminal(fixture(), page, ['follow', '2251'])).stdout).toBe('refused (404)\n');
    const signedOut = await terminal(fixture(), fakePage(), ['follow', '2251'], { tokens: memoryTokens(null) });
    expect(signedOut).toMatchObject({ code: 1, stdout: 'no sign-in (omni signin) · held\n' });
  });

  it('stops on Ctrl-C and leaves the job running: it cancels nothing', async () => {
    const stop = new AbortController();
    const page = fakePage({ jobs: [[running()]] });
    const run = await terminal(fixture(), page, ['follow', '2251'], { stop: stop.signal, sleep: () => { stop.abort(); return Promise.resolve(); } });
    expect(run.code).toBe(130);
    expect(run.stdout).toContain('stopped following PRD 2251 · the job runs on');
    expect(page.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('is named, with send, by omni help runner', async () => {
    const stdout = out();
    expect(await main(['help', 'runner'], { cwd: fixture().checkout, stdout: stdout.stream, stderr: out().stream, exec: fakeExec(), env: {} })).toBe(0);
    expect(stdout.text()).toContain("omni runner send '<line>' [--to <runner|fleet>]");
    expect(stdout.text()).toContain('omni runner follow <n>');
  });

  it('refuses a missing or bad PRD number', async () => {
    expect(await terminal(fixture(), fakePage(), ['follow'])).toMatchObject({ code: 2, stderr: 'usage: omni runner follow <n>\n' });
    expect((await terminal(fixture(), fakePage(), ['follow', 'abc'])).code).toBe(2);
  });
});

describe('omni runner: T3 accounts (PRD 2537, s4)', () => {
  const T3_FIXTURES = join(import.meta.dirname, '..', '..', 'lib', 'runner', 'fixtures', 't3');
  const THREAD = 'mcp:fabd03d6-4537-4cfb-9d39-cc065784f406';
  const accountsAt = (home: string, text: string): void => {
    mkdirSync(join(home, '.config', 'omni'), { recursive: true });
    writeFileSync(join(home, '.config', 'omni', 'accounts.yml'), text);
  };
  /** A T3 home under `home`, the fixture's, its server running as this very process. */
  const t3At = (home: string): void => {
    cpSync(join(T3_FIXTURES, 'home'), join(home, '.t3'), { recursive: true });
    writeFileSync(join(home, '.t3', 'userdata', 'server-runtime.json'), JSON.stringify({ version: 1, pid: process.pid, port: 3799, origin: 'http://127.0.0.1:3799', startedAt: '2026-10-27T12:40:27.456Z' }));
  };
  const signedIn = (home: string): void => {
    writeFileSync(join(home, '.config', 'omni', 't3-mcp.json'), JSON.stringify({ origin: 'http://127.0.0.1:3799', token: 'tok', expiresAt: '2999-01-01T00:00:00.000Z' }));
  };

  it('says, for each T3 account, that its planned handoffs are off while the runner holds no T3 sign-in', async () => {
    const f = fixture();
    accountsAt(f.home, 'accounts:\n  - id: claude-1\n    instance: claude-b\n    model: claude-opus-5-5\n  - id: direct\n    agent: claude\n');
    const app = fakeApp();
    const run = startRunner(f, app);
    await until(() => app.calls.some((call) => call.path === '/api/runners/register'), 'the runner to register');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(run.stdout.text()).toContain('account claude-1: T3 sign-in missing: planned handoffs off\n');
    expect(run.stdout.text()).not.toContain('account direct:');
  });

  it('says nothing of it once the runner is signed in to T3', async () => {
    const f = fixture();
    accountsAt(f.home, 'accounts:\n  - id: claude-1\n    instance: claude-b\n    model: claude-opus-5-5\n');
    signedIn(f.home);
    const app = fakeApp();
    const run = startRunner(f, app);
    await until(() => app.calls.some((call) => call.path === '/api/runners/register'), 'the runner to register');
    run.stop.abort();
    expect(await run.done).toBe(0);
    expect(run.stdout.text()).not.toContain('T3 sign-in missing');
  });

  it("runs a T3 account's job as omni's t3-run on its instance and model, the job's line on its standard input", async () => {
    const f = fixture();
    accountsAt(f.home, 'accounts:\n  - id: claude-1\n    instance: claude-b\n    model: claude-opus-5-5\n');
    const files = { line: join(f.root, 'job.line'), log: join(f.root, 'job.log'), exit: join(f.root, 'job.exit') };
    writeFileSync(files.line, '/omni:yolo 7\n');
    const script = join(f.root, 'fake-omni.mjs');
    const end = JSON.stringify({ type: 't3.end', threadId: THREAD, runId: 'r', status: 'completed', reply: 'All done.', error: null, at: '2026-10-27T13:30:00.000Z', ms: 61_000 });
    writeFileSync(script, [
      "import { readFileSync, writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(join(f.root, 'args'))}, JSON.stringify(process.argv.slice(2)));`,
      `writeFileSync(${JSON.stringify(join(f.root, 'stdin'))}, readFileSync(0, 'utf8'));`,
      `console.log(${JSON.stringify(end)});`,
      '',
    ].join('\n'));
    const code = await main(['runner', 'job', '--line', files.line, '--log', files.log, '--exit', files.exit, '--account', 'claude-1'], {
      cwd: f.root, stdout: out().stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home, script,
    });
    expect(code).toBe(0);
    expect(JSON.parse(readFileSync(join(f.root, 'args'), 'utf8'))).toEqual(['runner', 't3-run', '--instance', 'claude-b', '--model', 'claude-opus-5-5']);
    expect(readFileSync(join(f.root, 'stdin'), 'utf8')).toBe('/omni:yolo 7\n');
    expect(readFileSync(files.log, 'utf8')).toMatch(/^\d\d:\d\d:\d\d Done: ok · T3 completed · 1 min\n\d\d:\d\d:\d\d All done\.\n$/);
  });

  /** A fake `t3` in memory: each call kept, `thread start` ending with `end`. */
  function memoryT3(end: object) {
    const calls: string[][] = [];
    const stdins: string[] = [];
    const t3 = (args: readonly string[], { stdin }: { cwd: string; stdin?: string | undefined }) => {
      calls.push([...args]);
      if (args[0] === 'thread' && (args[1] === 'start' || args[1] === 'send')) {
        stdins.push(stdin ?? '');
        return Promise.resolve({ code: 0, stdout: `${JSON.stringify(end)}\n`, stderr: '' });
      }
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    };
    return { t3, calls, stdins };
  }

  it("t3-run starts the thread in its worktree with the message it reads, and prints the run's end", async () => {
    const f = fixture();
    t3At(f.home);
    const fake = memoryT3({ threadId: THREAD, runId: 'r', status: 'completed', reply: 'pong', error: null });
    const stdout = out();
    const code = await main(['runner', 't3-run', '--instance', 'claude-b', '--model', 'claude-opus-5-5'], {
      cwd: f.checkout, stdout: stdout.stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home, stdin: '/omni:yolo 7\n', t3: fake.t3, stop: new AbortController().signal,
    });
    expect(code).toBe(0);
    expect(fake.calls[0]).toEqual(['project', 'add', f.checkout]);
    expect(fake.calls[1]).toEqual(['thread', 'start', f.checkout, '-', '--provider', 'claude-b', '--model', 'claude-opus-5-5', '--wait', '--json']);
    expect(fake.calls.at(-1)).toEqual(['project', 'remove', f.checkout, '--force']);
    expect(fake.stdins).toEqual(['/omni:yolo 7\n']);
    expect(stdout.text()).toContain('"type":"t3.end"');
    expect(stdout.text()).toContain('"reply":"pong"');
  });

  it('t3-run resumes a thread, and wants an instance and a model', async () => {
    const f = fixture();
    const fake = memoryT3({ threadId: THREAD, runId: 'r2', status: 'completed', reply: 'noted', error: null });
    const io = { cwd: f.checkout, stdout: out().stream, stderr: out().stream, exec: fakeExec(), env: {}, home: f.home, stdin: 'Write the handoff note.\n', t3: fake.t3, stop: new AbortController().signal };
    expect(await main(['runner', 't3-run', '--instance', 'claude-b', '--model', 'm', '--thread', THREAD], io)).toBe(0);
    expect(fake.calls[0]).toEqual(['thread', 'send', THREAD, '-', '--wait', '--json']);
    const stderr = out();
    expect(await main(['runner', 't3-run', '--instance', 'claude-b'], { ...io, stderr: stderr.stream })).toBe(2);
    expect(stderr.text()).toContain('usage: omni runner t3-run --instance <id> --model <model> [--thread <id>]');
  });

  it('t3-signin refuses while T3 is not running', async () => {
    const f = fixture();
    const stderr = out();
    expect(await main(['runner', 't3-signin'], { cwd: f.root, stdout: out().stream, stderr: stderr.stream, exec: fakeExec(), env: {}, home: f.home })).toBe(1);
    expect(stderr.text()).toBe('omni runner: T3 not running: start T3 Code on this machine, then run omni runner t3-signin again.\n');
  });

  it('t3-signin signs the runner in to the running T3 and keeps the credential for its user only', async () => {
    const f = fixture();
    t3At(f.home);
    let challenge = '';
    const fetch = (url: string, init: RequestInit): Promise<Response> => {
      const path = new URL(url).pathname;
      const body = typeof init.body === 'string' ? init.body : '';
      if (path === '/oauth/mcp/register') return Promise.resolve(new Response(readFileSync(join(T3_FIXTURES, 'oauth-register.json'), 'utf8'), { status: 201 }));
      if (path === '/oauth/mcp/decision') {
        const { authorization } = JSON.parse(body) as { authorization: { state: string; code_challenge: string } };
        challenge = authorization.code_challenge;
        return Promise.resolve(new Response(JSON.stringify({ redirectTo: `http://127.0.0.1/omni-runner/t3-callback?code=c1&state=${authorization.state}` })));
      }
      if (path === '/oauth/mcp/token' && challenge !== '') return Promise.resolve(new Response(readFileSync(join(T3_FIXTURES, 'oauth-token.json'), 'utf8')));
      return Promise.resolve(new Response('no', { status: 404 }));
    };
    const exec = (file: string, args: readonly string[], options: ExecFileSyncOptions): string => (file === 't3' && args[0] === 'auth' ? readFileSync(join(T3_FIXTURES, 'pairing-create.json'), 'utf8') : fakeExec()(file, args, options));
    const stdout = out();
    const now = () => Date.parse('2026-10-27T14:00:00.000Z');
    expect(await main(['runner', 't3-signin'], { cwd: f.root, stdout: stdout.stream, stderr: out().stream, exec, env: {}, home: f.home, fetch, now })).toBe(0);
    expect(stdout.text()).toBe('signed in to T3 at http://127.0.0.1:3799 until 2026-11-26T14:00:00.000Z: planned handoffs on. The credential is in ~/.config/omni/t3-mcp.json, for this user only.\n');
    const file = join(f.home, '.config', 'omni', 't3-mcp.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(stdout.text()).not.toContain('t3-fixture-access-token');
  });
});

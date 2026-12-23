// What runs inside a job's tmux session (PRD 1830, "Each job"; PRD 1904, "One readable line per
// step"): `pnpm install --frozen-lockfile` when the worktree has a lockfile, then the job's run on its
// account, through that account's agent (PRD 2537, `agents/`): the agent says which program runs, with
// which arguments, variables and standard input, the job's line among them, read from a file: no
// shell ever sees the line. The run prints one line per event; the agent turns each into its readable
// lines, written to the job's log and to the session, for a person attached to it, while the raw
// output goes to `job-<id>.jsonl` beside the log and never leaves the machine. The install's output
// and the run's standard error are written as they are. The exit code goes to a file of its own once
// the run ends, which is how the runner learns it ended. A job with no account given runs on the
// fallback agent's one account, as every job ran before there were accounts.
//
// A job given its runner's accounts turns over (PRD 2537, s3, `turnover.ts`): a run that ends on its
// account's usage limit marks that account out and the job carries on, in the same worktree, on the next
// account that can take it, with the runner's handoff note; at most three times. Every run is a part of
// the job, kept in `job-<id>.parts.json` beside the log for the runner to report; a job with no accounts
// has its one part too.
//
// It also hands off before the wall (s8): while a run goes, its pressure is read at most once a second
// after it prints, and once it calls for a handoff (usage or context, `plannedHandoff`) the run is stopped
// through its agent's `interrupt` (an agent with none hands off at the wall only). The same session is
// resumed for one turn to write its note beside the log, five minutes at most; when that turn fails, times
// out or writes nothing, the runner writes the note. Usage then moves the job to the next account (this one
// out until the reset the pressure named), context to a fresh session of the same account; past three
// account changes or five fresh sessions the job fails naming the cap. Before every run on a T3 Codex or
// OpenCode instance, the kit's skills are written in that instance's own folder (`Turnover.prepare`).
//
// A run that exits 0 while its last turn waits on background work of its own (bug 3288: a test run moved
// to the background past its timeout, the turn ended "waiting for the notification", and `claude -p`
// exited, stopping that work) did not end its job: the same session is resumed with a message saying so,
// each time with a line in the log, at most three times. A session still waiting after the third fails
// the job, naming why, so it never ends done half-way.
//
// A bug fix or a mega bug fix whose run exits 0 with no `Outcome:` line the runner can read (bug 3630: its
// hand-off was written in its own words, the line left out) would be reported with no outcome, whatever it
// did, since that line is how the runner learns its end (PRD 2425). Its session is resumed once, with a line
// in the log, to write the line. Whatever that resume does, failed or still without the line, the job ends
// as its run did: the work it asks about is finished.
//
// A bug fix that ends `pr-opened` while `omni bug <issue>` refuses its pull request stopped before its proof
// (its pull request stays a draft nobody can merge). Its session is resumed once, with a line in the log and the
// lines the check refused, to finish the proof; the end that resume writes is the job's. The runner runs the same
// check again once the job ended (`withBugCheck`, ./runner.ts) and reports it Blocked when it still refuses.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { processEnv } from '../env/read.ts';
import type { IssueNumber } from '../ids.ts';
import { chooseAccount, DEFAULT_HANDOFF } from './accounts.ts';
import type { Account } from './accounts.ts';
import type { Agent, AgentAccount, Interrupt, Limit, RunCommand, Usage } from './agents/agent.ts';
import { fallbackAccount, fallbackAgent } from './agents/index.ts';
import { runAcceptance } from './acceptance.ts';
import { ACCEPTANCE_SKILL } from './acceptance-line.ts';
import { bugFixIssueOf } from './bug-check.ts';
import { checkRunnerLine } from './line.ts';
import { BUG_FIX_OUTCOMES, bugFixReading, WAITING_CI } from './log.ts';
import type { BugCheck, Out } from './runner.ts';
import {
  CAP_REASON, FRESH_CAP_REASON, GUESSED_RESET_MS, handoffPath, LIMIT_WHY, masked, MAX_ACCOUNT_CHANGES, MAX_FRESH_SESSIONS, NOTE_TURN_MS, notePrompt, noTokensReason,
  partsPath, plannedHandoff, runnerNote, takeoverLine, tokensSince, writeParts,
} from './turnover.ts';
import type { JobLimit, JobPart, PartsRecord, PlannedHandoff, Turnover } from './turnover.ts';

/** The files a job's run reads and writes. */
export type JobFiles = { line: string; log: string; exit: string };

/** The lockfile whose presence makes the run install first. */
const LOCKFILE = 'pnpm-lock.yaml';

/** How often, at most, a running part's pressure is read. */
const PRESSURE_EVERY_MS = 1000;

/** How many times a session that ended waiting on its own background work is resumed (bug 3288). */
const MAX_WAKES = 3;

/** The message a session that ended waiting on its background work is resumed with (bug 3288). */
const WAKE_PROMPT = [
  'The runner resumed this session: your last turn ended waiting on background work, and an unattended session ends with its turn, which stops whatever still ran in the background. No notification will come.',
  'Check that work now: when its output says it finished, read it; when it did not finish, run it again in the foreground (never in the background) and wait for it.',
  "Then carry on with the job's skill to its end, and end on its hand-off as the skill says. Never end a turn waiting on a background task or a notification.",
].join(' ');

/** Why a job fails whose session still waited on its background work after the last resume. */
const WAKE_CAP_REASON = `the session still waited on its background work after ${String(MAX_WAKES)} resumes`;

/** The skills whose hand-off ends on an `Outcome:` line the runner reads (PRD 2425). */
const OUTCOME_SKILLS: readonly string[] = ['bug-fix', 'mega-bug-fix'];

/** The message a bug fix that ended without its `Outcome:` line is resumed with, once (bug 3630). */
const OUTCOME_PROMPT = [
  "The runner resumed this session: your job's hand-off has no `Outcome:` line, so the runner cannot tell how the job ended.",
  `Redo nothing. Write that line now, as the skill's outcome line says: plain text alone on its line, \`Outcome: <word>\`, its word the end this job took, one of ${[...BUG_FIX_OUTCOMES, WAITING_CI].join(', ')}.`,
  'After it, write the `Fixed by:`, `Blocked:`, `Waiting for CI:` and `Follow-up:` lines the skill asks for, if any, then end.',
].join(' ');

/** The message a bug fix whose pull request `omni bug <issue>` refuses is resumed with, once: `lines` are what it refused. */
const proofPrompt = (issue: IssueNumber, lines: readonly string[]): string => [
  `The runner resumed this session: your job ended on \`Outcome: pr-opened\`, but \`omni bug ${String(issue)}\` refuses its pull request:`,
  ...lines.map((line) => `- ${line}`),
  "Redo nothing that is done: keep the fix, its reproduction and its pull request. Finish what the skill asks for after the fix is pushed: the record, the proof from the first level that works, the pull request's body.",
  "When a line asks for a repository's evidence, run its proof hook again: read its whole file, never forbid a sub-agent the pushes, the publishing or the pull request edits it asks for, and take its environment down only once it has published.",
  `Run \`omni bug ${String(issue)}\` until it prints \`ok\`, and mark the pull request ready only as the skill says. Never write a reason for a level you did not try.`,
  `Then end on the skill's hand-off, its \`Outcome:\` line included: \`${WAITING_CI}\` when the proof waits for CI as the skill's parking says, \`blocked\` with its \`Blocked:\` line when the proof cannot be made.`,
].join('\n');

/** How long a note turn past its time has after SIGTERM before SIGKILL. */
const KILL_GRACE_MS = 5000;

/** Where a job's raw stream goes: its log's path with `.jsonl` for `.log`. */
export function rawLogPath(log: string): string {
  return `${log.replace(/\.log$/, '')}.jsonl`;
}

/** The variables a process starts with. */
type Variables = Readonly<Record<string, string | undefined>>;

/** What one run writes: the log and the pane, each chunk of its standard output, and its variables; who learns of its process, and how long it may take. */
type RunTo = {
  cwd: string;
  stdin: string | null;
  log: string;
  out: Out;
  env?: Variables | undefined;
  stdout?: (chunk: Buffer) => void;
  started?: ((child: ChildProcess) => void) | undefined;
  timeoutMs?: number | undefined;
};

/** Ends `child` when it outlives `timeoutMs`: SIGTERM, then SIGKILL. Answers the timers to clear once it closed. */
function deadline(child: ChildProcess, timeoutMs: number | undefined): NodeJS.Timeout[] {
  const timers: NodeJS.Timeout[] = [];
  if (timeoutMs === undefined) return timers;
  timers.push(setTimeout(() => {
    child.kill('SIGTERM');
    timers.push(setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS));
  }, timeoutMs));
  return timers;
}

/** Runs `file args` in `cwd`, `stdin` written to its standard input; its standard output goes to `stdout` when given, else as it is, its standard error as it is. Answers its exit code. */
function run(file: string, args: readonly string[], { cwd, stdin, log, out, env, stdout, started, timeoutMs }: RunTo): Promise<number> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(file, args, { cwd, stdio: [stdin === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...(env ? { env } : {}) });
    } catch {
      resolve(127);
      return;
    }
    started?.(child);
    const timers = deadline(child, timeoutMs);
    const settle = (code: number): void => {
      for (const timer of timers) clearTimeout(timer);
      resolve(code);
    };
    const write = (chunk: Buffer): void => {
      appendFileSync(log, chunk);
      out.write(chunk.toString('utf8'));
    };
    child.stdout?.on('data', stdout ?? write);
    child.stderr?.on('data', write);
    child.stdin?.on('error', () => {
      // A run that exits before reading its input leaves nothing to write it to.
    });
    if (stdin !== null) child.stdin?.end(stdin);
    child.on('error', () => {
      appendFileSync(log, `${file}: could not be started\n`);
      settle(127);
    });
    child.on('close', (code) => {
      settle(code ?? 1);
    });
  });
}

/** Reads a run's standard output whole lines at a time: each raw to `raw` and to `printed`, its readable lines, as `agent` reads them, to the log and the pane; `onLine` after each. */
function streamReader({ agent, log, raw, out, printed, onLine }: { agent: Agent; log: string; raw: string; out: Out; printed: string[]; onLine: () => void }): { chunk(data: Buffer): void; end(): void } {
  const context = { seen: new Set<string>() };
  const decoder = new StringDecoder('utf8');
  let pending = '';
  const emit = (line: string): void => {
    printed.push(line);
    const lines = agent.step(line, context);
    if (lines.length > 0) {
      const text = `${lines.join('\n')}\n`;
      appendFileSync(log, text);
      out.write(text);
    }
    onLine();
  };
  return {
    chunk(data) {
      appendFileSync(raw, data);
      const parts = (pending + decoder.write(data)).split('\n');
      pending = parts.pop() ?? '';
      for (const line of parts) emit(line);
    },
    end() {
      pending += decoder.end();
      if (pending !== '') emit(pending);
      pending = '';
    },
  };
}

/** The variables a run starts with: the job's (`env`, else this process's), plus the ones its command adds. */
function runEnv(env: Readonly<Record<string, string>> | undefined, command: RunCommand): Variables | undefined {
  if (Object.keys(command.env).length === 0) return env;
  return { ...(env ?? processEnv()), ...command.env };
}

/** What reads a running part's pressure: how often at most, the handoff it calls for (`null`: none), and how the run stops. */
type Watch = { everyMs: number; read(lines: readonly string[]): PlannedHandoff | null; stop: Interrupt };

/** The watch of one run: told of its process and of each line, it reads the pressure at most every `everyMs`, once, and stops the run when a handoff is called for. */
function watching(watch: Watch | undefined, printed: readonly string[]): { started(child: ChildProcess): void; line(): void; called(): PlannedHandoff | null; end(): void } {
  const timers: NodeJS.Timeout[] = [];
  const state: { child: ChildProcess | null; called: PlannedHandoff | null; looking: boolean } = { child: null, called: null, looking: false };
  const look = (): void => {
    state.looking = false;
    if (watch === undefined || state.called !== null) return;
    state.called = watch.read(printed);
    const child = state.child;
    if (state.called === null || child === null) return;
    child.kill(watch.stop.first);
    timers.push(setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill(watch.stop.then);
    }, watch.stop.afterMs));
  };
  return {
    started(child) {
      state.child = child;
    },
    line() {
      if (watch === undefined || state.called !== null || state.looking) return;
      state.looking = true;
      timers.push(setTimeout(look, watch.everyMs));
    },
    called: () => state.called,
    end() {
      for (const timer of timers) clearTimeout(timer);
    },
  };
}

/** One run on one account: what it printed, line by line, its exit code, and the handoff its watch called for. */
async function runOnce({ cwd, files, out, env, agent, command, watch, timeoutMs }: {
  cwd: string; files: JobFiles; out: Out; env: Variables | undefined; agent: Agent; command: RunCommand; watch?: Watch | undefined; timeoutMs?: number | undefined;
}): Promise<{ code: number; printed: string[]; called: PlannedHandoff | null }> {
  const printed: string[] = [];
  const watched = watching(watch, printed);
  const reader = streamReader({ agent, log: files.log, raw: rawLogPath(files.log), out, printed, onLine: () => { watched.line(); } });
  try {
    const code = await run(command.file, command.args, { cwd, stdin: command.stdin, log: files.log, out, env, stdout: (chunk) => { reader.chunk(chunk); }, started: (child) => { watched.started(child); }, timeoutMs });
    return { code, printed, called: watched.called() };
  } finally {
    watched.end();
    reader.end();
  }
}

/** One run's end: its exit code, what it printed, line by line, and the handoff its watch called for. */
type Once = { code: number; printed: string[]; called: PlannedHandoff | null };

/** Whether `once` exited 0, no handoff called, while its last turn waits on its own background work, as `agent` reads it. */
const endedWaiting = (agent: Agent, cwd: string, once: Once): boolean =>
  once.code === 0 && once.called === null && agent.waiting?.({ cwd, lines: once.printed, exit: once.code }) === true;

/**
 * The end of a part whose first run was `first`: as it is, unless it ended waiting on its own background work
 * (bug 3288); its session is then resumed with {@link WAKE_PROMPT}, said in the log, until a run ends otherwise.
 * Past {@link MAX_WAKES} resumes the part fails, naming why. `printed` holds every run's lines, `last` the last run's.
 */
async function wakeWhileWaiting(place: JobPlace, { line, runs, parts, watch }: { line: string; runs: Runs; parts: Parts; watch: Watch | undefined }, first: Once): Promise<Once & { last: string[] }> {
  const { cwd, files, out, env } = place;
  const printed = [...first.printed];
  let ran = first;
  for (let wake = 1; endedWaiting(runs.agent, cwd, ran); wake += 1) {
    const session = runs.agent.session({ cwd, lines: printed, exit: ran.code });
    if (wake > MAX_WAKES || session === null) {
      say(files, out, `↻ the session still waits on its background work: ${session === null ? 'it named no session to resume' : WAKE_CAP_REASON}, the job fails`);
      parts.fail(session === null ? 'the session ended waiting on its background work and named no session to resume' : WAKE_CAP_REASON);
      return { code: 1, printed, called: null, last: ran.printed };
    }
    say(files, out, `↻ the session ended waiting on its background work: resumed, ${String(wake)} of ${String(MAX_WAKES)}`);
    const command = runs.agent.resume({ line, cwd, plugin: place.plugin }, runs.account, session, WAKE_PROMPT);
    ran = await runOnce({ cwd, files, out, env: runEnv(env, command), agent: runs.agent, command, watch });
    printed.push(...ran.printed);
  }
  return { ...ran, printed, last: ran.printed };
}

/**
 * Whether `once` exited 0, no handoff called, as a bug fix of `line` whose readable log holds no `Outcome:` line
 * the runner reads: the log, never the run's raw stream, since the job's report reads its end from the log.
 */
const endedWithoutOutcome = (line: string, once: Once, log: string): boolean =>
  once.code === 0 && once.called === null && OUTCOME_SKILLS.includes(skillOf(line) ?? '') && bugFixReading(textAt(log)).outcome === null;

/**
 * The end of a part as `ran` left it, unless it is a bug fix's that wrote no `Outcome:` line (bug 3630): its
 * session is then resumed once with {@link OUTCOME_PROMPT}, said in the log. The end stays `ran`'s, whatever
 * the resume did: only its lines are added, so the log and the part's usage hold them.
 */
async function askOutcome(place: JobPlace, { line, runs, watch }: { line: string; runs: Runs; watch: Watch | undefined }, ran: Once & { last: string[] }): Promise<Once & { last: string[] }> {
  const { cwd, files, out, env } = place;
  if (!endedWithoutOutcome(line, ran, files.log)) return ran;
  const session = runs.agent.session({ cwd, lines: ran.printed, exit: ran.code });
  if (session === null) return ran;
  say(files, out, "↻ the session ended without its hand-off's Outcome: line: resumed once to ask for it");
  const command = runs.agent.resume({ line, cwd, plugin: place.plugin }, runs.account, session, OUTCOME_PROMPT);
  const asked = await runOnce({ cwd, files, out, env: runEnv(env, command), agent: runs.agent, command, watch });
  return { ...ran, printed: [...ran.printed, ...asked.printed] };
}

/** The issue of a bug fix that `once` ended on `pr-opened`, exiting 0 with no handoff called, as `log` reads; `null` for any other end or job. */
const openedFix = (line: string, once: Once, log: string): IssueNumber | null =>
  once.code === 0 && once.called === null && bugFixReading(textAt(log)).outcome === 'pr-opened' ? bugFixIssueOf(line) : null;

/**
 * The end of a part as `ran` left it, unless it is a bug fix's that said `pr-opened` while `omni bug <issue>`
 * refuses its pull request: its session is then resumed once with {@link proofPrompt}, said in the log, and woken
 * like any run when it waits on its own background work. The end stays `ran`'s, whatever the resume did: its
 * lines are added, so an `Outcome:` line it wrote is the one the runner reads. A check that could not run
 * resumes nothing. The resume is not watched for a handoff: a session stopped there would leave the proof half made.
 */
async function finishProof(place: JobPlace, { line, runs, parts }: { line: string; runs: Runs; parts: Parts }, ran: Once & { last: string[] }): Promise<Once & { last: string[] }> {
  const { cwd, files, out, env, bugCheck } = place;
  const issue = openedFix(line, ran, files.log);
  if (issue === null || bugCheck === undefined) return ran;
  const session = runs.agent.session({ cwd, lines: ran.printed, exit: ran.code });
  if (session === null) return ran;
  const check = await bugCheck(issue, cwd).catch(() => null);
  if (check === null || check.ok) return ran;
  say(files, out, `↻ omni bug ${String(issue)} refuses the pull request: resumed once to finish its proof`);
  const command = runs.agent.resume({ line, cwd, plugin: place.plugin }, runs.account, session, proofPrompt(issue, check.lines));
  const first = await runOnce({ cwd, files, out, env: runEnv(env, command), agent: runs.agent, command });
  // A resume that never stops waiting fails its proof, not the job: the runner's own check judges the pull request.
  const proved = await wakeWhileWaiting(place, { line, runs, parts: { ...parts, fail: () => undefined }, watch: undefined }, first);
  return { ...ran, printed: [...ran.printed, ...proved.printed] };
}

/** The fixed skill a job's line runs, `null` for a repository's own: an account with `takes` never takes one over. */
function skillOf(line: string): string | null {
  const checked = checkRunnerLine(line);
  return checked.ok && checked.kind === 'omni' ? checked.skill : null;
}

/** Writes `text` as one line to the job's log and its pane. */
function say(files: JobFiles, out: Out, text: string): void {
  appendFileSync(files.log, `${text}\n`);
  out.write(`${text}\n`);
}

/** The account the job goes on on, with its agent, or the reason it fails on: every account out until the earliest reset. An account whose agent fails its check, or that cannot be readied in `cwd`, is passed over. */
function nextAccount(turnover: Turnover, skill: string | null, cwd: string): { account: Account; agent: Agent } | { none: string } {
  const agents = new Map<string, Agent>();
  const chosen = chooseAccount({
    accounts: turnover.accounts,
    book: turnover.book,
    skill,
    unusable: (account) => {
      const agent = turnover.agentOf(account);
      if (agent === null) return `the ${account.agent} agent is not available in this kit`;
      agents.set(account.id, agent);
      return agent.check(turnover.seenAs(account)) ?? turnover.prepare?.(account, cwd) ?? null;
    },
  });
  const agent = 'account' in chosen ? agents.get(chosen.account.id) : undefined;
  if ('account' in chosen && agent !== undefined) return { account: chosen.account, agent };
  const resets = turnover.accounts.flatMap((account) => {
    const state = turnover.book.stateOf(account.id);
    return state.state === 'out' && state.resetsAt !== null ? [state.resetsAt] : [];
  });
  return { none: noTokensReason(resets) };
}

/** How a run that exited `code` ended: done, at the wall when its agent read a limit, else failed. */
const endOf = (code: number, limit: Limit | null): JobPart['ended'] => (code === 0 ? 'done' : limit === null ? 'failed' : 'limit');

/** The part `started` once its run ended: its end, its model as the run named it, and its tokens when they could be read. */
function endedPart(started: JobPart, { code, limit, usage, before, to }: { code: number; limit: Limit | null; usage: Usage | null; before: Usage | null; to: string }): JobPart {
  const tokens = tokensSince(usage?.tokens ?? null, before?.tokens ?? null);
  return { ...started, model: usage?.model ?? started.model, to, ended: endOf(code, limit), ...(tokens === null ? {} : { tokens }) };
}

/** What `omni bug <issue>` says of a bug fix's pull request, run in the job's worktree. */
type CheckBug = (issue: IssueNumber, cwd: string) => Promise<BugCheck>;

/** Where a job's runs go: its worktree, files, pane and variables, and the check a bug fix's pull request takes. */
type JobPlace = { cwd: string; files: JobFiles; out: Out; env: Readonly<Record<string, string>> | undefined; plugin?: string | undefined; bugCheck?: CheckBug | undefined };

/** Who runs a part: the agent, and the account as it sees it. */
type Runs = { agent: Agent; account: AgentAccount };

/** A job's parts as they go: the record, written to the parts file at every change, and the clock. */
type Parts = { record: PartsRecord; keep(part: JobPart, at: number): void; fail(reason: string, limit?: JobLimit): void; iso(): string };

/** A run that ended: its exit code, the limit its agent read (`null`: none), the handoff its pressure called for (`null`: none), its part, where it sits in the record, what it printed, and the tokens read before it. */
type Ran = { code: number; limit: Limit | null; called: PlannedHandoff | null; part: JobPart; at: number; lines: readonly string[]; before: Usage | null };

/** What comes after a run: the next one, `runs` with `handoff` after the job's line, or the reason the job fails on. */
type Next = { runs: Runs; handoff: string } | { failed: string; limit?: JobLimit };

const isoOf = (ms: number): string => new Date(ms).toISOString();

/** The parts of the job whose log is `log`, kept in its parts file. */
function partsOf(log: string, now: () => number): Parts {
  const record: PartsRecord = { parts: [], reason: null };
  return {
    record,
    keep(part, at) {
      record.parts[at] = part;
      writeParts(partsPath(log), record);
    },
    fail(reason, limit) {
      record.reason = reason;
      if (limit !== undefined) record.limit = limit;
      writeParts(partsPath(log), record);
    },
    iso: () => isoOf(now()),
  };
}

/** The tokens that count against a budget: what was read and written fresh, cache reads aside. */
const budgeted = (tokens: JobPart['tokens'] | null | undefined): number => (tokens === null || tokens === undefined ? 0 : tokens.input + tokens.output);

/**
 * The watch of a part on `runs` in `cwd`: the planned handoff its pressure calls for, against the
 * turnover's thresholds, the account's own context window, and its budget (the tokens its parts of this
 * job spent); none when there is no turnover or the agent offers no clean stop.
 */
function watchOf(turnover: Turnover | undefined, { cwd, runs, before, parts }: { cwd: string; runs: Runs; before: Usage | null; parts: Parts }): Watch | undefined {
  const stop = turnover === undefined ? null : runs.agent.interrupt({ cwd, lines: [], exit: null });
  if (turnover === undefined || stop === null) return undefined;
  const account = turnover.accounts.find((each) => each.id === runs.account.id);
  const limit = account?.budget ?? null;
  const earlier = parts.record.parts.filter((part) => part.account === runs.account.id).reduce((sum, part) => sum + budgeted(part.tokens), 0);
  const spent = (lines: readonly string[]): number => earlier + budgeted(tokensSince(runs.agent.usage({ cwd, lines, exit: null })?.tokens ?? null, before?.tokens ?? null));
  return {
    everyMs: turnover.pressureEveryMs ?? PRESSURE_EVERY_MS,
    stop,
    read: (lines) => plannedHandoff({
      pressure: runs.agent.pressure({ cwd, lines, exit: null }),
      thresholds: turnover.handoff ?? DEFAULT_HANDOFF,
      contextWindow: account?.contextWindow ?? null,
      budget: limit === null ? null : { limit, spent: spent(lines) },
      now: turnover.now(),
    }),
  };
}

/** Runs one part of the job: `line` on `runs`, `handoff` after it when it takes over, its pressure watched when there is a turnover. */
async function runPart(place: JobPlace, { line, runs, handoff, parts, turnover }: { line: string; runs: Runs; handoff: string | undefined; parts: Parts; turnover: Turnover | undefined }): Promise<Ran> {
  const { cwd, files, out, env } = place;
  const at = parts.record.parts.length;
  const before = runs.agent.usage({ cwd, lines: [], exit: null });
  const started: JobPart = { agent: runs.agent.name, model: runs.account.model, account: runs.account.id, from: parts.iso(), to: null, ended: null };
  parts.keep(started, at);
  const watch = watchOf(turnover, { cwd, runs, before, parts });
  const command = runs.agent.command({ line, cwd, plugin: place.plugin }, runs.account, handoff);
  const first = await runOnce({ cwd, files, out, env: runEnv(env, command), agent: runs.agent, command, watch });
  const woken = await wakeWhileWaiting(place, { line, runs, parts, watch }, first);
  const asked = await askOutcome(place, { line, runs, watch }, woken);
  const { code, printed, called, last } = await finishProof(place, { line, runs, parts }, asked);
  const ran = { cwd, lines: printed, exit: code };
  const limit = code === 0 ? null : runs.agent.limit({ cwd, lines: last, exit: code });
  const part = endedPart(started, { code, limit, usage: runs.agent.usage(ran), before, to: parts.iso() });
  parts.keep(part, at);
  return { code, limit, called, part, at, lines: printed, before };
}

/** What a turnover needs besides the place: the job's line, the commit it started on, who ran, how that run ended, the parts and the turnover. */
type TurnArgs = { line: string; start: string | null; runs: Runs; ran: Ran; parts: Parts; turnover: Turnover };

/** The runner's handoff note, every secret masked. */
const runnersNote = ({ files, cwd }: JobPlace, { line, start, turnover }: TurnArgs): string =>
  masked(turnover, runnerNote({ line, log: readFileSync(files.log, 'utf8'), start, git: (args) => turnover.git(cwd, args) }));

/**
 * After a run that hit its account's limit (`ran.limit`): the account is out until the reset the agent
 * gave (an hour, guessed, when it gave none), and the job goes on on the next account with the runner's
 * note, or fails naming why when it changed account `MAX_ACCOUNT_CHANGES` times or no account is left.
 */
function turnOver(place: JobPlace, args: TurnArgs & { limit: Limit; changes: number }): Next {
  const { files, out } = place;
  const { runs, ran, parts, limit, changes } = args;
  const { resetsAt, guessed, next } = outAndNext(place, args, limit.resetsAt, changes);
  parts.keep({ ...ran.part, resetsAt, guessed, note: 'runner' }, ran.at);
  if ('none' in next) {
    say(files, out, `↻ account ${runs.account.id} reached its usage limit: ${next.none}`);
    return { failed: next.none, limit: earliestLimit(args) };
  }
  const note = runnersNote(place, args);
  writeFileSync(handoffPath(files.log), note);
  say(files, out, `↻ account ${runs.account.id} reached its usage limit, out until ${resetsAt}${guessed ? ' (guessed)' : ''}: account ${next.account.id} takes over`);
  return takenOver(args, next, LIMIT_WHY, note);
}

/**
 * The account that ran is out until `given` (an hour from now, guessed, when it is `null` or already past); the account the
 * job goes on on, or why none can: the cap once it changed account `MAX_ACCOUNT_CHANGES` times, else every
 * account out.
 */
function outAndNext({ cwd }: JobPlace, { line, runs, parts, turnover }: TurnArgs, given: string | null, changes: number): { resetsAt: string; guessed: boolean; next: { account: Account; agent: Agent } | { none: string } } {
  const at = Date.parse(parts.iso());
  const guessed = given === null || !(Date.parse(given) > at);
  const resetsAt = guessed ? isoOf(at + GUESSED_RESET_MS) : given;
  turnover.book.markOut(runs.account.id, resetsAt);
  const next = changes >= MAX_ACCOUNT_CHANGES ? { none: CAP_REASON } : nextAccount(turnover, skillOf(line), cwd);
  return { resetsAt, guessed, next };
}

/**
 * The provider limit a job ends on when no account is left to take it over (PRD 2949): the earliest reset among its
 * accounts that are out, guessed when the parts of this job recorded that reset as the runner's guess.
 */
function earliestLimit({ parts, turnover }: TurnArgs): JobLimit {
  const resets = turnover.accounts.flatMap((account) => {
    const state = turnover.book.stateOf(account.id);
    return state.state === 'out' && state.resetsAt !== null ? [state.resetsAt] : [];
  });
  const earliest = [...resets].sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? parts.iso();
  return { resetsAt: earliest, guessed: parts.record.parts.some((part) => part.resetsAt === earliest && part.guessed === true) };
}

/** The next run: on `next`, its message the takeover line (from the part that ran, because `why`), then the note. */
const takenOver = ({ ran, turnover }: TurnArgs, next: { account: Account; agent: Agent }, why: string, note: string): Next => ({
  runs: { agent: next.agent, account: turnover.seenAs(next.account) },
  handoff: `${takeoverLine({ agent: ran.part.agent, model: ran.part.model, why })}\n\n${note}`,
});

/** The text of `path`, `''` when there is none. */
function textAt(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/**
 * The handoff note of a run stopped for a planned handoff, beside the job's log: the outgoing agent's own,
 * written by resuming its session for one turn of `turnover.noteTurnMs`; the runner's when the run named no
 * session, or the turn failed, ran out of time or wrote nothing. Every secret masked.
 */
async function handoffNote(place: JobPlace, args: TurnArgs & { why: string }): Promise<{ note: string; by: 'agent' | 'runner' }> {
  const { cwd, files, out, env } = place;
  const { line, runs, ran, turnover, why } = args;
  const path = handoffPath(files.log);
  rmSync(path, { force: true });
  const session = runs.agent.session({ cwd, lines: ran.lines, exit: ran.code });
  let by: 'agent' | 'runner' = 'runner';
  if (session !== null) {
    say(files, out, `↻ account ${runs.account.id} writes its handoff note`);
    const command = runs.agent.resume({ line, cwd, plugin: place.plugin }, runs.account, session, notePrompt(path, why));
    const turn = await runOnce({ cwd, files, out, env: runEnv(env, command), agent: runs.agent, command, timeoutMs: turnover.noteTurnMs ?? NOTE_TURN_MS });
    if (turn.code === 0 && textAt(path).trim() !== '') by = 'agent';
  }
  const note = by === 'agent' ? masked(turnover, textAt(path)) : runnersNote(place, args);
  writeFileSync(path, note);
  if (by === 'runner') say(files, out, `↻ the agent wrote no handoff note: the runner wrote it`);
  return { note, by };
}

/** The part of a run stopped for a planned handoff, once its note was written: its end, its note's writer, and the tokens it spent with the note's turn. */
function handedOffPart({ ran, runs, parts }: TurnArgs, cwd: string, ended: 'usage' | 'context', note: 'agent' | 'runner'): JobPart {
  const tokens = tokensSince(runs.agent.usage({ cwd, lines: ran.lines, exit: ran.code })?.tokens ?? null, ran.before?.tokens ?? null);
  return { ...ran.part, to: parts.iso(), ended, note, ...(tokens === null ? {} : { tokens }) };
}

/**
 * A planned handoff on usage: the account is out until the reset its pressure named (an hour, guessed, when
 * it named none), its agent writes the note, and the job goes on on the next account; or it fails naming
 * why when it changed account `MAX_ACCOUNT_CHANGES` times or no account is left.
 */
async function usageHandoff(place: JobPlace, args: TurnArgs & { why: string; resetsAt: string | null; changes: number }): Promise<Next> {
  const { files, out, cwd } = place;
  const { runs, ran, parts, why } = args;
  const { resetsAt, guessed, next } = outAndNext(place, args, args.resetsAt, args.changes);
  if ('none' in next) {
    parts.keep({ ...ran.part, ended: 'usage', resetsAt, guessed }, ran.at);
    say(files, out, `↻ account ${runs.account.id} hands off, ${why}: ${next.none}`);
    return { failed: next.none, limit: earliestLimit(args) };
  }
  const { note, by } = await handoffNote(place, args);
  parts.keep({ ...handedOffPart(args, cwd, 'usage', by), resetsAt, guessed }, ran.at);
  say(files, out, `↻ account ${runs.account.id} hands off, ${why}, out until ${resetsAt}${guessed ? ' (guessed)' : ''}: account ${next.account.id} takes over`);
  return takenOver(args, next, why, note);
}

/** A planned handoff on context: the agent writes the note, and a fresh session of the same account goes on; or the job fails once it opened `MAX_FRESH_SESSIONS`. */
async function freshSession(place: JobPlace, args: TurnArgs & { why: string; fresh: number }): Promise<Next> {
  const { files, out, cwd } = place;
  const { runs, ran, parts, why, fresh } = args;
  if (fresh >= MAX_FRESH_SESSIONS) {
    parts.keep({ ...ran.part, ended: 'context' }, ran.at);
    say(files, out, `↻ account ${runs.account.id} hands off, ${why}: ${FRESH_CAP_REASON}`);
    return { failed: FRESH_CAP_REASON };
  }
  const { note, by } = await handoffNote(place, args);
  parts.keep(handedOffPart(args, cwd, 'context', by), ran.at);
  say(files, out, `↻ account ${runs.account.id} hands off, ${why}: a fresh session on the same account takes over`);
  return { runs, handoff: `${takeoverLine({ agent: ran.part.agent, model: ran.part.model, why })}\n\n${note}` };
}

/** What follows a run: the wall's turnover, a planned handoff, or nothing (`null`: the job ends on the run's code). Counts the account changes and fresh sessions it makes. */
async function afterRun(place: JobPlace, args: TurnArgs, counts: { changes: number; fresh: number }): Promise<Next | null> {
  const { limit, called } = args.ran;
  if (limit !== null) {
    const next = turnOver(place, { ...args, limit, changes: counts.changes });
    if ('runs' in next) counts.changes += 1;
    return next;
  }
  if (called === null) return null;
  if (called.ended === 'context') {
    const next = await freshSession(place, { ...args, why: called.why, fresh: counts.fresh });
    if ('runs' in next) counts.fresh += 1;
    return next;
  }
  const next = await usageHandoff(place, { ...args, why: called.why, resetsAt: called.resetsAt, changes: counts.changes });
  if ('runs' in next) counts.changes += 1;
  return next;
}

/** The commit the job's worktree starts on, which the runner's note counts commits from; `null` when git cannot say. */
function startOf(turnover: Turnover, cwd: string): string | null {
  const head = (turnover.git(cwd, ['rev-parse', 'HEAD']) ?? '').trim();
  return head === '' ? null : head;
}

/** Who runs the job's first part: `first`, unless it cannot be readied in the worktree (a Codex or OpenCode instance without the kit's skills); then the next account, or the reason none can. */
function opening({ cwd, files, out }: JobPlace, first: Runs, turnover: Turnover, skill: string | null): { runs: Runs } | { failed: string } {
  const account = turnover.accounts.find((each) => each.id === first.account.id);
  const why = account === undefined ? null : turnover.prepare?.(account, cwd) ?? null;
  if (why === null) return { runs: first };
  say(files, out, `↻ account ${first.account.id} is unusable: ${why}`);
  const next = nextAccount(turnover, skill, cwd);
  if ('none' in next) return { failed: next.none };
  say(files, out, `↻ account ${next.account.id} takes the job`);
  return { runs: { agent: next.agent, account: turnover.seenAs(next.account) } };
}

/**
 * The job's runs, from `first`: one, unless `turnover` is given and a run ends on its account's usage
 * limit or its pressure calls for a planned handoff; the job then carries on on the next account, or on a
 * fresh session of the same one, with the handoff note, within the caps. Every run is a part, written to
 * the parts file as it starts and as it ends. Answers the last run's exit code, never 0 for a job its
 * turnover failed.
 */
async function runParts(place: JobPlace, first: Runs, turnover: Turnover | undefined): Promise<number> {
  writeFileSync(rawLogPath(place.files.log), '');
  const line = readFileSync(place.files.line, 'utf8').replace(/\n$/, '');
  const parts = partsOf(place.files.log, turnover === undefined ? Date.now : turnover.now);
  if (turnover === undefined) return (await runPart(place, { line, runs: first, handoff: undefined, parts, turnover })).code;
  const opened = opening(place, first, turnover, skillOf(line));
  if ('failed' in opened) {
    parts.fail(opened.failed);
    return 1;
  }
  return carryOn(place, { line, start: startOf(turnover, place.cwd), parts, turnover }, opened.runs);
}

/** The runs of a job with a turnover, from `first`, each followed by what `afterRun` calls for, until one ends the job. */
async function carryOn(place: JobPlace, job: Omit<TurnArgs, 'runs' | 'ran'>, first: Runs): Promise<number> {
  let runs = first;
  let handoff: string | undefined;
  const counts = { changes: 0, fresh: 0 };
  for (;;) {
    const ran = await runPart(place, { line: job.line, runs, handoff, parts: job.parts, turnover: job.turnover });
    const next = await afterRun(place, { ...job, runs, ran }, counts);
    if (next === null) return ran.code;
    if ('failed' in next) {
      job.parts.fail(next.failed, next.limit);
      return ran.code === 0 ? 1 : ran.code;
    }
    ({ runs, handoff } = next);
  }
}

/**
 * The job's run in `cwd`: an acceptance line (PRD 2898 s8) runs as plain code, its own checkout and install
 * first (./acceptance.ts); any other, the install when there is a lockfile, then the run of `account` through
 * `agent` (the fallback agent's one account, unless given), turning over to the next of `turnover`'s
 * accounts at the wall, or before it, when given. Writes the exit code last. `env`, when given, is the
 * variables every run starts with in place of the runner's own; `plugin`, when given, the Omni plugin every
 * run loads (bug #3620); `bugCheck`, when given, what a bug fix that says `pr-opened` is checked with.
 */
export async function runJobProcess({ cwd, files, out, env, agent = fallbackAgent(), account = fallbackAccount(), turnover, plugin, bugCheck }: {
  cwd: string;
  files: JobFiles;
  out: Out;
  env?: Readonly<Record<string, string>>;
  agent?: Agent;
  account?: AgentAccount;
  turnover?: Turnover | undefined;
  plugin?: string | undefined;
  bugCheck?: CheckBug | undefined;
}): Promise<number> {
  const line = readFileSync(files.line, 'utf8').trim();
  if (checkRunnerLine(line).ok && skillOf(line) === ACCEPTANCE_SKILL) {
    // The e2e fallback (PRD 2898 s8) runs no agent: it checks its commit out, installs and runs the scenarios itself.
    const ran = await runAcceptance(line, { cwd, log: files.log, out, env: env ?? processEnv() });
    writeFileSync(files.exit, `${String(ran)}\n`);
    return ran;
  }
  let code = 0;
  if (existsSync(join(cwd, LOCKFILE))) {
    appendFileSync(files.log, '$ pnpm install --frozen-lockfile\n');
    code = await run('pnpm', ['install', '--frozen-lockfile'], { cwd, stdin: null, log: files.log, out, env });
  }
  if (code === 0) code = await runParts({ cwd, files, out, env, plugin, bugCheck }, { agent, account }, turnover);
  writeFileSync(files.exit, `${String(code)}\n`);
  return code;
}

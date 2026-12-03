// The lead's wave (PRD omni-loop-36 s6): `/omni:ultra-yolo`, with sub-sessions on, builds each wave
// through one sub-session per target repository that has slices in it, all started at once, then
// waits for every one of them before it relays, adopts and ticks.
//
// - `runLeadWave(wave, deps)` opens the sub-sessions through one `Opener` (the port of `./opener.ts`),
//   the cap split by `splitCap` (`./cap.ts`): the repositories past the cap wait, and each one that
//   ends hands its share to the next waiting one. Before it opens one it refuses a folder outside the
//   target's checkout (`folderRefusal`, AC-10) or a checkout that is not there, and that repository's
//   slices fail. It then follows each sub-session through its transcript and its result file
//   (`./result.ts`) and prints one line per event:
//   `wave 2 · <repo>: sub-session opened in <opener>`, `<repo>: s3 merged, s4 left open (gate)`,
//   `<repo>: taken over by <login>`, `<repo>: done`, `<repo>: failed · <why>`.
// - A sub-session fails (AC-6) when its opener says it ended with no result file that reads (the line
//   then ends on what its agent last wrote, which is why it stopped: `after it wrote: Failed to
//   authenticate`), or when
//   its transcript gains no line for `staleMs` (`limits.claimStaleMinutes`): its slices count as
//   failed slices (`failedResult`), whose claims go stale for the next wave to retry.
// - Taken over (AC-5): a line in its transcript the lead did not send (`takenOverBy`) marks it
//   `taken over by <login>`. From then on it has no time limit, and the lead waits for its result file
//   whatever its opener says, so nothing is merged or relayed for it until that file is written.
// - It returns one wave result (`mergeResults`) once every sub-session ended (AC-3), in the order the
//   repositories were given.
// - Opening, following, the take-over and the stale limit are `followSubSessions`, which any round
//   of sub-sessions shares: the wave reads result files through it, the planning round of PRD
//   omni-loop-37 (`./plan-lead.ts`) reads plan parts.
//
// The result folder is one both sides compute (`waveResultDir`), so the sub-session's first message
// (`firstMessage`) needs no path in it. The environment is read from the source a command hands in,
// never from the process (`openerEnvOf`).
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runnerJobOf } from '../env/read.ts';
import type { EnvSource } from '../env/read.ts';
import { SliceIdSchema } from '../ids.ts';
import type { PrdNumber, ProductPrdId, SliceId } from '../ids.ts';
import type { Slice } from '../types.ts';
import { messageOf } from '../narrow.ts';
import { splitCap } from './cap.ts';
import { folderRefusal, takenOverBy } from './opener.ts';
import type { Opener, OpenerEnv, OpenerKind, SubSessionHandle, SubSessionStart, TranscriptLine } from './opener.ts';
import { failedResult, mergeResults, readResult, resultPath } from './result.ts';
import type { SubSessionResult, WaveResult } from './result.ts';

/** One target repository of the wave: its slices, its checkout, the folder its sub-session starts in, and the kit it runs. */
export type LeadRepo = { repo: string; slices: SliceId[]; checkout: string; folder: string; kit: string };

/** The wave the lead builds: its PRD and number, its repositories, the agent cap, and where results are written. */
export type LeadWave = {
  prd: PrdNumber | ProductPrdId;
  wave: number;
  repos: readonly LeadRepo[];
  /** `limits.parallelSteps`: the most slice agents running at once for this lead. */
  cap: number;
  /** The folder each sub-session writes its result under (`resultPath`). */
  resultDir: string;
  /** `limits.claimStaleMinutes`, in milliseconds: a transcript silent this long fails its sub-session. */
  staleMs: number;
  /** How long the lead waits between two looks; 15 seconds unless given. */
  pollMs?: number | undefined;
};

/** What the lead runs with: the opener, the clock, a wait, and where its lines go. */
export type LeadDeps = {
  opener: Opener;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  print: (line: string) => void;
  /**
   * Whether the sub-session has ended, when its opener can tell (a headless process exited, a child
   * job finished); absent, only the stale limit ends one that writes no result.
   */
  ended?: ((handle: SubSessionHandle) => Promise<boolean>) | undefined;
};

/** How each repository's sub-session ended. */
export type LeadEnding = { repo: string; state: 'done' | 'failed' | 'not opened'; takenOverBy: string | null; why: string | null };

/** The wave's one result, and how each repository's sub-session ended, in the order given. */
export type LeadOutcome = { result: WaveResult; endings: LeadEnding[] };

const DEFAULT_POLL_MS = 15_000;

/** The folder a wave's sub-sessions write their results under: the lead and each sub-session compute the same one. */
export function waveResultDir(prd: PrdNumber | ProductPrdId, wave: number, base: string = tmpdir()): string {
  return join(base, 'omni-sub-sessions', String(prd), `wave-${String(wave)}`);
}

/**
 * Where the lead runs, from the environment a command was handed: the runner job (`OMNI_JOB`), the
 * terminal program (`TERM_PROGRAM`) and tmux (`TMUX`). No T3 thread is read: T3 names no variable a
 * session can tell itself by yet, so a lead in T3 opens T3 threads through `omni session opener t3`.
 */
export function openerEnvOf(source: EnvSource): OpenerEnv {
  const value = (name: string): string | null => {
    const text = source[name]?.trim() ?? '';
    return text === '' ? null : text;
  };
  return { job: runnerJobOf(source)?.job ?? null, t3Thread: null, termProgram: value('TERM_PROGRAM'), tmux: value('TMUX') };
}

/** The kit a target installs, from its checkout's root. */
const TARGET_KIT = join('.omni-loop', 'bin', 'omni.mjs');

/** The kit a sub-session in `checkout` runs: the target's own when it has one, else the lead's by its absolute path. */
export function targetKit(checkout: string, where: Pick<WaveWhere, 'leadKit' | 'hasKit'>): string {
  const own = join(checkout, TARGET_KIT);
  return where.hasKit(own) ? own : resolve(where.leadKit);
}

/**
 * The lead's clone of `repo` (`owner/name`) for `prd`, where `/omni:ultra-yolo` put it: `<worktrees>/targets/<name>@<prd>`
 * of the plan repository at `root`, or, on a runner (`job` set, `OMNI_JOB`), `<worktrees>/targets/job-<job>/<name>`, the
 * job's own folder (bug #3465).
 */
export function targetCheckout(where: { root: string; worktrees: string; job: string | null }, repo: string, prd: PrdNumber | ProductPrdId): string {
  const name = repo.slice(repo.indexOf('/') + 1);
  const targets = resolve(where.root, where.worktrees, 'targets');
  return where.job === null ? join(targets, `${name}@${String(prd)}`) : join(targets, `job-${where.job}`, name);
}

/** Where the lead finds each target: the plan repository's root and worktrees folder, the runner job it runs in (null off a runner), its own kit, and whether a checkout has a kit. */
export type WaveWhere = { root: string; worktrees: string; job: string | null; leadKit: string; hasKit: (file: string) => boolean };

/**
 * The repositories of wave `wave` of a plan, in the plan's order, each with its slices of that wave:
 * its checkout is {@link targetCheckout}'s, the clone
 * `/omni:ultra-yolo` set up on the target's feature branch, and the sub-session starts there. It runs
 * the target's own kit when the checkout has one, else the lead's by its absolute path. A row naming
 * no repository names no target, and is left out.
 */
export function waveRepos(slices: readonly Slice[], prd: PrdNumber | ProductPrdId, wave: number, where: WaveWhere): LeadRepo[] {
  const repos = new Map<string, LeadRepo>();
  for (const slice of slices) {
    const id = SliceIdSchema.safeParse(slice.id);
    if (slice.wave !== wave || slice.repo === null || !id.success) continue;
    let repo = repos.get(slice.repo);
    if (repo === undefined) {
      const checkout = targetCheckout(where, slice.repo, prd);
      repo = { repo: slice.repo, slices: [], checkout, folder: checkout, kit: targetKit(checkout, where) };
      repos.set(slice.repo, repo);
    }
    repo.slices.push(id.data);
  }
  return [...repos.values()];
}

/** `s3 merged, s4 left open (gate), s5 failed (silent)`: a result's slices, in its order. */
export function slicesLine(result: SubSessionResult): string {
  return result.slices
    .map(({ slice, status, reason }) => {
      if (status === 'merged') return `${slice} merged`;
      return `${slice} ${status === 'open' ? 'left open' : 'failed'} (${reason})`;
    })
    .join(', ');
}

/** One sub-session the lead opens: its repository, its target's checkout, the folder it starts in, and its start once its cap is known. */
export type FollowSession = { repo: string; checkout: string; folder: string; start: (cap: number) => SubSessionStart };

/** What the lead reads of a sub-session's output at one look: its value once written, nothing yet, or why it does not read. */
export type FollowReading<T> = { value: T } | { missing: true } | { invalid: string };

/** How a sub-session ended: its value when it wrote one that reads, else why not. */
export type FollowEnding<T> = { repo: string; state: 'done' | 'failed' | 'not opened'; takenOverBy: string | null; why: string | null; value: T | null };

/** A round of sub-sessions the lead opens and follows until each one ended: a wave's, or a planning round's. */
export type FollowRound<T> = {
  sessions: readonly FollowSession[];
  /** `limits.parallelSteps`: the most agents running at once for this lead. */
  cap: number;
  /** `limits.claimStaleMinutes`, in milliseconds: a transcript silent this long fails its sub-session. */
  staleMs: number;
  /** How long the lead waits between two looks; 15 seconds unless given. */
  pollMs?: number | undefined;
  /** Why one that ended wrote nothing that reads: `it ended without a result file`. */
  noOutput: string;
  /** Forgets what an earlier run of the same sub-session left, before it opens. */
  clear: (repo: string) => void;
  /** Reads the sub-session's output once. */
  read: (repo: string) => FollowReading<T>;
  /** The lead's lines: opened, done (every line it prints), failed, and not opened (`why` already names the repository). */
  lines: {
    opened: (repo: string, kind: OpenerKind) => string;
    done: (repo: string, value: T) => string[];
    failed: (repo: string, why: string) => string;
    notOpened: (why: string) => string;
  };
};

type Running = {
  session: FollowSession;
  cap: number;
  handle: SubSessionHandle;
  seen: number;
  lastActive: number;
  takenOverBy: string | null;
  invalid: string | null;
  /** What its agent last wrote, as `lastWords` puts it. */
  lastWords: string;
};

const minutes = (ms: number): string => `${String(Math.round(ms / 60_000))} min`;

/** The most of a sub-session's last words the lead repeats. */
const LAST_WORDS = 200;

/** `, after it wrote: <first line>` of the last words the session's agent wrote, or nothing when it wrote none. */
function lastWords(transcript: readonly TranscriptLine[]): string {
  const said = transcript.findLast((line) => 'agent' in line.from && !line.text.startsWith('tool: ') && line.text.trim() !== '');
  const first = said?.text.split('\n').map((line) => line.trim()).find((line) => line !== '');
  return first === undefined ? '' : `, after it wrote: ${first.slice(0, LAST_WORDS)}`;
}

/**
 * Opens a round's sub-sessions through one opener, the cap split by `splitCap` (those past it wait
 * for a share to free up), follows each through its transcript and its output, and returns how each
 * ended, in the order given. A folder outside its checkout, or a checkout that is not there, is not
 * opened; one that ends with no output that reads, or stays silent past `staleMs`, fails; one a person
 * took over has no time limit.
 */
export async function followSubSessions<T>(round: FollowRound<T>, deps: LeadDeps): Promise<FollowEnding<T>[]> {
  const { sessions, staleMs, lines } = round;
  const pollMs = round.pollMs ?? DEFAULT_POLL_MS;
  const { opener, now, sleep, print } = deps;
  const ended = new Map<string, FollowEnding<T>>();
  const running: Running[] = [];
  let waiting = sessions;
  let free = round.cap;

  const fail = (repo: string, why: string, state: 'failed' | 'not opened'): void => {
    print(state === 'failed' ? lines.failed(repo, why) : lines.notOpened(why));
    ended.set(repo, { repo, state, takenOverBy: null, why, value: null });
  };

  const open = async (session: FollowSession, cap: number): Promise<boolean> => {
    const { repo } = session;
    const refusal = folderRefusal(repo, session.folder, session.checkout);
    if (refusal !== null) {
      fail(repo, refusal, 'not opened');
      return false;
    }
    if (!existsSync(session.folder)) {
      fail(repo, `${repo}: not opened: ${session.folder} does not exist`, 'not opened');
      return false;
    }
    round.clear(repo);
    let opened: Awaited<ReturnType<Opener['open']>>;
    try {
      opened = await opener.open(session.start(cap));
    } catch (error) {
      opened = { refused: messageOf(error) };
    }
    if ('refused' in opened) {
      const why = opened.refused.startsWith(`${repo}: `) ? opened.refused : `${repo}: not opened: ${opened.refused}`;
      fail(repo, why, 'not opened');
      return false;
    }
    print(lines.opened(repo, opener.kind));
    running.push({ session, cap, handle: opened, seen: 0, lastActive: now(), takenOverBy: null, invalid: null, lastWords: '' });
    return true;
  };

  const openWaiting = async (): Promise<void> => {
    while (free > 0 && waiting.length > 0) {
      const split = splitCap(waiting.map((session) => session.repo), free);
      waiting = sessions.filter((session) => split.waiting.includes(session.repo));
      free = 0;
      for (const share of split.open) {
        const session = sessions.find((one) => one.repo === share.repo);
        if (session === undefined) continue;
        if (!(await open(session, share.cap))) free += share.cap;
      }
    }
  };

  /** Reads the sub-session's output: `true` once it holds a value that reads, which ends it; else keeps why it does not read. */
  const settled = (one: Running): boolean => {
    const { repo } = one.session;
    const read = round.read(repo);
    if ('missing' in read) {
      one.invalid = null;
      return false;
    }
    if ('invalid' in read) {
      one.invalid = read.invalid;
      return false;
    }
    for (const line of lines.done(repo, read.value)) print(line);
    ended.set(repo, { repo, state: 'done', takenOverBy: one.takenOverBy, why: null, value: read.value });
    return true;
  };

  /** Reads the transcript once: a new line keeps it alive, and the first line a person wrote marks it taken over. */
  const follow = async (one: Running): Promise<void> => {
    let transcript: TranscriptLine[];
    try {
      transcript = await opener.transcript(one.handle);
    } catch {
      return; // A transcript that does not read this time counts as no new line.
    }
    if (transcript.length > one.seen) {
      one.seen = transcript.length;
      one.lastActive = now();
      one.lastWords = lastWords(transcript);
    }
    const by = one.takenOverBy === null ? takenOverBy(transcript) : null;
    if (by === null) return;
    one.takenOverBy = by;
    print(`${one.session.repo}: taken over by ${by}`);
  };

  /** Whether its opener says it ended; no check, or one that fails, reads as not ended. */
  const hasEnded = async (one: Running): Promise<boolean> => {
    if (deps.ended === undefined) return false;
    return deps.ended(one.handle).catch(() => false);
  };

  /** Looks at one sub-session once: its output, its transcript, its ending and its silence. `true` once it ended. */
  const look = async (one: Running): Promise<boolean> => {
    if (settled(one)) return true;
    await follow(one);
    if (one.takenOverBy !== null) return false;
    if (await hasEnded(one)) {
      // It may have written its output just before it ended.
      if (settled(one)) return true;
      fail(one.session.repo, `${one.invalid ?? round.noOutput}${one.lastWords}`, 'failed');
      return true;
    }
    const silent = now() - one.lastActive;
    if (silent <= staleMs) return false;
    const why = `silent for ${minutes(silent)}`;
    fail(one.session.repo, one.invalid === null ? why : `${why}; ${one.invalid}`, 'failed');
    return true;
  };

  await openWaiting();
  while (running.length > 0) {
    await sleep(pollMs);
    for (const one of [...running]) {
      if (!(await look(one))) continue;
      running.splice(running.indexOf(one), 1);
      free += one.cap;
    }
    await openWaiting();
  }
  return sessions.map((session) => ended.get(session.repo)).filter((one): one is FollowEnding<T> => one !== undefined);
}

/** The lead's wave: opens, follows and ends each repository's sub-session, then merges their results into one. */
export async function runLeadWave(wave: LeadWave, deps: LeadDeps): Promise<LeadOutcome> {
  const { prd, resultDir } = wave;
  const repos = wave.repos.filter((repo) => repo.slices.length > 0);
  const fileOf = (repo: string): string => resultPath(resultDir, repo);
  const endings = await followSubSessions<SubSessionResult>(
    {
      sessions: repos.map((repo) => ({
        repo: repo.repo,
        checkout: repo.checkout,
        folder: repo.folder,
        start: (cap) => ({ prd, wave: wave.wave, repo: repo.repo, slices: repo.slices, cap, folder: repo.folder, checkout: repo.checkout, kit: repo.kit }),
      })),
      cap: wave.cap,
      staleMs: wave.staleMs,
      pollMs: wave.pollMs,
      noOutput: 'it ended without a result file',
      clear: (repo) => {
        rmSync(fileOf(repo), { force: true });
      },
      read: (repo) => {
        const read = readResult(fileOf(repo));
        if ('missing' in read) return read;
        if ('invalid' in read) return { invalid: `its result file does not read: ${read.invalid}` };
        const { result } = read;
        if (result.prd !== prd || result.wave !== wave.wave || result.repo !== repo) {
          return { invalid: `its result file is PRD ${String(result.prd)} wave ${String(result.wave)} ${result.repo}` };
        }
        return { value: result };
      },
      lines: {
        opened: (repo, kind) => `wave ${String(wave.wave)} · ${repo}: sub-session opened in ${kind}`,
        done: (repo, result) => [...(result.slices.length > 0 ? [`${repo}: ${slicesLine(result)}`] : []), `${repo}: done`],
        failed: (repo, why) => `${repo}: failed · ${why}`,
        notOpened: (why) => why,
      },
    },
    deps,
  );
  const results = endings.map((ending) => {
    if (ending.value !== null) return ending.value;
    const slices = repos.find((repo) => repo.repo === ending.repo)?.slices ?? [];
    return failedResult({ prd, wave: wave.wave, repo: ending.repo, slices }, ending.why ?? 'failed');
  });
  return {
    result: mergeResults({ prd, wave: wave.wave }, results),
    endings: endings.map(({ repo, state, takenOverBy: by, why }) => ({ repo, state, takenOverBy: by, why })),
  };
}

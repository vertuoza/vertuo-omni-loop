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
// - A sub-session fails (AC-6) when its opener says it ended with no result file that reads, or when
//   its transcript gains no line for `staleMs` (`limits.claimStaleMinutes`): its slices count as
//   failed slices (`failedResult`), whose claims go stale for the next wave to retry.
// - Taken over (AC-5): a line in its transcript the lead did not send (`takenOverBy`) marks it
//   `taken over by <login>`. From then on it has no time limit, and the lead waits for its result file
//   whatever its opener says, so nothing is merged or relayed for it until that file is written.
// - It returns one wave result (`mergeResults`) once every sub-session ended (AC-3), in the order the
//   repositories were given.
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
import type { Opener, OpenerEnv, SubSessionHandle, TranscriptLine } from './opener.ts';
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

/** Where the lead finds each target: the plan repository's root and worktrees folder, its own kit, and whether a checkout has a kit. */
export type WaveWhere = { root: string; worktrees: string; leadKit: string; hasKit: (file: string) => boolean };

/**
 * The repositories of wave `wave` of a plan, in the plan's order, each with its slices of that wave:
 * its checkout is `<worktrees>/targets/<name>@<prd>` of the plan repository, the clone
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
      const name = slice.repo.slice(slice.repo.indexOf('/') + 1);
      const checkout = resolve(where.root, where.worktrees, 'targets', `${name}@${String(prd)}`);
      const own = join(checkout, TARGET_KIT);
      repo = { repo: slice.repo, slices: [], checkout, folder: checkout, kit: where.hasKit(own) ? own : resolve(where.leadKit) };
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

type Running = {
  repo: LeadRepo;
  cap: number;
  handle: SubSessionHandle;
  file: string;
  seen: number;
  lastActive: number;
  takenOverBy: string | null;
  invalid: string | null;
};

type Ended = { result: SubSessionResult; ending: LeadEnding };

const minutes = (ms: number): string => `${String(Math.round(ms / 60_000))} min`;

/** The lead's wave: opens, follows and ends each repository's sub-session, then merges their results into one. */
export async function runLeadWave(wave: LeadWave, deps: LeadDeps): Promise<LeadOutcome> {
  const { prd, resultDir, staleMs } = wave;
  const pollMs = wave.pollMs ?? DEFAULT_POLL_MS;
  const { opener, now, sleep, print } = deps;
  const repos = wave.repos.filter((repo) => repo.slices.length > 0);
  const ended = new Map<string, Ended>();
  const running: Running[] = [];
  let waiting = repos;
  let free = wave.cap;

  const fail = (repo: LeadRepo, why: string, state: 'failed' | 'not opened'): void => {
    print(state === 'failed' ? `${repo.repo}: failed · ${why}` : why);
    ended.set(repo.repo, { result: failedResult({ prd, wave: wave.wave, repo: repo.repo, slices: repo.slices }, why), ending: { repo: repo.repo, state, takenOverBy: null, why } });
  };

  const open = async (repo: LeadRepo, cap: number): Promise<boolean> => {
    const refusal = folderRefusal(repo.repo, repo.folder, repo.checkout);
    if (refusal !== null) {
      fail(repo, refusal, 'not opened');
      return false;
    }
    if (!existsSync(repo.folder)) {
      fail(repo, `${repo.repo}: not opened: ${repo.folder} does not exist`, 'not opened');
      return false;
    }
    const file = resultPath(resultDir, repo.repo);
    rmSync(file, { force: true });
    let opened: Awaited<ReturnType<Opener['open']>>;
    try {
      opened = await opener.open({ prd, wave: wave.wave, repo: repo.repo, slices: repo.slices, cap, folder: repo.folder, checkout: repo.checkout, kit: repo.kit });
    } catch (error) {
      opened = { refused: messageOf(error) };
    }
    if ('refused' in opened) {
      const why = opened.refused.startsWith(`${repo.repo}: `) ? opened.refused : `${repo.repo}: not opened: ${opened.refused}`;
      fail(repo, why, 'not opened');
      return false;
    }
    print(`wave ${String(wave.wave)} · ${repo.repo}: sub-session opened in ${opener.kind}`);
    running.push({ repo, cap, handle: opened, file, seen: 0, lastActive: now(), takenOverBy: null, invalid: null });
    return true;
  };

  const openWaiting = async (): Promise<void> => {
    while (free > 0 && waiting.length > 0) {
      const split = splitCap(waiting.map((repo) => repo.repo), free);
      waiting = repos.filter((repo) => split.waiting.includes(repo.repo));
      free = 0;
      for (const share of split.open) {
        const repo = repos.find((one) => one.repo === share.repo);
        if (repo === undefined) continue;
        if (!(await open(repo, share.cap))) free += share.cap;
      }
    }
  };

  /** Reads the sub-session's result file: `true` once it holds this wave's result, which ends it; else keeps why it does not read. */
  const settled = (session: Running): boolean => {
    const { repo } = session;
    const read = readResult(session.file);
    if ('missing' in read) {
      session.invalid = null;
      return false;
    }
    if ('invalid' in read) {
      session.invalid = `its result file does not read: ${read.invalid}`;
      return false;
    }
    const { result } = read;
    if (result.prd !== prd || result.wave !== wave.wave || result.repo !== repo.repo) {
      session.invalid = `its result file is PRD ${String(result.prd)} wave ${String(result.wave)} ${result.repo}`;
      return false;
    }
    if (result.slices.length > 0) print(`${repo.repo}: ${slicesLine(result)}`);
    print(`${repo.repo}: done`);
    ended.set(repo.repo, { result, ending: { repo: repo.repo, state: 'done', takenOverBy: session.takenOverBy, why: null } });
    return true;
  };

  /** Reads the transcript once: a new line keeps it alive, and the first line a person wrote marks it taken over. */
  const follow = async (session: Running): Promise<void> => {
    let lines: TranscriptLine[];
    try {
      lines = await opener.transcript(session.handle);
    } catch {
      return; // A transcript that does not read this time counts as no new line.
    }
    if (lines.length > session.seen) {
      session.seen = lines.length;
      session.lastActive = now();
    }
    const by = session.takenOverBy === null ? takenOverBy(lines) : null;
    if (by === null) return;
    session.takenOverBy = by;
    print(`${session.repo.repo}: taken over by ${by}`);
  };

  /** Whether its opener says it ended; no check, or one that fails, reads as not ended. */
  const hasEnded = async (session: Running): Promise<boolean> => {
    if (deps.ended === undefined) return false;
    return deps.ended(session.handle).catch(() => false);
  };

  /** Looks at one sub-session once: its result, its transcript, its ending and its silence. `true` once it ended. */
  const look = async (session: Running): Promise<boolean> => {
    if (settled(session)) return true;
    await follow(session);
    if (session.takenOverBy !== null) return false;
    if (await hasEnded(session)) {
      // It may have written its result just before it ended.
      if (settled(session)) return true;
      fail(session.repo, session.invalid ?? 'it ended without a result file', 'failed');
      return true;
    }
    const silent = now() - session.lastActive;
    if (silent <= staleMs) return false;
    const why = `silent for ${minutes(silent)}`;
    fail(session.repo, session.invalid === null ? why : `${why}; ${session.invalid}`, 'failed');
    return true;
  };

  await openWaiting();
  while (running.length > 0) {
    await sleep(pollMs);
    for (const session of [...running]) {
      if (!(await look(session))) continue;
      running.splice(running.indexOf(session), 1);
      free += session.cap;
    }
    await openWaiting();
  }

  const order = repos.map((repo) => ended.get(repo.repo)).filter((one): one is Ended => one !== undefined);
  return { result: mergeResults({ prd, wave: wave.wave }, order.map((one) => one.result)), endings: order.map((one) => one.ending) };
}

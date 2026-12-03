// Where a sub-session opens (PRD omni-loop-36): the `Opener` port every opener sits behind, and the
// pick of one from where the lead runs. A sub-session is a full session of one target repository for
// one wave, started by the lead (`/omni:ultra-yolo`) inside that repository's own checkout.
//
// - `pickOpener(env, override)`: a runner job (`OMNI_JOB`) opens child runner jobs, a T3 thread opens
//   T3 threads, Warp (`TERM_PROGRAM=WarpTerminal`) opens Warp tabs, tmux opens tmux windows, anything
//   else a headless `claude -p`. The person's own setting (`./setting.ts`) wins over all of them.
// - The port: `open` starts the sub-session (or refuses, saying why), `transcript` reads what was
//   written in it, `sent` checks that a message the lead sent reached it. It has no `close`: when a
//   sub-session ends its thread, tab or window stays open, since a person may be reading it.
//
// Pure: the environment is read by the caller through the kit's env module and passed in as
// `OpenerEnv`; nothing here touches a process, a file or the network.
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { PrdNumber, ProductPrdId, SliceId } from '../ids.ts';

/** Every opener, in the order the pick tries them. */
export const OPENER_KINDS = ['runner', 't3', 'warp', 'tmux', 'headless'] as const;
export type OpenerKind = (typeof OPENER_KINDS)[number];

/** The openers a person may set on their machine (`omni session opener`): never the runner, which only a runner job is. */
export const PERSONAL_OPENERS = ['t3', 'warp', 'tmux', 'headless'] as const;
export type PersonalOpener = (typeof PERSONAL_OPENERS)[number];

/**
 * What the pick reads of where the lead runs, each value as the environment holds it (`null`: unset):
 * the runner job's id (`OMNI_JOB`), the T3 thread the lead is, the terminal program
 * (`TERM_PROGRAM`), and tmux's socket (`TMUX`).
 */
export type OpenerEnv = { job: string | null; t3Thread: string | null; termProgram: string | null; tmux: string | null };

/** A lead that runs nowhere in particular: every value unset. */
export const NO_OPENER_ENV: OpenerEnv = { job: null, t3Thread: null, termProgram: null, tmux: null };

const WARP = 'WarpTerminal';

const isSet = (value: string | null): boolean => value !== null && value.trim() !== '';

/** The opener of a lead running in `env`, unless the person set their own (`override`), which wins over all. */
export function pickOpener(env: OpenerEnv, override: PersonalOpener | null): OpenerKind {
  if (override !== null) return override;
  if (isSet(env.job)) return 'runner';
  if (isSet(env.t3Thread)) return 't3';
  if (env.termProgram?.trim() === WARP) return 'warp';
  if (isSet(env.tmux)) return 'tmux';
  return 'headless';
}

/** A personal opener from what a person typed, trimmed and in any case, or `null` when it names none. */
export function parseOpenerKind(text: string): PersonalOpener | null {
  const value = text.trim().toLowerCase();
  return PERSONAL_OPENERS.find((opener) => opener === value) ?? null;
}

/** What the lead hands an opener: the sub-session's PRD, wave, repository, slices and cap, where it opens, and the kit it runs. */
export type SubSessionStart = {
  prd: PrdNumber | ProductPrdId;
  wave: number;
  /** The target repository, `owner/name`. */
  repo: string;
  slices: SliceId[];
  cap: number;
  /** The folder the session starts in: inside `checkout`, always. */
  folder: string;
  /** The target repository's own checkout (its feature branch's worktree). */
  checkout: string;
  /** The `omni` the session runs: the target's own installed kit, else the lead's by its absolute path. */
  kit: string;
  /**
   * The first message, when the sub-session is not a wave's: a planning sub-session (PRD omni-loop-37)
   * gets its `/omni:plan --only` line this way. Absent, `firstMessage` writes the wave's.
   */
  message?: string | undefined;
};

/** An opened sub-session, as its opener names it. */
export type SubSessionHandle = { id: string; opener: OpenerKind; folder: string };

/** Who wrote a transcript line: the lead (its first message), the session's own agent, or a person by login. */
export type TranscriptAuthor = { lead: true } | { agent: true } | { person: string };

/** One line of a sub-session's transcript, `at` in milliseconds since the epoch. */
export type TranscriptLine = { at: number; from: TranscriptAuthor; text: string };

/** The port every opener sits behind. It closes nothing: no thread, tab or window a person may be reading. */
export interface Opener {
  readonly kind: OpenerKind;
  /** Starts the sub-session in `start.folder` and sends it `firstMessage(start)`, or refuses, saying why in one line. */
  open(start: SubSessionStart): Promise<SubSessionHandle | { refused: string }>;
  /** Every line written in the sub-session so far. */
  transcript(handle: SubSessionHandle): Promise<TranscriptLine[]>;
  /** Whether `message`, sent by the lead, reached the sub-session. */
  sent(handle: SubSessionHandle, message: string): Promise<boolean>;
  /** Whether the sub-session has ended, for an opener that can tell: a headless process exited, a child job finished. */
  ended?(handle: SubSessionHandle): Promise<boolean>;
}

/** The line the first message ends on, which tells whoever reads it that they may step in. */
const TAKE_OVER_LINE = 'the lead waits for my result; type here to take over';

/** The sub-session's first message: what it is doing, the command it runs, and that the lead waits for it. */
export function firstMessage(start: SubSessionStart): string {
  const { prd, wave, repo, slices, cap } = start;
  if (start.message !== undefined) return start.message;
  return [
    `PRD ${String(prd)} · wave ${String(wave)} · ${repo} · slices ${slices.join(', ')} · cap ${String(cap)}`,
    `/omni:ultra-wave ${String(prd)} --only ${repo} --cap ${String(cap)}`,
    TAKE_OVER_LINE,
  ].join('\n');
}

/**
 * Why a sub-session of `repo` may not open in `folder`, in the lead's one line, or `null` when `folder`
 * is `checkout` itself or inside it. The plan repository, a parent folder, and a sibling whose name
 * only starts like the checkout's are all outside.
 */
export function folderRefusal(repo: string, folder: string, checkout: string): string | null {
  const path = relative(resolve(checkout), resolve(folder));
  const inside = path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
  return inside ? null : `${repo}: not opened: ${folder} is not inside ${repo}'s checkout`;
}

/** The login of the first person who wrote in the transcript, a message the lead did not send, or `null`. */
export function takenOverBy(lines: readonly TranscriptLine[]): string | null {
  for (const line of lines) if ('person' in line.from) return line.from.person;
  return null;
}

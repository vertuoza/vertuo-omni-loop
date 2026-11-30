import type { Job } from '../runners.contract';
import { statusTone, statusWords } from './model';
import { isLive } from './terminal-model';

// A lead job's child jobs (PRD omni-loop-36 s10, the `runner-terminal` screen). On a runner, `/omni:ultra-yolo` with sub-sessions on
// sends one child job per target repository per wave (`/omni:ultra-wave <prd> --only <owner/repo> --cap <k>`), naming itself as its
// parent. Its terminal lists them, oldest first: each child's repository, its wave, its state and a button to its own log; a child's
// terminal names its lead. Pure, over the board's jobs.
//
// - The wave is not in a child's line: it is read from the lead's own log, whose lines say `wave <w> · <repo>: sub-session opened in
//   <opener>` (kit/lib/sub-session/lead.ts). A repository's children are matched to those lines in order, from the newest, since the
//   kept tail may have lost the oldest; a child with no line left reads no wave.
// - BL-GATE-1: a child still queued, starting or running reads not finished, and so does one the lead's log says was
//   `taken over by <login>` until the lead says that repository is `done` or `failed`.

/** A child job as its lead's terminal lists it. */
export type ChildRow = { id: string; repo: string; wave: number | null; words: string; tone: ReturnType<typeof statusTone>; finished: boolean };

/** A child's lead, as its terminal names it: its id, and its line when the board lists it. */
export type LeadRef = { id: string; line: string | null };

const REPO = String.raw`([\w.-]+\/[\w.-]+)`;
const OPENED = new RegExp(String.raw`wave (\d+) · ${REPO}: sub-session opened in `);
const TAKEN = new RegExp(String.raw`${REPO}: taken over by ([\w-]+)`);
const ENDED = new RegExp(String.raw`${REPO}: (?:done|failed)\b`);

type LeadEvent = { kind: 'opened'; wave: number; repo: string } | { kind: 'taken'; repo: string; login: string } | { kind: 'ended'; repo: string };

function eventOf(line: string): LeadEvent | null {
  const opened = OPENED.exec(line);
  if (opened) return { kind: 'opened', wave: Number(opened[1]), repo: (opened[2] ?? '').toLowerCase() };
  const taken = TAKEN.exec(line);
  if (taken) return { kind: 'taken', repo: (taken[1] ?? '').toLowerCase(), login: taken[2] ?? '' };
  const ended = ENDED.exec(line);
  return ended ? { kind: 'ended', repo: (ended[1] ?? '').toLowerCase() } : null;
}

const eventsOf = (log: string): LeadEvent[] => log.split('\n').map(eventOf).filter((event) => event !== null);

/** The waves the lead's log says it opened each repository's sub-session in, in order. */
export const waveLines = (log: string): { wave: number; repo: string }[] =>
  eventsOf(log).flatMap((event) => (event.kind === 'opened' ? [{ wave: event.wave, repo: event.repo }] : []));

/** Who took the repository's latest sub-session over, by the lead's log, while the lead has not said it ended; else null. */
function takenOverBy(events: readonly LeadEvent[], repo: string): string | null {
  let login: string | null = null;
  for (const event of events) {
    if (event.repo !== repo) continue;
    if (event.kind === 'taken') login = event.login;
    else login = null;
  }
  return login;
}

const byQueued = (a: Pick<Job, 'queuedAt'>, b: Pick<Job, 'queuedAt'>): number => Date.parse(a.queuedAt) - Date.parse(b.queuedAt);

/** The child jobs of `lead` the board lists, oldest first; none for a job that sent none. */
export function childrenOf(lead: Pick<Job, 'id' | 'logTail'>, jobs: readonly Job[], now: Date): ChildRow[] {
  const children = jobs.filter((job) => job.parent === lead.id).sort(byQueued);
  if (children.length === 0) return [];
  const events = eventsOf(lead.logTail);
  const waves = new Map<string, number | null>();
  const repos = new Set(children.map((child) => child.repo.toLowerCase()));
  for (const repo of repos) {
    const its = children.filter((child) => child.repo.toLowerCase() === repo);
    const lines = waveLines(lead.logTail).filter((line) => line.repo === repo);
    its.forEach((child, index) => { waves.set(child.id, lines[lines.length - its.length + index]?.wave ?? null); });
  }
  return children.map((child) => {
    const repo = child.repo.toLowerCase();
    const newest = children.filter((other) => other.repo.toLowerCase() === repo).at(-1)?.id === child.id;
    const taker = newest ? takenOverBy(events, repo) : null;
    const wave = waves.get(child.id) ?? null;
    if (taker !== null) return { id: child.id, repo: child.repo, wave, words: `Taken over by @${taker} · not finished`, tone: 'wait', finished: false };
    const live = isLive(child.status);
    const words = statusWords(child, now);
    return { id: child.id, repo: child.repo, wave, words: live ? `${words} · not finished` : words, tone: statusTone(child.status, child.outcome), finished: !live };
  });
}

/** The lead of a child job; null for a job that has none. */
export function leadOf(job: Pick<Job, 'parent'>, jobs: readonly Pick<Job, 'id' | 'line'>[]): LeadRef | null {
  if (!job.parent) return null;
  const lead = jobs.find((other) => other.id === job.parent);
  return { id: job.parent, line: lead?.line ?? null };
}

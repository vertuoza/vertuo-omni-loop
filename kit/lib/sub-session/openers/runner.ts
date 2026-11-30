// The runner opener (PRD omni-loop-36, s7): on a runner job (`OMNI_JOB`) the lead's sub-session is a
// child job of the lead's own job, on the target repository, so the runner that takes it checks that
// repository out and starts the session there.
//
// - **open:** refuses a folder outside the target's checkout (`folderRefusal`, AC-10), then queues the
//   child (`omni runner send '<line>' --parent <lead job> --repo <owner/repo>`, the runner API's
//   `send`): its line is the repository's part of the wave, `/omni:ultra-wave <prd> --only <repo> --cap <k>`,
//   and its repository is always the target, never the plan repository.
// - **transcript:** the child's log, read page by page from the runner API (`lines`), after the lead's
//   own line. Nobody types into a runner job, so it is never taken over.
// - **The result.** The child runs on another machine, so the file it writes there is out of the lead's
//   reach: it prints its result as record lines (`resultRecordLines`), each well under the 600
//   characters a job's line keeps, and the opener, reading them from the log, writes the result where
//   the lead reads it (`resultPath` in `waveResultDir`). A result it never printed is never written.
// - **No deadlock** (AC-7): a child no slot took within `TAKE_MS` (10 minutes) is cancelled and the
//   repository's part of the wave is built on the lead's machine through `fallback` (a headless
//   session in the target's checkout there). A cancel the page refuses builds nothing here, so one
//   repository is never built twice: the lead keeps waiting for the child, and its stale limit ends it.
// - **ended:** a child that is done, failed or cancelled has ended (`endedOf` hands it to the lead), its
//   last lines read first; one built here ends only by its result or the lead's stale limit.
// - It closes nothing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { JobLinesRead } from '../../runner/api.ts';
import { messageOf } from '../../narrow.ts';
import { folderRefusal } from '../opener.ts';
import type { Opener, SubSessionHandle, SubSessionStart, TranscriptLine } from '../opener.ts';
import { resultPath } from '../result.ts';
import type { SubSessionResult } from '../result.ts';
import { waveResultDir } from '../lead.ts';
import type { PrdNumber, ProductPrdId } from '../../ids.ts';
import { leadSent } from './session.ts';

/** How long a child job may wait for a slot before the lead builds its part itself. */
export const TAKE_MS = 10 * 60_000;

/** The calls the opener makes on the Omni page, with the lead's own sign-in. */
export type RunnerChildren = {
  /** Queues `line` on `repo` as a child of the job `parent`; answers the child's id, or throws with the page's words. */
  send(request: { line: string; repo: string; parent: string }): Promise<{ id: string }>;
  /** The child's status and its lines after sequence number `after`. */
  lines(job: string, after: number): Promise<JobLinesRead>;
  /** Cancels the child; throws with the page's words when it refuses. */
  cancel(job: string): Promise<void>;
};

/** What the runner opener is built with. */
export type RunnerOpenerDeps = {
  children: RunnerChildren;
  /** The lead's own job (`OMNI_JOB`). */
  parent: string;
  /** Where a child no slot took is built instead: a session on the lead's machine, in the target's checkout. */
  fallback: Opener;
  /** The folder a wave's results are written under: `waveResultDir` unless given. */
  resultDir?: ((prd: PrdNumber | ProductPrdId, wave: number) => string) | undefined;
  now?: (() => number) | undefined;
  /** Where the opener says what it did on its own: the fallback. */
  print?: ((line: string) => void) | undefined;
};

/** A runner opener: the port, and whether a child has ended. */
export type RunnerOpener = Opener & { ended(handle: SubSessionHandle): Promise<boolean> };

/** The child job's line: the repository's part of the wave. */
export const childLine = ({ prd, repo, cap }: SubSessionStart): string => `/omni:ultra-wave ${String(prd)} --only ${repo} --cap ${String(cap)}`;

/** The mark a record line of the result carries, then `<part>/<parts> <base64url>`. */
const RECORD = 'omni sub-session';
const RECORD_LINE = /omni sub-session (\d+)\/(\d+) ([A-Za-z0-9_-]+)/;
/** The characters of the result one record line carries: with its mark and a runner's stamp, far under 600. */
const PART_CHARS = 400;

/** The result as record lines, `omni sub-session 1/3 <part>`: what the child prints last, one per line. */
export function resultRecordLines(result: SubSessionResult): string[] {
  const encoded = Buffer.from(JSON.stringify(result), 'utf8').toString('base64url');
  const parts: string[] = [];
  for (let at = 0; at < encoded.length; at += PART_CHARS) parts.push(encoded.slice(at, at + PART_CHARS));
  return parts.map((part, index) => `${RECORD} ${String(index + 1)}/${String(parts.length)} ${part}`);
}

/**
 * The result's JSON text from a log's lines, once every part of the newest one printed arrived, else
 * `null`. A record line is read wherever it sits on its line (after a stamp, inside an `echo`); a part
 * seen twice, or another count of parts, starts a newer result.
 */
export function resultFromLines(texts: readonly string[]): string | null {
  let parts = new Map<number, string>();
  let total = 0;
  let found: string | null = null;
  for (const text of texts) {
    const match = RECORD_LINE.exec(text);
    if (match === null) continue;
    const [, part = '0', of = '0', chunk = ''] = match;
    const index = Number(part);
    const count = Number(of);
    if (count !== total || parts.has(index)) {
      parts = new Map();
      total = count;
    }
    parts.set(index, chunk);
    if (parts.size === total && total > 0) {
      const ordered = Array.from({ length: total }, (_, at) => parts.get(at + 1));
      if (ordered.every((one) => one !== undefined)) found = Buffer.from(ordered.join(''), 'base64url').toString('utf8');
    }
  }
  return found;
}

type Child = {
  start: SubSessionStart;
  sentAt: number;
  cursor: number;
  status: JobLinesRead['status'];
  lines: TranscriptLine[];
  written: string | null;
  /** Once the cancel was tried: the session built here, its refusal, or the cancel's own refusal. */
  instead: { handle: SubSessionHandle } | { refused: string } | { kept: true } | null;
};

const ENDED = new Set<JobLinesRead['status']>(['done', 'failed', 'cancelled']);

/** The runner opener. */
export function runnerOpener(deps: RunnerOpenerDeps): RunnerOpener {
  const now = deps.now ?? Date.now;
  const print = deps.print ?? (() => undefined);
  const resultDir = deps.resultDir ?? ((prd, wave) => waveResultDir(prd, wave));
  const children = new Map<string, Child>();

  const childOf = (handle: SubSessionHandle): Child => {
    const child = children.get(handle.id);
    if (child === undefined) throw new Error(`no child job ${handle.id} was opened here`);
    return child;
  };

  /** Writes the result the child printed, once, where the lead reads it. */
  const writeFound = (child: Child): void => {
    const found = resultFromLines(child.lines.map((line) => line.text));
    if (found === null || found === child.written) return;
    const file = resultPath(resultDir(child.start.prd, child.start.wave), child.start.repo);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${found}\n`);
    child.written = found;
  };

  /** Reads the child's new lines, every page of them. */
  const pull = async (id: string, child: Child): Promise<void> => {
    for (;;) {
      const read = await deps.children.lines(id, child.cursor);
      child.status = read.status;
      for (const line of read.lines) child.lines.push({ at: now(), from: { agent: true }, text: line.text });
      child.cursor = read.lines.at(-1)?.seq ?? child.cursor;
      if (!read.more || read.lines.length === 0) break;
    }
    writeFound(child);
  };

  /** A child still queued past `TAKE_MS`: cancelled, then built here; a refused cancel keeps it. */
  const takeOver = async (id: string, child: Child): Promise<void> => {
    if (child.instead !== null || child.status !== 'queued' || now() - child.sentAt <= TAKE_MS) return;
    const { repo } = child.start;
    try {
      await deps.children.cancel(id);
    } catch (error) {
      child.instead = { kept: true };
      print(`${repo}: no runner took its child job ${id} in 10 min, and its cancel was refused (${messageOf(error)}); still waiting for it`);
      return;
    }
    print(`${repo}: no runner took its child job ${id} in 10 min; cancelled, building it here`);
    let opened: Awaited<ReturnType<Opener['open']>>;
    try {
      opened = await deps.fallback.open(child.start);
    } catch (error) {
      opened = { refused: messageOf(error) };
    }
    if ('refused' in opened) {
      child.instead = { refused: opened.refused };
      print(`${repo}: not built here either: ${opened.refused}`);
      return;
    }
    child.instead = { handle: opened };
  };

  /** Looks at the child once: its lines, then whether a slot took it. */
  const look = async (handle: SubSessionHandle): Promise<Child> => {
    const child = childOf(handle);
    if (child.instead !== null && 'handle' in child.instead) return child;
    await pull(handle.id, child);
    await takeOver(handle.id, child);
    return child;
  };

  return {
    kind: 'runner',
    async open(start) {
      const outside = folderRefusal(start.repo, start.folder, start.checkout);
      if (outside !== null) return { refused: outside };
      const line = childLine(start);
      let queued: { id: string };
      try {
        queued = await deps.children.send({ line, repo: start.repo, parent: deps.parent });
      } catch (error) {
        return { refused: `${start.repo}: not opened in runner: ${messageOf(error)}` };
      }
      const at = now();
      children.set(queued.id, { start, sentAt: at, cursor: 0, status: 'queued', lines: [{ at, from: { lead: true }, text: line }], written: null, instead: null });
      return { id: queued.id, opener: 'runner', folder: start.folder };
    },
    async transcript(handle) {
      const child = await look(handle);
      if (child.instead === null || !('handle' in child.instead)) return [...child.lines];
      return [...child.lines, ...(await deps.fallback.transcript(child.instead.handle))];
    },
    sent: (handle, message) => Promise.resolve(leadSent(childOf(handle).lines, message)),
    async ended(handle) {
      const child = await look(handle);
      if (child.instead !== null && 'refused' in child.instead) return true;
      if (child.instead !== null && 'handle' in child.instead) return false;
      return ENDED.has(child.status);
    },
  };
}

/** Whether an opener can tell that a sub-session ended: the runner opener's `ended`, else none. */
export function endedOf(opener: Opener): ((handle: SubSessionHandle) => Promise<boolean>) | undefined {
  if (!isRunnerOpener(opener)) return undefined;
  return (handle) => opener.ended(handle);
}

const isRunnerOpener = (opener: Opener): opener is RunnerOpener => 'ended' in opener && typeof opener.ended === 'function';

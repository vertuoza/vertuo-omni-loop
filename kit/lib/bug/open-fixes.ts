// PRD 3606: the open pull requests `omni bug` searches again, so that the **Open pull requests** line of a
// fix's body is checked and not only reported. Pure: it takes what one `gh pr list --state open` read
// returned (through an injected reader) and the body's text, and runs no command. A hit is an open pull
// request that names the issue's number, names its ticket key, or changes a production file the fix
// changes; every hit must be named on the line as `#<m>`. The pull request being graded never counts.
import { z } from 'zod';
import type { IssueNumber } from '../ids.ts';
import { bodyLine } from './evidence.ts';

/** The most pull requests one read returns: a repository with more is not judged. */
const OPEN_PULL_LIMIT = 1000;

const OpenPullsSchema = z.array(
  z.object({
    number: z.number().int(),
    title: z.string().optional().default(''),
    body: z.string().nullable().optional(),
    headRefName: z.string().optional().default(''),
    files: z.array(z.object({ path: z.string() })).optional().default([]),
  }),
);

/** One open pull request, as the read gives it. */
export type OpenPull = { number: number; title: string; body: string; head: string; files: string[] };

/** What a read of the open pull requests gave: the pull requests, or why they could not be read. */
export type OpenPulls = { kind: 'read'; pulls: OpenPull[] } | { kind: 'unread'; why: string };

/** The injected read: the text `gh pr list --state open --json …` printed; it throws when gh fails. */
export type OpenPullReader = () => string;

/** The first line of a failure: gh's own words when it printed any. */
function firstLine(error: unknown): string {
  const stderr = typeof error === 'object' && error !== null && 'stderr' in error ? String(error.stderr).trim() : '';
  const said = stderr || (error instanceof Error ? error.message : '');
  return said.split('\n')[0] || 'gh failed';
}

/** Reads the open pull requests through `read`; `unread` with the reason on a failure, an answer that is not a list, or a read cut at the limit. */
export function readOpenPulls(read: OpenPullReader): OpenPulls {
  let text: string;
  try {
    text = read();
  } catch (error) {
    return { kind: 'unread', why: `gh failed: ${firstLine(error)}` };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: 'unread', why: 'gh failed: its answer was not JSON' };
  }
  const parsed = OpenPullsSchema.safeParse(json);
  if (!parsed.success) return { kind: 'unread', why: 'gh failed: its answer was not a list of pull requests' };
  if (parsed.data.length >= OPEN_PULL_LIMIT) return { kind: 'unread', why: `more than ${OPEN_PULL_LIMIT - 1} open pull requests: one read returns at most ${OPEN_PULL_LIMIT}` };
  return {
    kind: 'read',
    pulls: parsed.data.map((pull) => ({ number: pull.number, title: pull.title, body: pull.body ?? '', head: pull.headRefName, files: pull.files.map((file) => file.path) })),
  };
}

/** The ticket keys (`<LETTERS>-<digits>`) of a text, in order, once each. */
export function ticketKeys(text: string): string[] {
  return [...new Set([...text.matchAll(/(?<![A-Za-z0-9])([A-Z]+-\d+)(?![A-Za-z0-9])/g)].map((found) => found[1] ?? ''))];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the search is given: the body, the issue, its keys, the production files the fix changes, and the pull request to leave out. */
export type OpenFixesInput = {
  body: string;
  issue: IssueNumber;
  keys: readonly string[];
  /** The production files the range changes (no test file, no record). */
  changed: readonly string[];
  /** The number of the pull request being graded, when known. */
  pull?: number | undefined;
  /** The current branch: a pull request whose head it is never counts. */
  branch?: string | undefined;
  opened: OpenPulls;
};

/** Why `found` is on this defect, in the words of the fault: it names the issue, names a key, or changes a file of the fix; `undefined` when it is not. */
function reason(found: OpenPull, { issue, keys, changed }: Pick<OpenFixesInput, 'issue' | 'keys' | 'changed'>): string | undefined {
  const text = `${found.title}\n${found.body}`;
  if (new RegExp(`(?<![\\w/])#${issue}(?!\\d)|/issues/${issue}(?!\\d)`).test(text)) return 'names this issue';
  const key = keys.find((candidate) => new RegExp(`(?<![A-Za-z0-9])${escape(candidate)}(?![A-Za-z0-9])`).test(text));
  if (key !== undefined) return `names ${key}`;
  const file = changed.find((path) => found.files.includes(path));
  return file === undefined ? undefined : `changes ${file}`;
}

/** An open pull request on the defect, and why: it names the issue, names a key, or changes a file. */
export type OpenFixHit = { number: number; title: string; why: string };

/**
 * The open pull requests of `pulls` on the defect, in the order read (bug #3627: the search `omni bug
 * open-fixes` runs before the branch, by the rule the **Open pull requests** line is graded by). The pull
 * request being graded, and any whose head is the current branch, never count.
 */
export function openFixHits({ pulls, pull, branch, ...on }: Pick<OpenFixesInput, 'issue' | 'keys' | 'changed' | 'pull' | 'branch'> & { pulls: readonly OpenPull[] }): OpenFixHit[] {
  const own = (found: OpenPull): boolean => found.number === pull || (branch !== undefined && branch !== '' && found.head === branch);
  return pulls.flatMap((found) => {
    const why = own(found) ? undefined : reason(found, on);
    return why === undefined ? [] : [{ number: found.number, title: found.title, why }];
  });
}

/** Every fault of the **Open pull requests** line: a hit it does not name, or the search that could not be read. */
export function openFixFaults({ body, opened, ...on }: OpenFixesInput): string[] {
  if (opened.kind === 'unread') return [`**Open pull requests** was not judged: ${opened.why}`];
  const line = bodyLine(body, 'Open pull requests') ?? '';
  const named = (number: number): boolean => new RegExp(`#${number}(?!\\d)|/pull/${number}(?!\\d)`).test(line);
  return openFixHits({ ...on, pulls: opened.pulls })
    .filter((hit) => !named(hit.number))
    .map(({ number, title, why }) => `**Open pull requests** does not name #${number} (${title}), an open pull request that ${why}: read it, then stop on stop rule 9 or say on the line why it is not the same defect`);
}

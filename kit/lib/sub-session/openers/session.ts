// What the local openers share (PRD omni-loop-36, s5): the kit a sub-session runs, the refusal of a
// folder outside the target's checkout, and the Claude sessions that the tmux, Warp and headless
// openers start.
//
// - **The kit.** A sub-session runs the target's own installed kit (`.omni-loop/bin/omni.mjs` in its
//   checkout) when it has one, else the lead's by its absolute path, given to the session as
//   `OMNI_KIT`; it reads nothing of the plan repository.
// - **The folder.** Every opener refuses a folder outside the target's checkout (`folderRefusal`), and
//   a kit that is not an absolute path, before it starts anything.
// - **A Claude session** is started with its own id (`--session-id`), so its transcript is one known
//   file: `<projects>/<the folder, as Claude names it>/<id>.jsonl`. Its first user message is the
//   lead's (the first message); any later message a person typed is that person's, named by `person`;
//   what Claude wrote, its tool calls included, is the agent's. A transcript not yet written reads as
//   no line.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { field } from '../../ask/schema.ts';
import { projectFolder } from '../../runner/tokens.ts';
import { folderRefusal } from '../opener.ts';
import type { SubSessionStart, TranscriptAuthor, TranscriptLine } from '../opener.ts';

/** The variable a sub-session reads the `omni` it runs from. */
export const KIT_VARIABLE = 'OMNI_KIT';

/** The kit's entry in a repository that installed it. */
const OWN_KIT = ['.omni-loop', 'bin', 'omni.mjs'];

/** The `omni` a sub-session of `checkout` runs: the target's own installed kit, else `leadKit`, the lead's, by its absolute path. */
export function sessionKit(checkout: string, leadKit: string, exists: (path: string) => boolean): string {
  const own = join(checkout, ...OWN_KIT);
  return exists(own) ? own : leadKit;
}

/** Why `start` may not open, in one line, or `null`: its folder is inside the target's checkout and its kit is an absolute path. */
export function startRefusal(start: SubSessionStart): string | null {
  const outside = folderRefusal(start.repo, start.folder, start.checkout);
  if (outside !== null) return outside;
  return isAbsolute(start.kit) ? null : `${start.repo}: not opened: the kit ${start.kit} is not an absolute path`;
}

/** `text` as one word of a POSIX shell (and of fish): single-quoted, its own quotes escaped. */
export const shellWord = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/** The interactive `claude` a tmux window or a Warp tab runs, as one shell line: its id, its kit, its first message. */
export function interactiveClaude(start: SubSessionStart, sessionId: string, message: string): string {
  return ['env', `${KIT_VARIABLE}=${shellWord(start.kit)}`, 'claude', '--session-id', sessionId, shellWord(message)].join(' ');
}

/** Where Claude keeps its sessions' transcripts on this machine. */
export const claudeProjects = (home: string = homedir()): string => join(home, '.claude', 'projects');

/** The transcript file of the Claude session `sessionId` started in `folder`. */
export const claudeTranscriptFile = (projects: string, folder: string, sessionId: string): string => join(projects, projectFolder(folder), `${sessionId}.jsonl`);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The words of a message's content: its text, or its text parts joined; its tool calls named when it has no words. */
function wordsOf(content: unknown): { text: string; tool: boolean } {
  if (typeof content === 'string') return { text: content, tool: false };
  if (!Array.isArray(content)) return { text: '', tool: false };
  const parts: unknown[] = content;
  const texts = parts.filter((part) => field(part, 'type') === 'text').map((part) => textOf(field(part, 'text')));
  const tools = parts.filter((part) => field(part, 'type') === 'tool_use' || field(part, 'type') === 'tool_result');
  const named = tools.map((part) => textOf(field(part, 'name'))).filter((name) => name !== '');
  return texts.length > 0 ? { text: texts.join('\n'), tool: false } : { text: named.length > 0 ? `tool: ${named.join(', ')}` : '', tool: tools.length > 0 };
}

/** One JSON object per line of `text`, skipping what does not parse. */
function objectsOf(text: string): object[] {
  return text.split('\n').flatMap((line) => {
    try {
      const value: unknown = JSON.parse(line);
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? [value] : [];
    } catch {
      return [];
    }
  });
}

/**
 * The lines of a Claude transcript: the first message a person could have typed is the lead's, every
 * later one is `person`'s; what the session's agent wrote (its words, its tool calls and their
 * results) is the agent's. Meta lines are skipped.
 */
export function claudeLines(text: string, person: string, now: () => number): TranscriptLine[] {
  let leadSeen = false;
  return objectsOf(text).flatMap((event): TranscriptLine[] => {
    const type = field(event, 'type');
    if ((type !== 'user' && type !== 'assistant') || field(event, 'isMeta') === true) return [];
    const words = wordsOf(field(field(event, 'message'), 'content'));
    const stamp = Date.parse(textOf(field(event, 'timestamp')));
    const at = Number.isNaN(stamp) ? now() : stamp;
    const typed = type === 'user' && !words.tool && field(event, 'isSidechain') !== true;
    if (!typed) return [{ at, from: { agent: true }, text: words.text }];
    const from: TranscriptAuthor = leadSeen ? { person } : { lead: true };
    leadSeen = true;
    return [{ at, from, text: words.text }];
  });
}

/** Reads a Claude transcript file: no file yet reads as no line. */
export function readClaudeTranscript(file: string, person: string, now: () => number, read: (path: string) => string = (path) => readFileSync(path, 'utf8')): TranscriptLine[] {
  let text: string;
  try {
    text = read(file);
  } catch {
    return [];
  }
  return claudeLines(text, person, now);
}

/** Whether the lead's `message` is in `lines`, as the lead's. */
export const leadSent = (lines: readonly TranscriptLine[], message: string): boolean => lines.some((line) => 'lead' in line.from && line.text.trim() === message.trim());

/** The first line of what a command printed, for a refusal. */
export const firstLine = (...texts: string[]): string => texts.join('\n').split('\n').map((line) => line.trim()).find((line) => line !== '') ?? 'no output';

// PRD 3606: what `omni bug` reads again of the lines a fix's pull request body claims. Pure: it takes the
// body's text and, as a function, what git answered about a file on the merge-base; it runs no command.
// The **Path** line (the reproduction enters by code the user's request already runs) and the **Handed
// cause** line (an `agrees` cause points at a line that exists) are the two read here; `/omni:bug-fix`
// writes both (its step 12). Every fault is one line a person can act on.
import { isTestPath } from './test-paths.ts';
import type { TestPathSettings } from './test-paths.ts';

/** What git answered: the text of `file` on the merge-base with `base`, `undefined` when it is not there. */
export type BaseReader = (file: string) => string | undefined;

/** What the checks are given: the body, the base ref named in a fault, a reader of the merge-base, and the test-path settings. */
export type EvidenceInput = { body: string; base: string; read: BaseReader; settings: TestPathSettings };

/** The text of the bullet `**<name>:**` (or `**<name>**:`) of the body, `undefined` when no line carries it. */
export function bodyLine(body: string, name: string): string | undefined {
  const line = new RegExp(`^[ \\t]*(?:[-*][ \\t]+)?\\*\\*${name}:?\\*\\*:?[ \\t]*(.*)$`, 'm').exec(body);
  return line?.[1]?.trim();
}

/** The last name of a symbol: what follows its last `.`, `::`, `#` or `\`, without a call's parentheses. */
export function lastName(symbol: string): string {
  const parts = symbol.replace(/\(.*$/, '').split(/::|[.#\\]/);
  return (parts[parts.length - 1] ?? '').trim();
}

function holdsWord(text: string, word: string): boolean {
  if (word === '') return false;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).test(text);
}

/** The faults of the **Path** line: missing, unreadable, or naming an entry the merge-base does not hold. */
export function pathFaults({ body, base, read, settings }: EvidenceInput): string[] {
  const line = bodyLine(body, 'Path');
  if (line === undefined) return ['the body has no **Path** line'];
  const named = /`([^`]+)`[ \t]*\([ \t]*`([^`]+)`[ \t]*\)/.exec(line);
  if (named === null) return ['the **Path** line names no `<symbol>` (`<file>`): say where the reproduction enters'];
  const symbol = named[1] ?? '';
  const file = (named[2] ?? '').trim();
  const text = isTestPath(file, settings) ? undefined : read(file);
  if (text !== undefined && holdsWord(text, lastName(symbol))) return [];
  return [`**Path** names ${symbol} in ${file}, which ${base} does not hold: the reproduction must enter by code the user's request already runs`];
}

/** The faults of the **Handed cause** line: an `agrees — <file>:<line>` whose file or line the merge-base lacks. */
export function causeFaults({ body, base, read }: EvidenceInput): string[] {
  const line = bodyLine(body, 'Handed cause');
  const agreed = line === undefined ? null : /^agrees[ \t]*[—–-][ \t]*`?([^\s`:]+):(\d+)/.exec(line);
  if (agreed === null) return [];
  const file = agreed[1] ?? '';
  const at = Number(agreed[2]);
  const text = read(file);
  if (text === undefined) return [`**Handed cause** agrees at ${file}:${at}, but ${base} does not hold ${file}`];
  const lines = text.replace(/\n$/, '').split('\n').length;
  return at >= 1 && at <= lines ? [] : [`**Handed cause** agrees at ${file}:${at}, but ${file} on ${base} has ${lines} line${lines === 1 ? '' : 's'}`];
}

/** Every fault of the evidence the body claims, in the order the body lists it. */
export function evidenceFaults(input: EvidenceInput): string[] {
  return [...pathFaults(input), ...causeFaults(input)];
}

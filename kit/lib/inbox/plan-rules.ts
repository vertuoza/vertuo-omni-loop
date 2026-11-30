// The rules line of a plan made with sub-sessions (PRD omni-loop-37), as `omni plan check` grades it
// through `gradePlan` (`./plan-grade.ts`). A pure function of the plan's Markdown and what each
// repository holds: no file read (`./plan-rules-read.ts` reads the rule books).
//
// A plan whose header carries the line `planned: sub-sessions` was planned one repository at a time,
// each slice naming, in its section of the plan's per-slice part (`### <id>`), the ADRs and laws it
// must keep:
//
//   - rules: ADR-0012 tenant data in its schema · BR-GANTT-3 default color names
//
// or, in a repository that holds neither, `- rules: none in this repository`. For such a plan:
//
// - a slice with no rules line is refused where its repository holds ADRs or laws, and where what it
//   holds is not known (no rule book): the planner always writes one, `none` included;
// - `none in this repository` is refused where the repository holds some;
// - a line naming no id, and not `none`, is refused;
// - an id the repository does not hold is refused, naming the slice and the id, where its rule book
//   is known. With no rule book the ids are not judged.
//
// A plan without that line is graded as it always was: nothing here runs.
import type { Slice } from '../types.ts';

/** What a repository holds, as the rules line is checked against it: whether it holds any ADR or law,
 * and every id a rules line may name there. */
export type RuleBook = { holds: boolean; ids: ReadonlySet<string> };

/** Each repository's rule book, by the short name a plan's `repo` column uses; `null` for the
 * repository of a plan with no `repo` column. A repository absent from it is not known. */
export type RuleBooks = ReadonlyMap<string | null, RuleBook>;

/** The header line that says a plan was made with sub-sessions. */
const PLANNED = /^[ \t]*(?:[-*][ \t]+)?`?planned:[ \t]*sub-sessions`?[ \t]*$/im;
/** A slice's section heading in the per-slice part: `### s2`, `### s2 — its title`. */
const SLICE_HEADING = /^###[ \t]+`?([A-Za-z0-9_-]+)`?/;
/** A slice's rules line. */
const RULES_LINE = /^[ \t]*[-*][ \t]+rules:[ \t]*(.*)$/i;
/** The words of a repository that holds no ADR and no law. */
const NONE = /^none in this repository\.?$/i;
/** An ADR's id, or a knowledge entry's or a business law's. */
const RULE_ID = /\b(?:ADR-\d{4}|X-[A-Z0-9]+-[A-Z0-9]+-\d+|(?:DC|BR|BL|P|N|L)-[A-Z0-9]+-\d+|N\d+)\b/g;

/** Whether the plan says it was made with sub-sessions. */
export function plannedWithSubSessions(markdown: string): boolean {
  return PLANNED.test(markdown);
}

/** Each slice's rules line, its text after `rules:`, by slice id; a slice with none is absent. */
export function rulesLines(markdown: string): Map<string, string> {
  const lines = new Map<string, string>();
  let section: string | null = null;
  for (const line of markdown.split('\n')) {
    const heading = SLICE_HEADING.exec(line);
    if (heading) {
      section = heading[1] ?? null;
      continue;
    }
    if (/^#{1,3}[ \t]/.test(line)) {
      section = null;
      continue;
    }
    const rules = RULES_LINE.exec(line);
    if (section !== null && rules && !lines.has(section)) lines.set(section, (rules[1] ?? '').trim());
  }
  return lines;
}

/** Every ADR or law id a rules line names, once each, in order. */
export function ruleIds(text: string): string[] {
  return [...new Set(text.match(RULE_ID) ?? [])];
}

/** The repository a refusal names: `this repository` for a plan with no `repo` column. */
const where = (repo: string | null): string => (repo === null ? 'this repository' : repo);

/** What one slice's rules line gets wrong against its repository's rule book (`undefined`: not known). */
function sliceViolations(slice: Slice, line: string | undefined, book: RuleBook | undefined): string[] {
  if (line === undefined) {
    return book?.holds === false
      ? []
      : [`rules: ${slice.id} has no "- rules:" line — a plan made with sub-sessions names the ADRs and laws each slice keeps where its repository holds some.`];
  }
  if (NONE.test(line)) {
    return book?.holds === true ? [`rules: ${slice.id} reads "none in this repository", and ${where(slice.repo)} holds ADRs or laws — name the ones it keeps.`] : [];
  }
  const ids = ruleIds(line);
  if (ids.length === 0) return [`rules: ${slice.id} names no ADR or law id — name the ones it keeps, or write "none in this repository".`];
  if (book === undefined) return [];
  return ids.filter((id) => !book.ids.has(id)).map((id) => `rules: ${slice.id} names ${id}, which ${where(slice.repo)} does not hold.`);
}

/**
 * What a plan made with sub-sessions gets wrong about its rules lines (see the module note), each line
 * naming its field, then the slice; nothing for a plan without `planned: sub-sessions`.
 */
export function rulesViolations(markdown: string, slices: readonly Slice[], books: RuleBooks = new Map()): string[] {
  if (!plannedWithSubSessions(markdown)) return [];
  const lines = rulesLines(markdown);
  return slices.flatMap((slice) => sliceViolations(slice, lines.get(slice.id), books.get(slice.repo)));
}

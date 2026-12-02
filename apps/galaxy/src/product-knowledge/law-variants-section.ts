import { holdsOf, variantCell, type LawVariant, type LawVariants } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import { lawFileHref, variantCheckView, type LawsNoneWhy, type LawsRead, type VariantCheckView } from './business-laws-section';
import { itemHref } from './knowledge-sections';

// The Law variants section of the Knowledge home (PRD 3375 s5), read-only. Pure: the matrix's rows and cells
// from the law home's variants file, the sub-menu's count, and the state the page is in (no law home, no
// file, a file that does not read, or the matrix). The variants are read with the laws, from the newest pack
// (business-laws-load.ts); nothing here edits one.

export const NO_LAW_VARIANTS = 'No law variant yet.';
export const LAW_VARIANTS_FILE_HINT = 'product/law-variants.json';

/** A cell of the matrix: what the variant says for one value, `—` when it leaves that value out, `any` when it names no such dimension. */
export type Cell = 'on' | 'off' | '—' | 'any';

/** An id the row names, a link when the page it points to exists. */
export interface Ref {
  id: string;
  href: string | null;
}

/** One row of the matrix. */
export interface VariantRow {
  id: string;
  feature: string;
  /** `flag remove-absences-sidebar-rh`, the kind then the key. */
  conditionKind: string;
  conditionKey: string;
  /** One cell per declared value (an audience, in version 1), every dimension's in the file's order. */
  cells: Cell[];
  laws: Ref[];
  legal: Ref[];
  check: VariantCheckView;
  /** The day and release of the check, as written; none for an unchecked variant. */
  checkedOn: string | null;
  release: string | null;
  on: string;
  off: string;
  note: string | null;
}

export interface Audience {
  id: string;
  label: string;
  note: string | null;
}

/** A header group of the matrix: one dimension and its columns, in the file's order. */
export interface ColumnGroup {
  id: string;
  label: string;
  columns: Audience[];
}

/** One row of the Holds in table: an id the file restricts, and per dimension it names the values it holds in. */
export interface HoldsRow {
  ref: Ref;
  groups: { dimension: string; values: string[] }[];
}

/** What the section draws. */
export type LawVariantsView =
  | { state: 'none'; why: LawsNoneWhy }
  | { state: 'no-file'; home: string }
  | { state: 'no-variant'; home: string; file: string }
  | { state: 'unreadable'; home: string; sha: string; file: string; problem: string }
  | { state: 'matrix'; home: string; audiences: Audience[]; groups: ColumnGroup[]; rows: VariantRow[]; holds: HoldsRow[]; fileHref: string };

/** The sub-menu's count of the variants: none when the pack could not be read or its file does not read; zero without a file. */
export function lawVariantCountOf(read: LawsRead): number | null {
  if (read.state === 'none') return null;
  if (read.variants.state === 'unreadable') return null;
  return read.variants.state === 'read' ? read.variants.variants.variants.length : 0;
}

/** The commit as the notice names it: its first seven characters. */
export const shortSha = (sha: string): string => sha.slice(0, 7);

/** What the page links the ids to: the laws' files and the Legal entries the product holds. */
interface Links {
  product: string;
  /** The files of the pack's laws, by law id. */
  lawFiles: ReadonlyMap<string, string>;
  /** The Legal entries a link may point to. */
  legalIds: ReadonlySet<string>;
  home: string;
  sha: string;
}

/** A column of the matrix: one value of one dimension, every dimension's in the file's order. */
type Column = { dimension: string; value: string };

/** The matrix's columns, one per value of each dimension, as `Audience`s: by the value's id in a file of one dimension (as version 1 drew it), by `<dimension>.<value>` in one of several. */
function columnsOf(file: LawVariants): (Column & { audience: Audience })[] {
  const several = file.dimensions.length > 1;
  return file.dimensions.flatMap((dimension) =>
    dimension.values.map(({ id, label, note }) => ({ dimension: dimension.id, value: id, audience: { id: several ? `${dimension.id}.${id}` : id, label, note: note ?? null } })),
  );
}

/** The header groups: one per dimension, its columns as `columnsOf` names them. */
function groupsOf(file: LawVariants): ColumnGroup[] {
  const columns = columnsOf(file);
  return file.dimensions.map(({ id, label }) => ({ id, label, columns: columns.filter((column) => column.dimension === id).map(({ audience }) => audience) }));
}

function cellOf(variant: LawVariant, { dimension, value }: Column): Cell {
  const cell = variantCell(variant, dimension, value);
  return cell === 'unknown' ? '—' : cell;
}

/** An id of `holds` with where it holds, a link to its law's file or its Legal entry when either exists. */
function holdsRowOf(file: LawVariants, id: string, links: Links): HoldsRow {
  const lawPath = links.lawFiles.get(id);
  const href = lawPath !== undefined ? lawFileHref(links.home, links.sha, lawPath) : links.legalIds.has(id) ? itemHref(links.product, 'legal', id) : null;
  return { ref: { id, href }, groups: holdsOf(file, id).map(({ dimension, values }) => ({ dimension: dimension.label, values: values.map(({ label }) => label) })) };
}

function rowOf(file: LawVariants, variant: LawVariant, links: Links, today: Date): VariantRow {
  const lawFile = (id: string): string | null => {
    const path = links.lawFiles.get(id);
    return path === undefined ? null : lawFileHref(links.home, links.sha, path);
  };
  return {
    id: variant.id,
    feature: variant.feature,
    conditionKind: variant.condition.kind,
    conditionKey: variant.condition.key,
    cells: columnsOf(file).map((column) => cellOf(variant, column)),
    laws: variant.laws.map((id) => ({ id, href: lawFile(id) })),
    legal: variant.legal.map((id) => ({ id, href: links.legalIds.has(id) ? itemHref(links.product, 'legal', id) : null })),
    check: variantCheckView(variant.checked, file.staleAfterDays, today),
    checkedOn: variant.checked.on,
    release: variant.checked.release,
    on: variant.on,
    off: variant.off,
    note: variant.checked.note,
  };
}

/** The state the section is in, from what was read; `legalIds` are the product's active Legal entries. */
export function lawVariantsViewOf(read: LawsRead, product: string, legalIds: readonly string[]): LawVariantsView {
  if (read.state === 'none') return { state: 'none', why: read.why };
  const { variants, home, sha, today } = read;
  if (variants.state === 'none') return { state: 'no-file', home };
  if (variants.state === 'unreadable') return { state: 'unreadable', home, sha, file: variants.file, problem: variants.problems[0] ?? 'no problem named' };
  const file = variants.variants;
  if (file.variants.length === 0) return { state: 'no-variant', home, file: variants.file };
  const links: Links = { product, home, sha, legalIds: new Set(legalIds), lawFiles: new Map(read.laws.map((law) => [law.id, law.file])) };
  return {
    state: 'matrix',
    home,
    audiences: columnsOf(file).map(({ audience }) => audience),
    groups: groupsOf(file),
    rows: file.variants.map((variant) => rowOf(file, variant, links, today)),
    holds: Object.keys(file.holds).map((id) => holdsRowOf(file, id, links)),
    fileHref: lawFileHref(home, sha, variants.file),
  };
}

import type { LawVariant, LawVariants } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import { lawFileHref, variantCheckView, type LawsNoneWhy, type LawsRead, type VariantCheckView } from './business-laws-section';
import { itemHref } from './knowledge-sections';

// The Law variants section of the Knowledge home (PRD 3375 s5), read-only. Pure: the matrix's rows and cells
// from the law home's variants file, the sub-menu's count, and the state the page is in (no law home, no
// file, a file that does not read, or the matrix). The variants are read with the laws, from the newest pack
// (business-laws-load.ts); nothing here edits one.

export const NO_LAW_VARIANTS = 'No law variant yet.';
export const LAW_VARIANTS_FILE_HINT = 'product/law-variants.json';

/** A cell of the matrix: what the variant says for one audience, `—` when it leaves that audience out. */
export type Cell = 'on' | 'off' | '—';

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
  /** One cell per declared audience, in the file's order. */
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

/** What the section draws. */
export type LawVariantsView =
  | { state: 'none'; why: LawsNoneWhy }
  | { state: 'no-file'; home: string }
  | { state: 'no-variant'; home: string; file: string }
  | { state: 'unreadable'; home: string; sha: string; file: string; problem: string }
  | { state: 'matrix'; home: string; audiences: Audience[]; rows: VariantRow[]; fileHref: string };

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

const cellOf = (variant: LawVariant, audience: string): Cell => variant.audiences[audience] ?? '—';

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
    cells: file.audiences.map(({ id }) => cellOf(variant, id)),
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
    audiences: file.audiences.map(({ id, label, note }) => ({ id, label, note: note ?? null })),
    rows: file.variants.map((variant) => rowOf(file, variant, links, today)),
    fileHref: lawFileHref(home, sha, variants.file),
  };
}

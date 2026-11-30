// What `omni kb business-laws` prints (PRD 2632): each law on one line with its domains, its Why under
// it; with `--domain`, those of one domain; with `--spec`, what a spec is judged against and why each
// domain was taken.
import { businessLawDomains, type BusinessLaw, type BusinessLawSelection } from './business-laws.ts';
import { freshnessOf, variantLines, type LawVariant, type LawVariants, type LawVariantsDiff } from './law-variants.ts';

/** The law variants to print under the laws they name, and the clock their freshness is read on. */
export type VariantsOf = { variants: LawVariants | null; today: Date };

/** One law as two lines: its id, statement and domains (`product` for a `product/` law), then its Why, then a Differs for line per variant naming it. */
function businessLawLines(law: BusinessLaw, { variants, today }: VariantsOf): string[] {
  const domains = law.scope === 'product' ? ['product'] : businessLawDomains(law);
  const differs = variants === null ? [] : variantLines(variants, law.id, today).map((line) => `  ${line}`);
  return [`${law.id} — ${law.statement} (${domains.join(', ')})`, `  Why: ${law.why ?? '(none written)'}`, ...differs];
}

/** The laws of one domain, by folder or `Also:`; `product` names the `product/` laws. */
export function lawsOfDomain(laws: readonly BusinessLaw[], key: string): BusinessLaw[] {
  return laws.filter((law) => (key === 'product' ? law.scope === 'product' : businessLawDomains(law).includes(key)));
}

/** `omni kb business-laws [--domain <key>]` as text. */
export function businessLawsText(laws: readonly BusinessLaw[], { domain, knowledgeRoot, ...variants }: { domain: string | null; knowledgeRoot: string } & VariantsOf): string {
  if (laws.length === 0) {
    return domain === null
      ? `kb business-laws — no business law yet: write one in ${knowledgeRoot}/domains/<key>/business-laws.md or ${knowledgeRoot}/product/business-laws.md.`
      : `kb business-laws — no business law in ${domain}.`;
  }
  const where = domain === null ? '' : ` in ${domain}`;
  return [`kb business-laws — ${laws.length} business law(s)${where}`, ...laws.flatMap((law) => businessLawLines(law, variants))].join('\n');
}

/** `omni kb business-laws --spec <file>` as text: the count, the domains taken and why, the glossary's absence, then each law. */
export function selectionText(selection: BusinessLawSelection, { spec, glossaryRead, ...variants }: { spec: string; glossaryRead: boolean } & VariantsOf): string {
  const domains = selection.domains.map(({ key, reasons }) => `${key} ← ${reasons.join(', ')}`);
  return [
    `kb business-laws — ${spec} is judged against ${selection.laws.length} business law(s)`,
    `Domains: ${domains.length === 0 ? 'none taken' : domains.join('; ')}`,
    ...(glossaryRead ? [] : ['glossary: no local copy, so no term was read — omni kb glossary reads it']),
    ...selection.laws.flatMap((law) => businessLawLines(law, variants)),
  ].join('\n');
}

const NOTHING = '—';
const list = (items: readonly string[]): string => (items.length === 0 ? NOTHING : items.join(', '));

/** A variant's check in words for its block: `live 2026-11-27 · v3.15.9 · fresh (12 days)`, `code … · stale (40 days)`, or `not checked`. */
function checkLine(file: LawVariants, { checked }: LawVariant, today: Date): string {
  const freshness = freshnessOf(checked, file.staleAfterDays, today);
  if (freshness.state === 'unchecked') return `not checked${checked.note === null ? '' : ` — ${checked.note}`}`;
  const age = `${freshness.state} (${String(freshness.days)} day${freshness.days === 1 ? '' : 's'})`;
  return [`${checked.how} ${checked.on ?? ''}`, checked.release, age, checked.note].filter((part) => part !== null).join(' · ');
}

/** One variant as a block: its feature, condition, who gets `on`, `off` and who is unknown, the on and off text, laws, Legal entries and check. */
function variantBlock(file: LawVariants, variant: LawVariant, today: Date): string[] {
  const of = (state: 'on' | 'off'): string[] => file.audiences.filter(({ id }) => variant.audiences[id] === state).map(({ label }) => label);
  const unknown = file.audiences.filter(({ id }) => variant.audiences[id] === undefined).map(({ label }) => label);
  return [
    `${variant.id} — ${variant.feature}`,
    `  Condition: ${variant.condition.kind} ${variant.condition.key}`,
    `  On for: ${list(of('on'))}`,
    `  Off for: ${list(of('off'))}`,
    ...(unknown.length === 0 ? [] : [`  Not known for: ${unknown.join(', ')}`]),
    `  On: ${variant.on}`,
    `  Off: ${variant.off}`,
    `  Laws: ${list(variant.laws)}`,
    `  Legal: ${list(variant.legal)}`,
    `  Checked: ${checkLine(file, variant, today)}`,
  ];
}

/** `omni kb law-variants` as text: a block per variant (one naming no law included), or one line when there is none. */
export function lawVariantsText(file: LawVariants | null, { today, path }: { today: Date; path: string }): string {
  if (file === null) return `kb law-variants — no law variant yet: add ${path}.`;
  if (file.variants.length === 0) return `kb law-variants — ${path} holds no variant.`;
  const about = file.about === undefined ? [] : [file.about];
  return [`kb law-variants — ${String(file.variants.length)} variant(s)`, ...about, ...file.variants.flatMap((variant) => ['', ...variantBlock(file, variant, today)])].join('\n');
}

/** `omni kb law-variants --base <ref>` as text: what was added, removed and changed since `ref`, the changed fields as `old → new`. */
export function lawVariantsChangeText(diff: LawVariantsDiff, ref: string): string {
  const { added, removed, changed } = diff;
  if (added.length + removed.length + changed.length === 0) return `law variants: no change since ${ref}`;
  return [
    `kb law-variants — changed since ${ref}`,
    ...added.map((variant) => `added: ${variant.id} — ${variant.feature}`),
    ...removed.map((variant) => `removed: ${variant.id} — ${variant.feature}`),
    ...changed.flatMap(({ id, feature, fields }) => [`changed: ${id} — ${feature}`, ...fields.map(({ field, from, to }) => `  ${field}: ${from} → ${to}`)]),
  ].join('\n');
}

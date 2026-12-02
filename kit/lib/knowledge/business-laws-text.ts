// What `omni kb business-laws` prints (PRD 2632): each law on one line with its domains, its Why under
// it; with `--domain`, those of one domain; with `--spec`, what a spec is judged against and why each
// domain was taken.
import { businessLawDomains, type BusinessLaw, type BusinessLawSelection } from './business-laws.ts';
import { domainSummaries, domainSummary, domainSummaryLine, lawStatus, lawStatusText, verifiedLines, type LawChecks, type LawChecksDiff } from './law-checks.ts';
import { audiencesText, freshnessOf, holdsLines, variantLines, type LawVariant, type LawVariants, type LawVariantsDiff } from './law-variants.ts';

/** The law variants and the law checks to print under the laws they name (`checks` `null` when there is no such file), and the clock their freshness is read on. */
export type VariantsOf = { variants: LawVariants | null; checks: LawChecks | null; today: Date };

/**
 * One law as its id, statement and domains (`product` for a `product/` law), its Why, a Differs for line per
 * variant naming it, a Holds in line when `holds` restricts it, and a Verified line when `law-checks.json` exists.
 */
function businessLawLines(law: BusinessLaw, { variants, checks, today }: VariantsOf): string[] {
  const domains = law.scope === 'product' ? ['product'] : businessLawDomains(law);
  const more = [...(variants === null ? [] : [...variantLines(variants, law.id, today), ...holdsLines(variants, law.id)]), ...(checks === null ? [] : verifiedLines(law.id, variants, checks, today))];
  return [`${law.id} — ${law.statement} (${domains.join(', ')})`, `  Why: ${law.why ?? '(none written)'}`, ...more.map((line) => `  ${line}`)];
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

/**
 * One variant as a block: its feature, condition, who gets `on`, `off` and who is unknown (by dimension in a
 * file of several, as `audiencesText` writes it), the on and off text, laws, Legal entries and check.
 */
function variantBlock(file: LawVariants, variant: LawVariant, today: Date): string[] {
  const of = (state: 'on' | 'off'): string => audiencesText(file, variant, state) || NOTHING;
  const unknown = audiencesText(file, variant, 'unknown');
  return [
    `${variant.id} — ${variant.feature}`,
    `  Condition: ${variant.condition.kind} ${variant.condition.key}`,
    `  On for: ${of('on')}`,
    `  Off for: ${of('off')}`,
    ...(unknown === '' ? [] : [`  Not known for: ${unknown}`]),
    `  On: ${variant.on}`,
    `  Off: ${variant.off}`,
    `  Laws: ${list(variant.laws)}`,
    `  Legal: ${list(variant.legal)}`,
    `  Checked: ${checkLine(file, variant, today)}`,
  ];
}

/** The `Holds in:` section of `omni kb law-variants`: one line per id `holds` restricts, in the file's order, none when it restricts nothing. */
function holdsBlock(file: LawVariants): string[] {
  const lines = Object.keys(file.holds).flatMap((id) => holdsLines(file, id).map((line) => `  ${id} — ${line.replace(/^Holds in: /, '')}`));
  return lines.length === 0 ? [] : ['', 'Holds in', ...lines];
}

/** `omni kb law-variants` as text: a block per variant (one naming no law included), or one line when there is none. */
export function lawVariantsText(file: LawVariants | null, { today, path }: { today: Date; path: string }): string {
  if (file === null) return `kb law-variants — no law variant yet: add ${path}.`;
  if (file.variants.length === 0) return `kb law-variants — ${path} holds no variant.`;
  const about = file.about === undefined ? [] : [file.about];
  return [`kb law-variants — ${String(file.variants.length)} variant(s)`, ...about, ...file.variants.flatMap((variant) => ['', ...variantBlock(file, variant, today)]), ...holdsBlock(file)].join('\n');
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

/** The laws of `law-checks.json` that are not verified, as `BL-PLANNING-2 · never checked — France`. */
function toVerify(laws: readonly BusinessLaw[], variants: LawVariants | null, checks: LawChecks, today: Date): string[] {
  return laws.flatMap(({ id }) => {
    const status = lawStatus(id, variants, checks, today);
    return status.state === 'verified' ? [] : [`${id} · ${lawStatusText(status, variants)}`];
  });
}

/** The Legal entries the checks and `holds` name, once each, in the order they are first named. */
const legalIdsOf = (variants: LawVariants | null, checks: LawChecks): string[] => [...new Set([...checks.checks.map(({ id }) => id), ...Object.keys(variants?.holds ?? {})].filter((id) => id.startsWith('L-')))];

/**
 * `omni kb law-checks [--domain <key>]` as text: a line per domain with its counts (` · complete` when it is), then each
 * law that is not verified with its status and the setup behind it, then the Legal entries the file names with theirs
 * (not under `--domain`). With no file it names the file to add in `home`.
 */
export function lawChecksText(checks: LawChecks | null, { laws, variants, today, domain, home }: { laws: readonly BusinessLaw[]; variants: LawVariants | null; today: Date; domain: string | null; home: string }): string {
  if (checks === null) return `No law check yet: add product/law-checks.json in ${home}.`;
  const summaries = domain === null ? domainSummaries(laws, variants, checks, today) : [domainSummary(domain, laws, variants, checks, today)];
  const shown = domain === null ? laws : lawsOfDomain(laws, domain);
  const open = toVerify(shown, variants, checks, today);
  const legal = domain === null ? legalIdsOf(variants, checks).map((id) => `${id} · ${lawStatusText(lawStatus(id, variants, checks, today), variants)}`) : [];
  return [
    ...(summaries.length === 0 ? ['no business law yet'] : summaries.map(domainSummaryLine)),
    ...(open.length === 0 ? [] : ['', 'To verify:', ...open.map((line) => `  ${line}`)]),
    ...(legal.length === 0 ? [] : ['', 'Legal entries:', ...legal.map((line) => `  ${line}`)]),
  ].join('\n');
}

/** `omni kb law-checks --base <ref>` as text: the records added, removed and changed since `ref`, the changed fields as `old → new`. */
export function lawChecksChangeText(diff: LawChecksDiff, ref: string): string {
  const { added, removed, changed } = diff;
  if (added.length + removed.length + changed.length === 0) return `law checks: no change since ${ref}`;
  const named = ({ id, setup }: { id: string; setup: Readonly<Record<string, string>> }): string => {
    const where = Object.entries(setup).map(([key, value]) => `${key} ${value}`).join(', ');
    return where === '' ? id : `${id} (${where})`;
  };
  return [
    `kb law-checks — changed since ${ref}`,
    ...added.map((check) => `added: ${named(check)} — ${check.how} ${check.on}`),
    ...removed.map((check) => `removed: ${named(check)} — ${check.how} ${check.on}`),
    ...changed.flatMap((check) => [`changed: ${named(check)}`, ...check.fields.map(({ field, from, to }) => `  ${field}: ${from} → ${to}`)]),
  ].join('\n');
}

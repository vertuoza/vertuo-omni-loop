import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import { domainSummary, lawStatus, lawStatusText, type CheckState, type LawChecksFound } from 'omni-loop/kit/lib/knowledge/law-checks.ts';
import { audiencesIn, freshnessOf, holdsOf, type LawVariantCheck, type LawVariants, type LawVariantsFound } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import type { Query } from '../nav/query';
import { domainFilterOf } from './knowledge-sections';
import { knowledgeTabHref } from './product-knowledge.contract';

// The Business laws section of the Knowledge home (PRD 2632 s6), read-only. Pure: what the page says when
// there is nothing to list, which laws a `?domain=<key>` keeps, who owns them and where each one's file is
// on GitHub. The laws themselves are read from the law home's newest pack (business-laws-load.ts), merged
// laws only, and nothing here edits one.

/** What the page needs of a product's repositories to find its law home. */
export interface HomeRepositories {
  plan: string | null;
  repositories: readonly string[];
}

/** Where a product's laws live: its plan repository when set, else its only repository, else nowhere. */
export function lawHomeOfRepositories({ plan, repositories }: HomeRepositories): string | null {
  if (plan !== null && plan !== '') return plan.toLowerCase();
  const [only, ...others] = repositories;
  return only !== undefined && others.length === 0 ? only.toLowerCase() : null;
}

/** Why a product has no law to list. */
export type LawsNoneWhy = 'no-repository' | 'set-plan' | 'no-pack' | 'unreadable';

/**
 * A product's laws as the section draws them: read from its law home's pack, or why there are none to read.
 * `variants` are the law variants of the same pack (PRD 3375): none, read, or a file that does not read with
 * its note, never a reason for the laws to be unreadable. `checks` are the law checks of the same pack (PRD 3475):
 * none (or absent), read, or a file that does not read, as the variants are. `today` is the clock the read was made on, so what
 * is drawn from it (a check's age) is pure.
 */
export type LawsRead =
  | { state: 'read'; home: string; sha: string; laws: BusinessLaw[]; owners: string[]; variants: LawVariantsFound; checks?: LawChecksFound; today: Date }
  | { state: 'none'; why: LawsNoneWhy };

/** The reason a product has no law home: several repositories and no plan repository, or no repository at all. */
export const noHomeWhy = (repositories: HomeRepositories): 'no-repository' | 'set-plan' =>
  repositories.repositories.length > 1 ? 'set-plan' : 'no-repository';

export const NO_BUSINESS_LAWS = 'No business law yet.';

/** What the section says when it has nothing to read. */
export const LAWS_NONE_TEXT: Readonly<Record<LawsNoneWhy, string>> = {
  'set-plan': 'This product has several repositories and no plan repository, so its business laws have no home. Set a plan repository in Repositories.',
  'no-repository': 'This product has no repository yet, so its business laws have no home.',
  'no-pack': 'The law home has no knowledge pack yet: its business laws show once its default branch has merged with the Omni app installed.',
  unreadable: 'The business laws could not be read just now. Try again in a moment.',
};

/** The sub-menu's count of the laws: none when they could not be read. */
export const lawCountOf = (read: LawsRead): number | null => (read.state === 'read' ? read.laws.length : null);

/** The laws `?domain=<key>` keeps: those of the domain's folder or naming it in `Also:`, and every `product/` law, which applies everywhere. */
export function lawsOfDomain(laws: readonly BusinessLaw[], key: string | null): BusinessLaw[] {
  return key === null ? [...laws] : laws.filter((law) => law.scope === 'product' || law.domain === key || law.also.includes(key));
}

/** The domain keys a law belongs to, its folder's first; `product/` laws apply to none in particular. */
export const domainsOfLaw = (law: BusinessLaw): string[] => (law.scope === 'product' ? [] : [law.domain, ...law.also.filter((key) => key !== law.domain)]);

/** The domain a section's address filters by, or null. */
export const lawDomainFilterOf = (query: Query): string | null => domainFilterOf(query);

/** A law's file on GitHub at the commit of the pack it was read from. */
export const lawFileHref = (home: string, sha: string, file: string): string =>
  `https://github.com/${home}/blob/${sha}/${file.split('/').map(encodeURIComponent).join('/')}`;

/** A law's owner as the section writes it: `@login`, several joined; none named says so. */
export const ownersLine = (owners: readonly string[]): string => (owners.length === 0 ? 'not named (laws.owners is empty)' : owners.map((o) => `@${o}`).join(', '));

/** How a variant's check reads on the page: `live · 12d`, `code · 40d · stale`, `not checked`. */
export interface VariantCheckView {
  text: string;
  tone: 'fresh' | 'stale' | 'unchecked';
}

/** A variant's check as the Differs for column writes it, on the caller's clock. */
export function variantCheckView(checked: LawVariantCheck, staleAfterDays: number, today: Date): VariantCheckView {
  const freshness = freshnessOf(checked, staleAfterDays, today);
  if (freshness.state === 'unchecked') return { text: 'not checked', tone: 'unchecked' };
  const age = `${checked.how} · ${String(freshness.days)}d`;
  return freshness.state === 'stale' ? { text: `${age} · stale`, tone: 'stale' } : { text: age, tone: 'fresh' };
}

/** A variant's row in the Law variants section: its anchor is the variant's id. */
export const variantHref = (product: string, id: string): string => `${knowledgeTabHref(product)}/law-variants#${encodeURIComponent(id)}`;

/** One variant naming a law, as the Differs for column draws it. */
export interface VariantView {
  id: string;
  /** The labels of the values it is `on` for, dimension after dimension, each in the file's order. */
  audiences: string[];
  /** The same labels per dimension it names, for a file of several dimensions (`Rollout group Internal · Beta`); empty for a file of one, which draws `audiences` as it always did. */
  groups: { dimension: string; labels: string[] }[];
  feature: string;
  condition: string;
  check: VariantCheckView;
  href: string;
}

/** The variants of a file that name `lawId` as a business law or a Legal entry (the two never share an id), in the file's order. */
function variantsOfLaw(variants: LawVariants, lawId: string, { product, today }: { product: string; today: Date }): VariantView[] {
  return variants.variants
    .filter((variant) => variant.laws.includes(lawId) || variant.legal.includes(lawId))
    .map((variant) => ({
      id: variant.id,
      audiences: audiencesIn(variants, variant, 'on').flatMap(({ labels }) => labels),
      groups: variants.dimensions.length > 1 ? audiencesIn(variants, variant, 'on').map(({ dimension, labels }) => ({ dimension: dimension.label, labels })) : [],
      feature: variant.feature,
      condition: variant.condition.key,
      check: variantCheckView(variant.checked, variants.staleAfterDays, today),
      href: variantHref(product, variant.id),
    }));
}

/** Whether the table draws its Differs for column: always, but when the variants file does not read. */
export const hasDiffersColumn = (read: Extract<LawsRead, { state: 'read' }>): boolean => read.variants.state !== 'unreadable';

/** The variants of the read's file naming `lawId`; none when there is no file or it does not read. */
export const variantsFor = (read: Extract<LawsRead, { state: 'read' }>, lawId: string, product: string): VariantView[] =>
  read.variants.state === 'read' ? variantsOfLaw(read.variants.variants, lawId, { product, today: read.today }) : [];

/** Where a law holds, as the chip draws it: the values' ids under the law's id, the dimensions and labels in its title. */
export interface HoldsView {
  /** `BE`, or `BE, pro` over several dimensions. */
  chip: string;
  /** `Holds in: Country Belgium`. */
  title: string;
}

/** The chip of a law `holds` restricts; none when it holds everywhere, or there is no readable variants file. */
export function holdsFor(read: Extract<LawsRead, { state: 'read' }>, lawId: string): HoldsView | null {
  if (read.variants.state !== 'read') return null;
  const groups = holdsOf(read.variants.variants, lawId);
  if (groups.length === 0) return null;
  return {
    chip: groups.flatMap(({ values }) => values.map(({ id }) => id)).join(', '),
    title: `Holds in: ${groups.map(({ dimension, values }) => `${dimension.label} ${values.map(({ label }) => label).join(', ')}`).join('; ')}`,
  };
}

/** How a law's verification reads in the Verified column: `live · 3d`, `stale · Belgium`, `never · France`, `not testable`. */
export interface VerifiedView {
  text: string;
  tone: 'fresh' | 'stale' | 'never' | 'untestable';
  /** The status in full, with the setup behind it and, for not testable, its reason. */
  title: string;
}

/** Whether the table draws its Verified column: only when `law-checks.json` exists and reads. */
export const hasVerifiedColumn = (read: Extract<LawsRead, { state: 'read' }>): boolean => read.checks?.state === 'read';

/** The note of a `law-checks.json` that does not read, shown above the table; none otherwise. */
export const checksNote = (read: Extract<LawsRead, { state: 'read' }>): string | null => (read.checks?.state === 'unreadable' ? read.checks.note : null);

const TONES: Record<CheckState, VerifiedView['tone']> = { verified: 'fresh', stale: 'stale', 'never checked': 'never', 'not testable': 'untestable' };

/** A law's verification on the caller's clock; none without a readable checks file. A stale or never-checked law names the setup behind it. */
export function verifiedFor(read: Extract<LawsRead, { state: 'read' }>, lawId: string): VerifiedView | null {
  if (read.checks?.state !== 'read') return null;
  const variants = read.variants.state === 'read' ? read.variants.variants : null;
  const status = lawStatus(lawId, variants, read.checks.checks, read.today);
  const title = lawStatusText(status, variants);
  const names = (state: CheckState): string => status.behind.filter((one) => one.state === state).map((one) => one.value?.label ?? '').filter((name) => name !== '').join(', ');
  const tone = TONES[status.state];
  if (status.state === 'verified') {
    const oldest = status.values.filter(({ state }) => state === 'verified').reduce((a, b) => ((b.days ?? 0) > (a.days ?? 0) ? b : a));
    return { text: oldest.check === null ? 'verified' : `${oldest.check.how} · ${String(oldest.days ?? 0)}d`, tone, title };
  }
  if (status.state === 'not testable') return { text: 'not testable', tone, title };
  const state = status.state === 'never checked' ? 'never' : 'stale';
  const named = names(status.state);
  return { text: named === '' ? state : `${state} · ${named}`, tone, title };
}

/** A domain's summary line above its laws: the counts, and whether it is complete. */
export interface DomainSummaryView {
  domain: string;
  /** `12 laws · 9 verified · 1 stale · 1 not testable · 1 never checked`. */
  text: string;
  complete: boolean;
}

/** The summary of domain `key`, on the caller's clock; none without a readable checks file. */
export function domainSummaryFor(read: Extract<LawsRead, { state: 'read' }>, key: string): DomainSummaryView | null {
  if (read.checks?.state !== 'read') return null;
  const variants = read.variants.state === 'read' ? read.variants.variants : null;
  const summary = domainSummary(key, read.laws, variants, read.checks.checks, read.today);
  const text = [
    `${String(summary.laws)} ${summary.laws === 1 ? 'law' : 'laws'}`,
    `${String(summary.verified)} verified`,
    `${String(summary.stale)} stale`,
    `${String(summary.notTestable)} not testable`,
    `${String(summary.neverChecked)} never checked`,
  ].join(' · ');
  return { domain: key, text, complete: summary.complete };
}

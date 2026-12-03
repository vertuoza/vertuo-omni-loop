import { domainSummaries, lawStatus, type LawStatus, type ValueStatus } from 'omni-loop/kit/lib/knowledge/law-checks.ts';
import { lawFileHref, domainsOfLaw, verifiedFor, type LawsNoneWhy, type LawsRead, type VerifiedView } from './business-laws-section';
import { sectionHref } from './knowledge-sections';

// The Verification section of the Knowledge home (PRD 3475 s7), read-only. Pure: the table of domains, what to
// verify and the state the page is in (no law home, no check file, a file that does not read, or the table),
// on the caller's clock. The checks are read with the laws, from the newest pack (business-laws-load.ts); no
// sign-off is stored or edited here: the summary is what a person signs off from.

export const NO_CHECK = 'No check yet.';
export const LAW_CHECKS_FILE_HINT = 'product/law-checks.json';

/** A domain's row: its counts, and whether it is complete or what blocks it. */
export interface DomainRow {
  domain: string;
  /** The domain's laws in the Business laws table. */
  href: string;
  laws: number;
  verified: number;
  stale: number;
  notTestable: number;
  neverChecked: number;
  complete: boolean;
  /** `1 stale · 1 never checked`; empty when the domain is complete. */
  blocks: string;
}

/** A law still to verify: its status and the setup behind it. */
export interface VerifyRow {
  id: string;
  href: string;
  state: 'stale' | 'never checked';
  tone: 'stale' | 'never';
  /** The values stale or never checked, each with the record that decided it: `Belgium · last live 2026-10-02 · v3.14.0`. */
  setup: string;
}

/** What the section draws. */
export type VerificationView =
  | { state: 'none'; why: LawsNoneWhy }
  | { state: 'no-file'; home: string; file: string }
  | { state: 'unreadable'; home: string; sha: string; file: string; fileHref: string; problem: string }
  | { state: 'table'; home: string; domains: DomainRow[]; toVerify: VerifyRow[]; fileHref: string };

/** The commit as the notice names it: its first seven characters. */
export const shortSha = (sha: string): string => sha.slice(0, 7);

const lawsHref = (product: string, domain: string | null): string =>
  `${sectionHref(product, 'business-laws')}${domain === null ? '' : `?domain=${encodeURIComponent(domain)}`}`;

const blocksOf = (stale: number, never: number): string =>
  [...(stale > 0 ? [`${String(stale)} stale`] : []), ...(never > 0 ? [`${String(never)} never checked`] : [])].join(' · ');

/** One value of a status in words: the value's label, then the record that decided it. */
function behindText({ value, check }: ValueStatus): string {
  const record = check === null ? null : `last ${check.how} ${check.on}${check.release === null ? '' : ` · ${check.release}`}`;
  return [value?.label ?? null, record].filter((part): part is string => part !== null).join(' · ');
}

const setupOf = (status: LawStatus): string => {
  const text = status.behind.map(behindText).filter((part) => part !== '').join('; ');
  return text === '' ? 'No record yet' : text;
};

/** The state the section is in, from what was read; the table sums each domain on the read's clock. */
export function verificationViewOf(read: LawsRead, product: string): VerificationView {
  if (read.state === 'none') return { state: 'none', why: read.why };
  const { checks, home, sha } = read;
  if (checks === undefined || checks.state === 'none') return { state: 'no-file', home, file: LAW_CHECKS_FILE_HINT };
  if (checks.state === 'unreadable') {
    return { state: 'unreadable', home, sha, file: checks.file, fileHref: lawFileHref(home, sha, checks.file), problem: checks.problems[0] ?? 'no problem named' };
  }
  const variants = read.variants.state === 'read' ? read.variants.variants : null;
  const domains = domainSummaries(read.laws, variants, checks.checks, read.today).map<DomainRow>((summary) => ({
    domain: summary.domain,
    href: lawsHref(product, summary.domain),
    laws: summary.laws,
    verified: summary.verified,
    stale: summary.stale,
    notTestable: summary.notTestable,
    neverChecked: summary.neverChecked,
    complete: summary.complete,
    blocks: summary.complete ? '' : blocksOf(summary.stale, summary.neverChecked),
  }));
  const toVerify = read.laws.flatMap<VerifyRow>((law) => {
    const status = lawStatus(law.id, variants, checks.checks, read.today);
    if (status.state !== 'stale' && status.state !== 'never checked') return [];
    return [{ id: law.id, href: lawsHref(product, domainsOfLaw(law)[0] ?? null), state: status.state, tone: status.state === 'stale' ? 'stale' : 'never', setup: setupOf(status) }];
  });
  return { state: 'table', home, domains, toVerify, fileHref: lawFileHref(home, sha, checks.file) };
}

/** A Legal entry's verification for its page: none unless a record of the checks file names it (a law no check names is never checked, and an entry with no record shows no block). */
export function legalVerifiedFor(read: Extract<LawsRead, { state: 'read' }>, id: string): VerifiedView | null {
  if (read.checks?.state !== 'read' || !read.checks.checks.checks.some((check) => check.id === id)) return null;
  return verifiedFor(read, id);
}

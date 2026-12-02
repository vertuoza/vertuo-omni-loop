import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import { lawVariantsOfVersion1, type LawVariants, type LawVariantsVersion1 } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import { BusinessLawsSection, DomainLaws } from './BusinessLawsSection';
import {
  LAWS_NONE_TEXT, domainsOfLaw, hasDiffersColumn, lawCountOf, lawFileHref, lawHomeOfRepositories, lawsOfDomain, noHomeWhy, ownersLine,
  variantCheckView, variantHref, variantsFor, type LawsRead,
} from './business-laws-section';
import { DomainItem } from './KnowledgeItem';
import { demoKnowledgeTab } from './KnowledgeTab';
import type { KnowledgeTab } from './product-knowledge.contract';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

// The Business laws section (PRD 2632 s6): the law home, the filter, each state it says, and the markup, which has no edit control.

const PRODUCT = 'demo-product-1';
const TAB = demoKnowledgeTab(PRODUCT) as KnowledgeTab;
const law = (id: string, domain: string, over: Partial<BusinessLaw> = {}): BusinessLaw => ({
  id, statement: `The rule ${id}.`, why: `Because ${id}.`, also: [], scope: domain === 'product' ? 'product' : 'domain', domain,
  file: `.omni-loop/knowledge/${domain === 'product' ? 'product' : `domains/${domain}`}/business-laws.md`, problems: [], ...over,
});
const LAWS = [law('BL-PRODUCT-1', 'product'), law('BL-QUOTES-1', 'quotes', { also: ['invoicing'] }), law('BL-QUOTES-2', 'quotes'), law('BL-PLANNING-1', 'planning')];
const TODAY = new Date('2026-11-30T12:00:00Z');
const READ: LawsRead = { state: 'read', home: 'acme/plan', sha: 'abc123', laws: LAWS, owners: ['pm'], variants: { state: 'none' }, today: TODAY };
type ReadOf = Extract<LawsRead, { state: 'read' }>;
const checked = (how: 'live' | 'code' | 'unchecked', on: string | null) => ({ how, on, release: null, note: null });
type LawVariant = LawVariantsVersion1['variants'][number];
const variant = (id: string, over: Partial<LawVariant> = {}): LawVariant => ({
  id, condition: { kind: 'flag', key: `${id}-flag` }, feature: `Feature of ${id}`, on: 'on text', off: 'off text',
  audiences: { INTERNAL: 'on', BETA: 'off', 'new-tenants': 'on' }, laws: ['BL-QUOTES-1'], legal: [], checked: checked('live', '2026-11-18'), ...over,
});
const FILE: LawVariants = lawVariantsOfVersion1({
  version: 1, staleAfterDays: 30,
  audiences: [{ id: 'INTERNAL', label: 'Internal' }, { id: 'BETA', label: 'Beta' }, { id: 'new-tenants', label: 'New tenants' }],
  variants: [variant('v-fresh'), variant('v-stale', { checked: checked('code', '2026-10-01'), laws: ['BL-QUOTES-1', 'BL-QUOTES-2'] }), variant('v-unchecked', { laws: ['BL-QUOTES-2'], checked: checked('unchecked', null) })],
});
const WITH_VARIANTS = { ...READ, variants: { state: 'read', file: 'f.json', variants: FILE } } as ReadOf;
const UNREADABLE = { ...READ, variants: { state: 'unreadable', file: 'f.json', problems: ['bad'], note: 'law variants: f.json does not read — bad' } } as ReadOf;

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
const section = (read: LawsRead, query = {}) => renderToStaticMarkup(createElement(BusinessLawsSection, { tab: TAB, read, query }));

describe('the law home', () => {
  it('is the plan repository when set, else the only repository, else none', () => {
    expect(lawHomeOfRepositories({ plan: 'Acme/Plan', repositories: ['acme/a', 'acme/b'] })).toBe('acme/plan');
    expect(lawHomeOfRepositories({ plan: null, repositories: ['Acme/A'] })).toBe('acme/a');
    expect(lawHomeOfRepositories({ plan: null, repositories: ['acme/a', 'acme/b'] })).toBeNull();
    expect(lawHomeOfRepositories({ plan: null, repositories: [] })).toBeNull();
  });

  it('says to set a plan repository for several repositories, and that there is no repository for none', () => {
    expect(noHomeWhy({ plan: null, repositories: ['a/a', 'b/b'] })).toBe('set-plan');
    expect(noHomeWhy({ plan: null, repositories: [] })).toBe('no-repository');
    expect(LAWS_NONE_TEXT['set-plan']).toContain('Set a plan repository');
  });
});

describe('the filter', () => {
  it('keeps the laws of a domain\'s folder or naming it in Also, and every product law', () => {
    expect(lawsOfDomain(LAWS, 'invoicing').map((l) => l.id)).toEqual(['BL-PRODUCT-1', 'BL-QUOTES-1']);
    expect(lawsOfDomain(LAWS, 'planning').map((l) => l.id)).toEqual(['BL-PRODUCT-1', 'BL-PLANNING-1']);
    expect(lawsOfDomain(LAWS, null)).toHaveLength(4);
  });

  it('names a law\'s domains, its folder first, and none for a product law', () => {
    expect(domainsOfLaw(LAWS[1] as BusinessLaw)).toEqual(['quotes', 'invoicing']);
    expect(domainsOfLaw(LAWS[0] as BusinessLaw)).toEqual([]);
  });

  it('counts the laws only when they were read', () => {
    expect(lawCountOf(READ)).toBe(4);
    expect(lawCountOf({ state: 'none', why: 'no-pack' })).toBeNull();
  });

  it('writes a file link at the pack\'s commit and the owners as logins', () => {
    expect(lawFileHref('acme/plan', 'abc', '.omni-loop/knowledge/domains/a b/business-laws.md')).toBe('https://github.com/acme/plan/blob/abc/.omni-loop/knowledge/domains/a%20b/business-laws.md');
    expect(ownersLine(['pm', 'lead'])).toBe('@pm, @lead');
    expect(ownersLine([])).toContain('not named');
  });
});

describe('the section', () => {
  it('lists each law with its statement, Why, domains, owner and a link to its file, and offers no edit', () => {
    const html = section(READ);
    expect(html).toContain('data-law="BL-QUOTES-1"');
    expect(text(html)).toContain('The rule BL-QUOTES-1. Because BL-QUOTES-1. quotes , invoicing — @pm');
    expect(html).toContain('href="https://github.com/acme/plan/blob/abc123/.omni-loop/knowledge/domains/quotes/business-laws.md"');
    expect(html).toContain(`href="/app/products/${PRODUCT}/knowledge/domains/quotes"`);
    expect(text(html)).toContain('Everywhere');
    expect(html).not.toMatch(/<button|<form|<input|<textarea|<select/);
  });

  it('is filtered through ?domain=<key>, saying what it filters by and how to clear it', () => {
    const html = section(READ, { domain: 'planning' });
    expect(html).toContain('data-law="BL-PLANNING-1"');
    expect(html).toContain('data-law="BL-PRODUCT-1"');
    expect(html).not.toContain('data-law="BL-QUOTES-1"');
    expect(html).toContain('data-domain-filter="planning"');
  });

  it('says so when no law names the domain asked for, and when there is no law at all', () => {
    expect(text(section({ ...READ, laws: [LAWS[3] as BusinessLaw] }, { domain: 'quotes' }))).toContain('No business law names quotes.');
    expect(text(section({ ...READ, laws: [] }))).toContain('No business law yet.');
  });

  it.each(['set-plan', 'no-repository', 'no-pack', 'unreadable'] as const)('says why there is nothing to read: %s', (why) => {
    const html = section({ state: 'none', why });
    expect(html).toContain(`data-laws-none="${why}"`);
    expect(text(html)).toContain(text(LAWS_NONE_TEXT[why]));
  });
});

describe('a domain\'s page', () => {
  const domain = TAB.domains.entries[0] as (typeof TAB.domains.entries)[number];
  const page = (laws?: LawsRead) => renderToStaticMarkup(createElement(DomainItem, { tab: TAB, source: { kind: 'live' }, entry: { ...domain, key: 'quotes' }, query: {}, ...(laws === undefined ? {} : { laws }) }));

  it('lists the laws of that domain', () => {
    const html = page(READ);
    expect(html).toContain('data-law="BL-QUOTES-1"');
    expect(html).toContain('data-law="BL-QUOTES-2"');
    expect(html).not.toContain('data-law="BL-PLANNING-1"');
  });

  it('says why there is none to list, and shows nothing when the laws were not read', () => {
    expect(text(page({ state: 'none', why: 'no-pack' }))).toContain(text(LAWS_NONE_TEXT['no-pack']));
    expect(text(page({ ...READ, laws: [] }))).toContain('No business law yet.');
    expect(page()).not.toContain('Business laws');
  });

  it('draws the same list on its own', () => {
    expect(renderToStaticMarkup(createElement(DomainLaws, { product: PRODUCT, domain: 'planning', read: READ }))).toContain('data-law="BL-PLANNING-1"');
  });
});

describe('the Differs for column (PRD 3375 s4)', () => {
  it('writes a check as its way and age, past the limit in the warning tone, and unchecked as not checked', () => {
    expect(variantCheckView(checked('live', '2026-11-18'), 30, TODAY)).toEqual({ text: 'live · 12d', tone: 'fresh' });
    expect(variantCheckView(checked('code', '2026-11-30'), 30, TODAY)).toEqual({ text: 'code · 0d', tone: 'fresh' });
    expect(variantCheckView(checked('live', '2026-10-31'), 30, TODAY)).toEqual({ text: 'live · 30d', tone: 'fresh' });
    expect(variantCheckView(checked('code', '2026-10-21'), 30, TODAY)).toEqual({ text: 'code · 40d · stale', tone: 'stale' });
    expect(variantCheckView(checked('unchecked', null), 30, TODAY)).toEqual({ text: 'not checked', tone: 'unchecked' });
  });

  it('links a variant to its row in Law variants', () => {
    expect(variantHref(PRODUCT, 'new-quotes')).toBe(`/app/products/${PRODUCT}/knowledge/law-variants#new-quotes`);
    expect(variantHref(PRODUCT, 'a b')).toMatch(/#a%20b$/);
  });

  it('keeps the variants naming a law, with the audiences on for them in the file\'s order, and none for a law no variant names', () => {
    const views = variantsFor(WITH_VARIANTS, 'BL-QUOTES-1', PRODUCT);
    expect(views.map((v) => v.id)).toEqual(['v-fresh', 'v-stale']);
    expect(views[0]).toMatchObject({ audiences: ['Internal', 'New tenants'], feature: 'Feature of v-fresh', condition: 'v-fresh-flag', check: { text: 'live · 12d' } });
    expect(variantsFor(WITH_VARIANTS, 'BL-PRODUCT-1', PRODUCT)).toEqual([]);
    expect(variantsFor(READ, 'BL-QUOTES-1', PRODUCT)).toEqual([]);
    expect(variantsFor(UNREADABLE, 'BL-QUOTES-1', PRODUCT)).toEqual([]);
  });

  it('draws the column unless the file does not read', () => {
    expect(hasDiffersColumn(WITH_VARIANTS)).toBe(true);
    expect(hasDiffersColumn(READ)).toBe(true);
    expect(hasDiffersColumn(UNREADABLE)).toBe(false);
  });

  it('shows a line per variant of a named law: badges, feature linking to its row, the key as code and the check', () => {
    const html = section(WITH_VARIANTS);
    const row = /<tr[^>]*data-law="BL-QUOTES-1".*?<\/tr>/s.exec(html)?.[0] ?? '';
    expect(text(html)).toContain('Domains Differs for Owner');
    expect(text(row)).toContain('Internal New tenants Feature of v-fresh v-fresh-flag live · 12d Internal New tenants Feature of v-stale v-stale-flag code · 60d · stale');
    expect(row).toContain(`href="/app/products/${PRODUCT}/knowledge/law-variants#v-fresh"`);
    expect(row).toContain('<code>v-fresh-flag</code>');
    expect(row).toContain('data-check="fresh"');
    expect(row).toContain('data-check="stale"');
    expect(/<tr[^>]*data-law="BL-QUOTES-2".*?<\/tr>/s.exec(html)?.[0]).toContain('data-check="unchecked"');
  });

  it('shows a dash for a law no variant names', () => {
    const row = /<tr[^>]*data-law="BL-PLANNING-1".*?<\/tr>/s.exec(section(WITH_VARIANTS))?.[0] ?? '';
    expect(row).toContain('<td data-differs="true">—</td>');
  });

  it('draws the column on a domain\'s page too', () => {
    const html = renderToStaticMarkup(createElement(DomainLaws, { product: PRODUCT, domain: 'quotes', read: WITH_VARIANTS }));
    expect(text(html)).toContain('Differs for');
    expect(html).toContain('data-variant="v-fresh"');
  });

  it('draws the table without its column, laws still listed, when the file does not read', () => {
    const html = section(UNREADABLE);
    expect(html).not.toContain('Differs for');
    expect(html).not.toContain('data-differs');
    expect(html).toContain('data-law="BL-QUOTES-1"');
    expect(renderToStaticMarkup(createElement(DomainLaws, { product: PRODUCT, domain: 'quotes', read: UNREADABLE }))).not.toContain('Differs for');
  });

  it('says where the laws were read in a short line', () => {
    expect(text(section(READ))).toContain('Read from acme/plan · newest merge');
  });
});

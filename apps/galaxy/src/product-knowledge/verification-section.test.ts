import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import { parseLawChecks } from 'omni-loop/kit/lib/knowledge/law-checks.ts';
import { parseLawVariants } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import type { LawsRead } from './business-laws-section';
import { demoKnowledgeTab } from './KnowledgeTab';
import type { KnowledgeTab } from './product-knowledge.contract';
import { VerificationSection } from './VerificationSection';
import { legalVerifiedFor, shortSha, verificationViewOf } from './verification-section';

vi.mock('server-only', () => ({}));
vi.mock('./constituents/knowledge-reader', () => ({ knowledgeReader: () => Promise.resolve({ kind: 'demo' }) }));

// The Verification section (PRD 3475 s7): the domains' rows, what is still to verify, each state the page is
// in and the markup, which has no control. The clock is always passed in.

const PRODUCT = 'demo-product-1';
const TAB = demoKnowledgeTab(PRODUCT) as KnowledgeTab;
const TODAY = new Date('2026-11-30T12:00:00Z');
const law = (id: string, domain: string, over: Partial<BusinessLaw> = {}): BusinessLaw => ({
  id, statement: `The rule ${id}.`, why: null, also: [], scope: domain === 'product' ? 'product' : 'domain', domain, file: `.omni-loop/knowledge/domains/${domain}/business-laws.md`, problems: [], ...over,
});
const LAWS = [law('BL-INVOICING-1', 'invoicing'), law('BL-INVOICING-2', 'invoicing'), law('BL-PLANNING-1', 'planning'), law('BL-QUOTES-1', 'quotes')];

const variants = parseLawVariants(JSON.stringify({
  version: 2, staleAfterDays: 30,
  dimensions: [{ id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] }],
  holds: { 'BL-PLANNING-1': { country: ['FR'] } }, variants: [],
}));
const checks = parseLawChecks(JSON.stringify({
  version: 1,
  checks: [
    { id: 'BL-INVOICING-1', how: 'live', setup: { country: 'FR' }, on: '2026-11-27', release: 'v3.16.0' },
    { id: 'BL-INVOICING-1', how: 'live', setup: { country: 'BE' }, on: '2026-11-20', release: 'v3.16.0' },
    { id: 'BL-INVOICING-2', how: 'live', setup: { country: 'FR' }, on: '2026-11-27' },
    { id: 'BL-INVOICING-2', how: 'live', setup: { country: 'BE' }, on: '2026-10-02', release: 'v3.14.0' },
    { id: 'BL-QUOTES-1', how: 'untestable', setup: { country: 'FR' }, on: '2026-11-25', reason: 'Only visible in the database' },
    { id: 'BL-QUOTES-1', how: 'untestable', setup: { country: 'BE' }, on: '2026-11-25', reason: 'Only visible in the database' },
    { id: 'L-PRIVACY-2', how: 'untestable', setup: {}, on: '2026-11-28', reason: 'Only visible in the database' },
  ],
}));
if (!variants.ok || !checks.ok) throw new Error('the fixtures do not read');
type ReadOf = Extract<LawsRead, { state: 'read' }>;
const NONE: ReadOf = { state: 'read', home: 'acme/plan', sha: '0123456789abcdef', laws: LAWS, owners: [], variants: { state: 'none' }, today: TODAY };
const READ: ReadOf = {
  ...NONE,
  variants: { state: 'read', file: 'v.json', variants: variants.value },
  checks: { state: 'read', file: '.omni-loop/knowledge/product/law-checks.json', checks: checks.value },
};
const UNREADABLE: ReadOf = { ...NONE, checks: { state: 'unreadable', file: '.omni-loop/knowledge/product/law-checks.json', problems: ['checks[4].setup.country — ES is not a value of country', 'x'], note: 'n' } };

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
const page = (read: LawsRead) => renderToStaticMarkup(createElement(VerificationSection, { tab: TAB, read }));

describe('the state', () => {
  it('is the Business laws text when there is no law home, no pack or it was unreadable', () => {
    expect(verificationViewOf({ state: 'none', why: 'no-pack' }, PRODUCT)).toEqual({ state: 'none', why: 'no-pack' });
  });

  it('is no file when the pack holds no checks file, and names the file to add', () => {
    expect(verificationViewOf(NONE, PRODUCT)).toEqual({ state: 'no-file', home: 'acme/plan', file: 'product/law-checks.json' });
    expect(verificationViewOf({ ...NONE, checks: { state: 'none' } }, PRODUCT)).toMatchObject({ state: 'no-file' });
  });

  it('is a file that does not read, with the commit and its first problem', () => {
    expect(verificationViewOf(UNREADABLE, PRODUCT)).toMatchObject({ state: 'unreadable', sha: '0123456789abcdef', problem: 'checks[4].setup.country — ES is not a value of country' });
    expect(shortSha('0123456789abcdef')).toBe('0123456');
  });
});

describe('the table', () => {
  const view = verificationViewOf(READ, PRODUCT);
  if (view.state !== 'table') throw new Error('not a table');

  it('has a row per domain with its counts, Complete when no law is stale or never checked, else what blocks it', () => {
    expect(view.domains.map(({ domain, laws, verified, stale, notTestable, neverChecked, complete, blocks }) => ({ domain, laws, verified, stale, notTestable, neverChecked, complete, blocks }))).toEqual([
      { domain: 'invoicing', laws: 2, verified: 1, stale: 1, notTestable: 0, neverChecked: 0, complete: false, blocks: '1 stale' },
      { domain: 'planning', laws: 1, verified: 0, stale: 0, notTestable: 0, neverChecked: 1, complete: false, blocks: '1 never checked' },
      { domain: 'quotes', laws: 1, verified: 0, stale: 0, notTestable: 1, neverChecked: 0, complete: true, blocks: '' },
    ]);
    expect(view.domains[0]?.href).toBe(`/app/products/${PRODUCT}/knowledge/business-laws?domain=invoicing`);
  });

  it('lists the laws still to verify, each with the setup behind it, and not one that is verified or not testable', () => {
    expect(view.toVerify.map(({ id, state, setup }) => ({ id, state, setup }))).toEqual([
      { id: 'BL-INVOICING-2', state: 'stale', setup: 'Belgium · last live 2026-10-02 · v3.14.0' },
      { id: 'BL-PLANNING-1', state: 'never checked', setup: 'France' },
    ]);
    expect(view.toVerify[0]?.href).toBe(`/app/products/${PRODUCT}/knowledge/business-laws?domain=invoicing`);
  });

  it('is on the caller\'s clock: two months later every check is stale, a not testable one too', () => {
    const later = verificationViewOf({ ...READ, today: new Date('2027-01-30T00:00:00Z') }, PRODUCT);
    if (later.state !== 'table') throw new Error('not a table');
    expect(later.toVerify.map(({ id, state }) => `${id} ${state}`)).toEqual(['BL-INVOICING-1 stale', 'BL-INVOICING-2 stale', 'BL-PLANNING-1 never checked', 'BL-QUOTES-1 stale']);
  });

  it('has no To verify once every domain is complete', () => {
    const done = verificationViewOf({ ...READ, laws: [law('BL-QUOTES-1', 'quotes')] }, PRODUCT);
    if (done.state !== 'table') throw new Error('not a table');
    expect(done.domains.map(({ complete }) => complete)).toEqual([true]);
    expect(done.toVerify).toEqual([]);
  });
});

describe('a Legal entry\'s verification', () => {
  it('is its status when a check names it, and none when no check does', () => {
    expect(legalVerifiedFor({ ...READ, variants: { state: 'none' } }, 'L-PRIVACY-2')).toMatchObject({ tone: 'untestable', text: 'not testable', title: 'not testable — Only visible in the database' });
    expect(legalVerifiedFor(READ, 'L-PRIVACY-3')).toBeNull();
    expect(legalVerifiedFor(NONE, 'L-PRIVACY-2')).toBeNull();
    expect(legalVerifiedFor(UNREADABLE, 'L-PRIVACY-2')).toBeNull();
  });
});

describe('the markup', () => {
  it('draws the domains and To verify, with a link to the file and no control', () => {
    const html = page(READ);
    expect(text(html)).toContain('Verification Read from acme/plan · newest merge');
    expect(text(html)).toContain('Domain Laws Verified Stale Not testable Never checked Status');
    expect(text(html)).toContain('invoicing 2 1 1 0 0 1 stale');
    expect(text(html)).toContain('quotes 1 0 0 1 0 Complete');
    expect(text(html)).toContain('To verify Law Status Setup to check');
    expect(text(html)).toContain('BL-INVOICING-2 stale Belgium · last live 2026-10-02 · v3.14.0');
    expect(html).toContain('href="https://github.com/acme/plan/blob/0123456789abcdef/.omni-loop/knowledge/product/law-checks.json"');
    expect(html).not.toMatch(/<button|<form|<input|<textarea|<select/);
  });

  it('says No check yet and names the file when there is none', () => {
    const html = page(NONE);
    expect(text(html)).toContain('No check yet. Add product/law-checks.json in acme/plan .');
    expect(html).not.toContain('To verify');
  });

  it('names the commit and the first problem of a file that does not read', () => {
    const html = page(UNREADABLE);
    expect(text(html)).toContain('law-checks.json does not read at 0123456 .');
    expect(text(html)).toContain('checks[4].setup.country — ES is not a value of country');
    expect(html).not.toContain('Domains');
  });

  it('says why when there is no law to read', () => {
    expect(text(page({ state: 'none', why: 'set-plan' }))).toContain('Set a plan repository');
  });
});

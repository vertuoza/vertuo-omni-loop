import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import { lawVariantsOfVersion1, parseLawVariants, type LawVariants, type LawVariantsVersion1 } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import type { LawsRead } from './business-laws-section';
import { LawVariantsSection } from './LawVariantsSection';
import { demoKnowledgeTab } from './KnowledgeTab';
import { lawVariantCountOf, lawVariantsViewOf, shortSha } from './law-variants-section';
import type { KnowledgeTab } from './product-knowledge.contract';

vi.mock('server-only', () => ({}));
vi.mock('./constituents/knowledge-reader', () => ({ knowledgeReader: () => Promise.resolve({ kind: 'demo' }) }));

// The Law variants section (PRD 3375 s5): the matrix's rows and cells, the count, each state the page is in,
// and the markup, which has no control. The clock is always passed in.

const PRODUCT = 'demo-product-1';
const TAB = demoKnowledgeTab(PRODUCT) as KnowledgeTab;
const TODAY = new Date('2026-11-30T12:00:00Z');
const law = (id: string): BusinessLaw => ({ id, statement: `The rule ${id}.`, why: null, also: [], scope: 'domain', domain: 'planning', file: '.omni-loop/knowledge/domains/planning/business-laws.md', problems: [] });
type LawVariant = LawVariantsVersion1['variants'][number];
const variant = (id: string, over: Partial<LawVariant> = {}): LawVariant => ({
  id, condition: { kind: 'flag', key: `${id}-flag` }, feature: `Feature of ${id}`, on: `on text of ${id}`, off: `off text of ${id}`,
  audiences: { INTERNAL: 'on', BETA: 'off' }, laws: ['BL-PLANNING-1'], legal: ['L-INVOICING-1', 'L-COOK-1'],
  checked: { how: 'live', on: '2026-11-18', release: 'v3.15.9', note: 'seen on QA' }, ...over,
});
const FILE: LawVariants = lawVariantsOfVersion1({
  version: 1, staleAfterDays: 30,
  audiences: [{ id: 'INTERNAL', label: 'Internal' }, { id: 'BETA', label: 'Beta', note: 'the opt-in group' }, { id: 'new-tenants', label: 'New tenants' }],
  variants: [
    variant('v-fresh'),
    variant('v-stale', { checked: { how: 'code', on: '2026-10-01', release: null, note: null }, laws: [], legal: [], audiences: { 'new-tenants': 'off' } }),
    variant('v-unchecked', { checked: { how: 'unchecked', on: null, release: null, note: null }, laws: ['BL-GONE-1'] }),
  ],
});
const BASE: LawsRead = { state: 'read', home: 'acme/plan', sha: '0123456789abcdef', laws: [law('BL-PLANNING-1')], owners: [], variants: { state: 'none' }, today: TODAY };
type ReadOf = Extract<LawsRead, { state: 'read' }>;
const READ = { ...BASE, variants: { state: 'read', file: '.omni-loop/knowledge/product/law-variants.json', variants: FILE } } as ReadOf;
const UNREADABLE = { ...BASE, variants: { state: 'unreadable', file: '.omni-loop/knowledge/product/law-variants.json', problems: ['variants[0].on — required', 'x'], note: 'n' } } as ReadOf;

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
const page = (read: LawsRead) => renderToStaticMarkup(createElement(LawVariantsSection, { tab: TAB, read }));

describe('the count', () => {
  it('is the variants of a file that reads, zero with no file, and none when nothing could be read', () => {
    expect(lawVariantCountOf(READ)).toBe(3);
    expect(lawVariantCountOf(BASE)).toBe(0);
    expect(lawVariantCountOf(UNREADABLE)).toBeNull();
    expect(lawVariantCountOf({ state: 'none', why: 'no-pack' })).toBeNull();
  });
});

describe('the state', () => {
  it('is the Business laws text when there is no law home, no pack or it was unreadable', () => {
    expect(lawVariantsViewOf({ state: 'none', why: 'set-plan' }, PRODUCT, [])).toEqual({ state: 'none', why: 'set-plan' });
  });

  it('is no file, a file with no variant, or a file that does not read with its first problem', () => {
    expect(lawVariantsViewOf(BASE, PRODUCT, [])).toEqual({ state: 'no-file', home: 'acme/plan' });
    const empty = { ...BASE, variants: { state: 'read', file: 'f.json', variants: { ...FILE, variants: [] } } } as ReadOf;
    expect(lawVariantsViewOf(empty, PRODUCT, [])).toEqual({ state: 'no-variant', home: 'acme/plan', file: 'f.json' });
    expect(lawVariantsViewOf(UNREADABLE, PRODUCT, [])).toMatchObject({ state: 'unreadable', sha: '0123456789abcdef', problem: 'variants[0].on — required' });
    expect(shortSha('0123456789abcdef')).toBe('0123456');
  });

  it('is the matrix: a cell per declared audience in the file\'s order, `—` for one a variant leaves out', () => {
    const view = lawVariantsViewOf(READ, PRODUCT, ['L-INVOICING-1']);
    if (view.state !== 'matrix') throw new Error('not a matrix');
    expect(view.audiences.map((a) => a.label)).toEqual(['Internal', 'Beta', 'New tenants']);
    expect(view.rows.map((row) => row.cells)).toEqual([['on', 'off', '—'], ['—', '—', 'off'], ['on', 'off', '—']]);
    expect(view.fileHref).toBe('https://github.com/acme/plan/blob/0123456789abcdef/.omni-loop/knowledge/product/law-variants.json');
  });

  it('links a law to its file and a Legal entry to its page only when they exist, and reads each check on the caller\'s clock', () => {
    const view = lawVariantsViewOf(READ, PRODUCT, ['L-INVOICING-1']);
    if (view.state !== 'matrix') throw new Error('not a matrix');
    const [fresh, stale, unchecked] = view.rows;
    expect(fresh?.laws).toEqual([{ id: 'BL-PLANNING-1', href: 'https://github.com/acme/plan/blob/0123456789abcdef/.omni-loop/knowledge/domains/planning/business-laws.md' }]);
    expect(unchecked?.laws).toEqual([{ id: 'BL-GONE-1', href: null }]);
    expect(fresh?.legal).toEqual([{ id: 'L-INVOICING-1', href: `/app/products/${PRODUCT}/knowledge/legal/L-INVOICING-1` }, { id: 'L-COOK-1', href: null }]);
    expect(fresh?.check).toEqual({ text: 'live · 12d', tone: 'fresh' });
    expect(stale?.check).toEqual({ text: 'code · 60d · stale', tone: 'stale' });
    expect(unchecked?.check).toEqual({ text: 'not checked', tone: 'unchecked' });
    expect(fresh).toMatchObject({ checkedOn: '2026-11-18', release: 'v3.15.9', on: 'on text of v-fresh', off: 'off text of v-fresh', note: 'seen on QA' });
  });
});

describe('the page', () => {
  it('draws a column per audience, a row per variant with its condition under it, and each cell on, off or a dash', () => {
    const html = page(READ);
    expect(text(html)).toContain('Law variants Read from acme/plan · newest merge');
    expect(text(html)).toContain('Variant Internal Beta New tenants Laws Legal Checked');
    expect(html).toContain('title="the opt-in group"');
    expect(html).toContain('id="v-fresh"');
    expect(text(html)).toContain('Feature of v-fresh flag v-fresh-flag');
    expect([...html.matchAll(/data-cell="([^"]+)"/g)].slice(0, 3).map((m) => m[1])).toEqual(['on', 'off', '—']);
    expect(text(html)).toContain('live · 12d 2026-11-18 · v3.15.9');
    expect(html).toContain('data-check="stale"');
    expect(html).toContain('data-check="unchecked"');
  });

  it('puts the on and off text and the check\'s note in a disclosure under each row, and links the file', () => {
    const html = page(READ);
    expect(text(html)).toContain('On and off On on text of v-fresh Off off text of v-fresh seen on QA');
    expect(html).toContain('data-variant-detail="v-fresh"');
    expect(html).toContain('data-primary="true" href="https://github.com/acme/plan/blob/0123456789abcdef/.omni-loop/knowledge/product/law-variants.json"');
    expect(html).toContain('href="/app/products/demo-product-1/knowledge/legal/L-INVOICING-1"');
    expect(html).not.toMatch(/<button|<form|<input|<textarea|<select/);
  });

  it('says there is no law variant and names the file to add, when there is no file', () => {
    const html = page(BASE);
    expect(text(html)).toContain('No law variant yet. Add product/law-variants.json in acme/plan');
    expect(html).not.toContain('<table');
  });

  it('shows a notice naming the pack\'s commit with the first problem under it, and no matrix, when the file does not read', () => {
    const html = page(UNREADABLE);
    expect(text(html)).toContain('law-variants.json does not read at 0123456 . variants[0].on — required');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('<table');
  });

  it('says what Business laws says when there is no law home, no pack or it was unreadable', () => {
    const html = page({ state: 'none', why: 'no-pack' });
    expect(text(html)).toContain('The law home has no knowledge pack yet');
    expect(html).toContain('data-law-variants-none="no-pack"');
    expect(text(html)).not.toContain('Read from');
  });
});

describe('a version 2 file (PRD 3475 s1)', () => {
  const V2 = parseLawVariants(JSON.stringify({
    version: 2,
    dimensions: [
      { id: 'rollout', label: 'Rollout group', values: [{ id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }] },
      { id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro', note: 'the middle pack' }] },
    ],
    variants: [{
      id: 'v-two', condition: { kind: 'flag', key: 'v-two' }, feature: 'Feature of v-two', on: 'on', off: 'off',
      audiences: { rollout: { BETA: 'on' } }, laws: ['BL-PLANNING-1'], legal: [], checked: { how: 'live', on: '2026-11-18' },
    }],
    holds: { 'BL-PLANNING-1': { rollout: ['BETA'] }, 'L-COOK-1': { pack: ['pro'] } },
  }));
  const readOf = (): ReadOf => {
    if (!V2.ok) throw new Error(V2.problems.join('\n'));
    return { ...BASE, variants: { state: 'read', file: 'f.json', variants: V2.value } };
  };

  it('groups the columns by dimension and lists where each restricted id holds', () => {
    const view = lawVariantsViewOf(readOf(), PRODUCT, []);
    if (view.state !== 'matrix') throw new Error('not a matrix');
    expect(view.groups.map((g) => [g.label, g.columns.map((c) => c.label)])).toEqual([['Rollout group', ['Beta', 'General']], ['Pack', ['Pro']]]);
    expect(view.holds).toEqual([
      { ref: { id: 'BL-PLANNING-1', href: 'https://github.com/acme/plan/blob/0123456789abcdef/.omni-loop/knowledge/domains/planning/business-laws.md' }, groups: [{ dimension: 'Rollout group', values: ['Beta'] }] },
      { ref: { id: 'L-COOK-1', href: null }, groups: [{ dimension: 'Pack', values: ['Pro'] }] },
    ]);
  });

  it('draws a header group per dimension over a column per value, any cells and a Holds in table', () => {
    const html = page(readOf());
    expect(html).toContain('data-dimension="pack"');
    expect(html.match(/data-group-start="true"/g)).toHaveLength(2);
    expect(text(html)).toContain('Variant Rollout group Beta General Pack Pro Laws Legal Checked');
    expect([...html.matchAll(/data-cell="([^"]+)"/g)].map((m) => m[1])).toEqual(['on', '—', 'any']);
    expect(text(html)).toContain('Holds in Law or entry Holds in');
    expect(text(html)).toContain('Rollout group Beta');
    expect(html).toContain('data-holds="L-COOK-1"');
  });

  it('draws a one-dimension file with its single header row and no Holds in table', () => {
    const html = page(READ);
    expect(html).not.toContain('data-dimension');
    expect(html).not.toContain('data-holds');
  });

  it('draws a column per value of each dimension, — for a value left out and any for a dimension the variant does not name', () => {
    if (!V2.ok) throw new Error(V2.problems.join('\n'));
    const view = lawVariantsViewOf({ ...BASE, variants: { state: 'read', file: 'f.json', variants: V2.value } }, PRODUCT, []);
    if (view.state !== 'matrix') throw new Error('not a matrix');
    expect(view.audiences).toEqual([
      { id: 'rollout.BETA', label: 'Beta', note: null },
      { id: 'rollout.GENERAL', label: 'General', note: null },
      { id: 'pack.pro', label: 'Pro', note: 'the middle pack' },
    ]);
    expect(view.rows.map((row) => row.cells)).toEqual([['on', '—', 'any']]);
  });
});

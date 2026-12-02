// PRD 3475, s2: `product/law-checks.json` says, per business law or Legal entry, when it was verified against
// the running product, on which setup and on which release. This module reads it, refuses what is wrong by
// JSON path, and computes a law's status and a domain's summary on the caller's clock. Every law, country,
// pack and release here is fictional.
import { describe, expect, it } from 'vitest';
import {
  domainSummaries,
  domainSummary,
  domainSummaryLine,
  LAW_CHECKS_FILE,
  lawCheckProblems,
  lawChecksDiff,
  lawChecksOfPackFiles,
  lawStatus,
  lawStatusText,
  parseLawChecks,
  verifiedLines,
  type LawChecks,
} from './law-checks.ts';
import { parseLawVariants, type LawVariants, type LawVariantsFound } from './law-variants.ts';

const TODAY = new Date('2026-12-01T10:00:00Z');
const LAWS = ['BL-PLANNING-2', 'BL-INVOICING-3', 'BL-INVOICING-4'];

/** The spec's version 2 variants, trimmed to what a check reads: country covered, BL-INVOICING-3 held in Belgium only. */
function variants(change: (file: Record<string, unknown>) => void = () => {}): LawVariants {
  const file: Record<string, unknown> = {
    version: 2,
    dimensions: [
      { id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] },
      { id: 'rollout', label: 'Rollout group', values: [{ id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }] },
      { id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro' }, { id: 'enterprise', label: 'Enterprise' }] },
    ],
    holds: { 'BL-INVOICING-3': { country: ['BE'] } },
    variants: [],
  };
  change(file);
  const read = parseLawVariants(JSON.stringify(file));
  if (!read.ok) throw new Error(read.problems.join('\n'));
  return read.value;
}

const READ: LawVariantsFound = { state: 'read', file: 'k/product/law-variants.json', variants: variants() };

type Record_ = Record<string, unknown>;

/** The spec's example checks file, as an object a test may change before it is written as text. */
const example = () => ({
  version: 1,
  staleAfterDays: 30,
  checks: [
    { id: 'BL-INVOICING-3', how: 'live', setup: { country: 'BE', rollout: 'GENERAL', pack: 'pro' }, on: '2026-11-30', release: 'v3.16.0', reason: null, note: null },
    { id: 'L-PRIVACY-2', how: 'untestable', setup: {}, on: '2026-11-28', release: null, reason: 'Only visible in the database', note: null },
  ] as Record_[],
});

/** The example with `change` made to it, read: the checks it holds, or the test fails naming why. */
function read(file: unknown): LawChecks {
  const result = parseLawChecks(JSON.stringify(file));
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.value;
}

/** What `parseLawChecks` refuses of the example after `change`. */
function refused(change: (file: ReturnType<typeof example>) => void): string[] {
  const file = example();
  change(file);
  const result = parseLawChecks(JSON.stringify(file));
  return result.ok ? [] : result.problems;
}

/** A checks file of these records, every field the test leaves out filled as a live check today. */
function checks(...records: Record_[]): LawChecks {
  return read({ version: 1, checks: records.map((record) => ({ how: 'live', setup: {}, on: '2026-12-01', ...record })) });
}

describe('parseLawChecks — the file alone (PRD 3475)', () => {
  it('reads the spec example, filling what it leaves out', () => {
    const result = parseLawChecks(JSON.stringify({ version: 1, checks: [{ id: 'BL-PLANNING-2', how: 'code', setup: {}, on: '2026-11-01' }] }));
    expect(result).toEqual({
      ok: true,
      value: { version: 1, staleAfterDays: 30, checks: [{ id: 'BL-PLANNING-2', how: 'code', setup: {}, on: '2026-11-01', release: null, reason: null, note: null }] },
    });
    expect(parseLawChecks(JSON.stringify(example())).ok).toBe(true);
    expect(LAW_CHECKS_FILE).toBe('law-checks.json');
  });

  it('reads a file with no check at all', () => {
    expect(parseLawChecks('{ "version": 1, "checks": [] }')).toMatchObject({ ok: true, value: { checks: [] } });
  });

  it.each([
    ['an unknown key', (f: ReturnType<typeof example>) => { Object.assign(f.checks[0] ?? {}, { tested: true }); }, 'checks[0].tested — not a known field'],
    ['an unknown key at the top', (f: ReturnType<typeof example>) => { Object.assign(f, { owner: 'pm' }); }, 'owner — not a known field'],
    ['untestable with no reason', (f: ReturnType<typeof example>) => { Object.assign(f.checks[1] ?? {}, { reason: null }); }, 'checks[1].reason — an untestable check needs its reason'],
    ['untestable with an empty reason', (f: ReturnType<typeof example>) => { Object.assign(f.checks[1] ?? {}, { reason: ' ' }); }, 'checks[1].reason — an untestable check needs its reason'],
    ['a reason on a live check', (f: ReturnType<typeof example>) => { Object.assign(f.checks[0] ?? {}, { reason: 'Seen once' }); }, 'checks[0].reason — only an untestable check carries a reason'],
    ['a missing day', (f: ReturnType<typeof example>) => { delete f.checks[0]?.on; }, 'checks[0].on — is missing'],
    ['a day that is none', (f: ReturnType<typeof example>) => { Object.assign(f.checks[0] ?? {}, { on: '2026-02-30' }); }, 'checks[0].on — must be a real day, YYYY-MM-DD'],
    ['a how that is none', (f: ReturnType<typeof example>) => { Object.assign(f.checks[0] ?? {}, { how: 'unchecked' }); }, 'checks[0].how — must be "live", "code" or "untestable"'],
    ['a missing setup', (f: ReturnType<typeof example>) => { delete f.checks[0]?.setup; }, 'checks[0].setup — is missing'],
    ['a setup value that is no text', (f: ReturnType<typeof example>) => { Object.assign(f.checks[0] ?? {}, { setup: { country: 2 } }); }, 'checks[0].setup.country — must be text'],
    ['another version', (f: ReturnType<typeof example>) => { Object.assign(f, { version: 2 }); }, 'version — must be 1'],
    ['a limit under a day', (f: ReturnType<typeof example>) => { Object.assign(f, { staleAfterDays: 0 }); }, 'staleAfterDays — must be 1 or more'],
    ['an about on two lines', (f: ReturnType<typeof example>) => { Object.assign(f, { about: 'one\ntwo' }); }, 'about — must be one line'],
  ])('refuses %s, by path', (_, change, problem) => {
    expect(refused(change)).toEqual([problem]);
  });

  it('says JSON that does not parse is none', () => {
    expect(parseLawChecks('{ "version": 1,')).toEqual({ ok: false, problems: [expect.stringMatching(/^does not parse as JSON: /)] });
  });
});

describe('lawCheckProblems — the file against the laws, the variants and today (PRD 3475)', () => {
  const grade = (file: LawChecks, seen: LawVariantsFound = READ, laws: readonly string[] | null = LAWS) => lawCheckProblems(file, { laws, variants: seen, today: TODAY });

  it('passes the spec example', () => {
    expect(grade(read(example()))).toEqual([]);
  });

  it.each([
    ['an id that is no law nor a Legal id', { id: 'BL-QUOTES-9' }, 'checks[0].id — BL-QUOTES-9 is none of this knowledge folder\'s business laws, nor shaped L-<CODE>-<n>'],
    ['a setup key that is no dimension', { id: 'BL-PLANNING-2', setup: { region: 'north' } }, 'checks[0].setup.region — not a declared dimension'],
    ['a setup value that is not one of its dimension', { id: 'BL-PLANNING-2', setup: { country: 'ES' } }, 'checks[0].setup.country — ES is not a value of country'],
    ['a setup outside the id\'s holds', { id: 'BL-INVOICING-3', setup: { country: 'FR' } }, 'checks[0].setup.country — FR is outside where BL-INVOICING-3 holds: country BE'],
    ['a day after today', { id: 'BL-PLANNING-2', on: '2026-12-02' }, 'checks[0].on — 2026-12-02 is after today, 2026-12-01'],
  ])('refuses %s, by path', (_, record, problem) => {
    expect(grade(checks(record))).toEqual([problem]);
  });

  it('accepts a Legal id it cannot look up here, and any id when the laws are not looked up', () => {
    expect(grade(checks({ id: 'L-PRIVACY-9' }))).toEqual([]);
    expect(grade(checks({ id: 'BL-QUOTES-9' }), READ, null)).toEqual([]);
  });

  it('accepts a setup inside the holds, and a dimension holds does not restrict', () => {
    expect(grade(checks({ id: 'BL-INVOICING-3', setup: { country: 'BE', pack: 'enterprise' } }))).toEqual([]);
  });

  it('refuses any setup key when there is no law-variants.json, since there is no dimension to name', () => {
    expect(grade(checks({ id: 'BL-PLANNING-2', setup: { country: 'BE' } }), { state: 'none' })).toEqual([
      'checks[0].setup.country — not a declared dimension: there is no law-variants.json',
    ]);
    expect(grade(checks({ id: 'BL-PLANNING-2' }), { state: 'none' })).toEqual([]);
  });

  it('does not grade the setups when law-variants.json does not read', () => {
    const unreadable: LawVariantsFound = { state: 'unreadable', file: 'k/product/law-variants.json', problems: ['x'], note: 'n' };
    expect(grade(checks({ id: 'BL-PLANNING-2', setup: { region: 'north' } }), unreadable)).toEqual([]);
  });
});

describe('lawStatus — a law\'s status on the caller\'s clock (PRD 3475)', () => {
  const V = variants();
  const FR = { id: 'BL-PLANNING-2', setup: { country: 'FR' }, on: '2026-11-30', release: 'v3.16.0' };
  const BE = { id: 'BL-PLANNING-2', setup: { country: 'BE' }, on: '2026-11-01', release: 'v3.15.0' };
  const day = (value: string) => new Date(`${value}T10:00:00Z`);

  it('reads never checked for the covered value no record names (acceptance 5)', () => {
    const status = lawStatus('BL-PLANNING-2', V, checks(FR), TODAY);
    expect(status.state).toBe('never checked');
    expect(status.behind.map(({ value, state }) => [value?.label, state])).toEqual([['Belgium', 'never checked']]);
    expect(lawStatusText(status, V)).toBe('never checked — Belgium');
  });

  it('reads verified once every covered value has a fresh record (acceptance 5)', () => {
    const status = lawStatus('BL-PLANNING-2', V, checks(FR, BE), TODAY);
    expect(status).toMatchObject({ state: 'verified', behind: [] });
    expect(lawStatusText(status, V)).toBe('live 2026-11-01 · v3.15.0');
  });

  it('reads day 30 as fresh and day 31 as stale, naming the value and the record behind it (acceptance 5)', () => {
    expect(lawStatus('BL-PLANNING-2', V, checks({ ...FR, on: '2026-11-01' }, BE), day('2026-12-01')).state).toBe('verified');
    const stale = lawStatus('BL-PLANNING-2', V, checks(FR, BE), day('2026-12-02'));
    expect(stale.state).toBe('stale');
    expect(stale.behind).toEqual([expect.objectContaining({ value: { dimension: 'country', value: 'BE', label: 'Belgium' }, state: 'stale', days: 31 })]);
    expect(lawStatusText(stale, V)).toBe('stale — Belgium (live 2026-11-01 · v3.15.0)');
  });

  it('lets the freshest record of a value decide, a later one in the file on the same day', () => {
    const older = { ...BE, on: '2026-09-01', release: 'v3.10.0' };
    expect(lawStatus('BL-PLANNING-2', V, checks(FR, BE, older), TODAY).state).toBe('verified');
    const sameDay = lawStatus('BL-PLANNING-2', V, checks(FR, BE, { ...BE, how: 'untestable', reason: 'Hidden' }), TODAY);
    expect(sameDay.values.find(({ value }) => value?.value === 'BE')?.state).toBe('not testable');
  });

  it('takes the worst value: never checked before stale', () => {
    const status = lawStatus('BL-PLANNING-2', V, checks({ ...FR, on: '2026-10-01', release: null }), TODAY);
    expect(status.state).toBe('never checked');
    expect(lawStatusText(status, V)).toBe('never checked — Belgium; stale — France (live 2026-10-01)');
  });

  it('covers only the values holds leaves the law', () => {
    const status = lawStatus('BL-INVOICING-3', V, checks({ id: 'BL-INVOICING-3', setup: { country: 'BE' } }), TODAY);
    expect(status.state).toBe('verified');
    expect(status.values.map(({ value }) => value?.value)).toEqual(['BE']);
  });

  it('reads not testable only when every value is, with its reason (acceptance 6)', () => {
    const untestable = (country: string) => ({ id: 'BL-PLANNING-2', how: 'untestable', setup: { country }, reason: 'Only visible in the database' });
    const all = lawStatus('BL-PLANNING-2', V, checks(untestable('FR'), untestable('BE')), TODAY);
    expect(all.state).toBe('not testable');
    expect(lawStatusText(all, V)).toBe('not testable — Only visible in the database');
    const mixed = lawStatus('BL-PLANNING-2', V, checks(untestable('FR'), BE), TODAY);
    expect(mixed.state).toBe('verified');
    expect(lawStatusText(mixed, V)).toBe('live 2026-11-01 · v3.15.0');
  });

  it('ages an untestable record too: past the limit it is stale', () => {
    const status = lawStatus('L-PRIVACY-2', null, checks({ id: 'L-PRIVACY-2', how: 'untestable', reason: 'Hidden', on: '2026-10-01' }), TODAY);
    expect(status.state).toBe('stale');
    expect(lawStatusText(status, null)).toBe('stale (untestable 2026-10-01)');
  });

  it('needs one record per law when no dimension is covered, naming the record\'s setup', () => {
    const uncovered = variants((file) => { file.dimensions = [{ id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro' }] }]; });
    expect(lawStatus('BL-PLANNING-2', uncovered, checks(), TODAY).values).toEqual([{ value: null, state: 'never checked', check: null, days: null }]);
    expect(lawStatusText(lawStatus('BL-PLANNING-2', uncovered, checks(), TODAY), uncovered)).toBe('never checked');
    const stale = lawStatus('BL-PLANNING-2', uncovered, checks({ id: 'BL-PLANNING-2', setup: { pack: 'pro' }, on: '2026-10-01', release: 'v3.14.0' }), TODAY);
    expect(lawStatusText(stale, uncovered)).toBe('stale — Pro (live 2026-10-01 · v3.14.0)');
    expect(lawStatus('BL-PLANNING-2', null, checks({ id: 'BL-PLANNING-2' }), TODAY).state).toBe('verified');
  });

  it('names a setup by its raw ids when there are no variants to label it', () => {
    const stale = lawStatus('BL-PLANNING-2', null, checks({ id: 'BL-PLANNING-2', setup: { country: 'BE' }, on: '2026-10-01' }), TODAY);
    expect(lawStatusText(stale, null)).toBe('stale — BE (live 2026-10-01)');
  });

  it('prints the Verified line the terminal and the knowledge MCP show', () => {
    expect(verifiedLines('BL-PLANNING-2', V, checks(FR, BE), TODAY)).toEqual(['Verified: live 2026-11-01 · v3.15.0']);
    expect(verifiedLines('BL-PLANNING-2', V, checks(FR), TODAY)).toEqual(['Verified: never checked — Belgium']);
  });
});

describe('domainSummary — a domain\'s laws, counted (PRD 3475)', () => {
  const V = variants((file) => { file.dimensions = [{ id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro' }] }]; file.holds = {}; });
  const law = (id: string, domain: string, also: string[] = []) => ({ id, scope: domain === 'product' ? 'product' as const : 'domain' as const, domain, also });
  const LAW_LIST = [
    law('BL-INVOICING-1', 'invoicing'),
    law('BL-INVOICING-2', 'invoicing'),
    law('BL-INVOICING-3', 'invoicing'),
    law('BL-PLANNING-1', 'planning', ['invoicing']),
    law('BL-PLANNING-2', 'planning'),
  ];
  const FILE = checks(
    { id: 'BL-INVOICING-1' },
    { id: 'BL-INVOICING-2', on: '2026-10-01' },
    { id: 'BL-INVOICING-3', how: 'untestable', reason: 'Hidden' },
    { id: 'BL-PLANNING-1' },
    { id: 'BL-PLANNING-2' },
  );

  it('counts each law in its domain and its Also: domains, and reads complete with no stale or never-checked law', () => {
    const invoicing = domainSummary('invoicing', LAW_LIST, V, FILE, TODAY);
    expect(invoicing).toMatchObject({ domain: 'invoicing', laws: 4, verified: 2, stale: 1, notTestable: 1, neverChecked: 0, complete: false });
    expect(invoicing.statuses.map(({ id }) => id)).toEqual(['BL-INVOICING-1', 'BL-INVOICING-2', 'BL-INVOICING-3', 'BL-PLANNING-1']);
    expect(domainSummary('planning', LAW_LIST, V, FILE, TODAY)).toMatchObject({ laws: 2, verified: 2, complete: true });
  });

  it('reads incomplete with a never-checked law', () => {
    expect(domainSummary('planning', [...LAW_LIST, law('BL-PLANNING-3', 'planning')], V, FILE, TODAY)).toMatchObject({ laws: 3, neverChecked: 1, complete: false });
  });

  it('counts a law of the whole product in every domain, as the Business laws table lists it', () => {
    const withProduct = [...LAW_LIST, law('BL-PRODUCT-1', 'product')];
    expect(domainSummary('planning', withProduct, V, checks({ id: 'BL-PLANNING-1' }, { id: 'BL-PLANNING-2' }, { id: 'BL-PRODUCT-1' }), TODAY)).toMatchObject({ laws: 3, complete: true });
  });

  it('summarises every domain the laws name, in the order they name them, and the product alone when it has only product laws', () => {
    expect(domainSummaries(LAW_LIST, V, FILE, TODAY).map(({ domain }) => domain)).toEqual(['invoicing', 'planning']);
    expect(domainSummaries([law('BL-PRODUCT-1', 'product')], V, FILE, TODAY).map(({ domain, laws }) => [domain, laws])).toEqual([['product', 1]]);
    expect(domainSummaries([], V, FILE, TODAY)).toEqual([]);
  });

  it('prints a domain\'s line, complete when it is', () => {
    expect(domainSummaryLine(domainSummary('invoicing', LAW_LIST, V, FILE, TODAY))).toBe('invoicing  4 laws · 2 verified · 1 stale · 1 not testable · 0 never checked');
    expect(domainSummaryLine(domainSummary('planning', LAW_LIST, V, FILE, TODAY))).toBe('planning  2 laws · 2 verified · 0 stale · 0 not testable · 0 never checked · complete');
    expect(domainSummaryLine(domainSummary('planning', [law('BL-PLANNING-2', 'planning')], V, FILE, TODAY))).toMatch(/^planning {2}1 law · /);
  });
});

describe('lawChecksDiff — what changed between two versions of the file (PRD 3475)', () => {
  const base = checks({ id: 'BL-PLANNING-2', setup: { country: 'BE' }, on: '2026-11-01' }, { id: 'BL-PLANNING-2', setup: { country: 'FR' }, on: '2026-11-02' });

  it('names each field of a changed record as old → new, and nothing else', () => {
    const head = checks({ id: 'BL-PLANNING-2', setup: { country: 'BE' }, on: '2026-11-30' }, { id: 'BL-PLANNING-2', setup: { country: 'FR' }, on: '2026-11-02' });
    expect(lawChecksDiff(base, head)).toEqual({
      added: [],
      removed: [],
      changed: [{ id: 'BL-PLANNING-2', setup: { country: 'BE' }, fields: [{ field: 'on', from: '2026-11-01', to: '2026-11-30' }] }],
    });
  });

  it('reads a record with a new setup as added, one gone as removed, and an absent file as no record', () => {
    const head = checks({ id: 'BL-PLANNING-2', setup: { country: 'BE' }, on: '2026-11-01' }, { id: 'BL-INVOICING-3', setup: { country: 'BE' }, how: 'untestable', reason: 'Hidden' });
    const diff = lawChecksDiff(base, head);
    expect(diff.added.map(({ id }) => id)).toEqual(['BL-INVOICING-3']);
    expect(diff.removed.map(({ setup }) => setup)).toEqual([{ country: 'FR' }]);
    expect(diff.changed).toEqual([]);
    expect(lawChecksDiff(null, base).added).toHaveLength(2);
    expect(lawChecksDiff(base, null).removed).toHaveLength(2);
    expect(lawChecksDiff(base, base)).toEqual({ added: [], removed: [], changed: [] });
  });

  it('matches a record by its setup whatever the order of its keys', () => {
    const one = checks({ id: 'BL-PLANNING-2', setup: { country: 'BE', pack: 'pro' }, how: 'code' });
    const two = checks({ id: 'BL-PLANNING-2', setup: { pack: 'pro', country: 'BE' }, how: 'untestable', reason: 'Hidden', release: 'v3.16.0' });
    expect(lawChecksDiff(one, two).changed[0]?.fields).toEqual([
      { field: 'how', from: 'code', to: 'untestable' },
      { field: 'release', from: '—', to: 'v3.16.0' },
      { field: 'reason', from: '—', to: 'Hidden' },
    ]);
  });
});

describe('lawChecksOfPackFiles — the checks a pack carries (PRD 3475)', () => {
  const PATH = '.omni-loop/knowledge/product/law-checks.json';

  it('reads none, the checks, or one note naming the first problem', () => {
    expect(lawChecksOfPackFiles([])).toEqual({ state: 'none' });
    expect(lawChecksOfPackFiles([{ path: PATH, content: JSON.stringify(example()) }])).toMatchObject({ state: 'read', file: PATH, checks: { checks: [{ id: 'BL-INVOICING-3' }, { id: 'L-PRIVACY-2' }] } });
    expect(lawChecksOfPackFiles([{ path: PATH, content: '{ "version": 2, "checks": [] }' }])).toEqual({
      state: 'unreadable',
      file: PATH,
      problems: ['version — must be 1'],
      note: `law checks: ${PATH} does not read — version — must be 1`,
    });
    expect(lawChecksOfPackFiles([{ path: 'docs/k/product/law-checks.json', content: '{' }], 'docs/k')).toMatchObject({ state: 'unreadable' });
  });
});

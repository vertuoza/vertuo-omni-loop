import { describe, expect, it } from 'vitest';
import { embedText, knowledgeEntries, type EntrySources } from './entries.ts';

// The pure entry builder (PRD 2707 s3), over the fixture packs of a fictional product, Acme: acme/widgets
// (the law home) and acme/api, each with its own ADRs and registers.

const ADR_67 = [
  '# ADR-0067 — A bad key still connects',
  '',
  '**Status:** adopted · **Date:** 2026-10-01 · **PRD:** #855 · **Layers:** api · **Domain:** access',
  '',
  '## Decision',
  '',
  'The client connects and lists the tools.',
].join('\n');

const RULES = [
  '# Rules',
  '',
  '## BR-PRODUCT-3',
  'A quote shows its total.',
  'Why: the customer must see what they pay.',
  'Enforced by: kit/quote.test.ts',
  'Locked: @anna, 2026-10-01',
  '',
  '## BR-PRODUCT-4',
  'A quote names its customer.',
  'Enforced by: kit/name.test.ts',
].join('\n');

const QUOTES_LAWS = [
  '## BL-QUOTES-1',
  'A quote can be sent only when its total including tax is above zero.',
  'Why: A customer who receives an empty quote stops trusting the contractor.',
  'Also: invoicing',
].join('\n');

const PRODUCT_LAWS = ['## BL-PRODUCT-1', 'Every price is shown with its tax.', 'Why: customers compare totals.'].join('\n');

const CONFIG = ['kit: 1', 'laws:', '  owners: [anna]'].join('\n');

const widgets = [
  { path: '.omni-loop/config.yml', content: CONFIG },
  { path: '.omni-loop/knowledge/adr/0067-a-bad-key-still-connects.md', content: ADR_67 },
  { path: '.omni-loop/knowledge/adr/README.md', content: '# Decisions' },
  { path: '.omni-loop/knowledge/product/rules.md', content: RULES },
  { path: '.omni-loop/knowledge/product/business-laws.md', content: PRODUCT_LAWS },
  { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', content: QUOTES_LAWS },
];

const api = [
  { path: '.omni-loop/knowledge/adr/0012-keys-are-hashed.md', content: '# ADR-0012 — Keys are hashed\n\n**Status:** accepted\n\nOnly the hash is kept.' },
  { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', content: '## BL-QUOTES-9\nNever read here.\nWhy: not the law home.' },
];

const sources = (over: Partial<EntrySources> = {}): EntrySources => ({
  repositories: [{ repo: 'acme/api', files: api }, { repo: 'acme/widgets', files: widgets }],
  lawHome: { repo: 'acme/widgets', files: widgets },
  legal: [{ id: 'L-GDPR-2', statement: 'Credentials are never stored in clear.', source: 'https://law.example/gdpr-32', owner: 'anna' }],
  glossary: [{ term: 'API key', meaning: 'A secret a program sends to read the workspace.', avoid: ['token'] }],
  never: [{ seq: 6, body: 'Never locks a workspace in.' }],
  ...over,
});

const byId = (id: string, list = knowledgeEntries(sources())) => list.find((entry) => entry.id === id);

describe('knowledgeEntries', () => {
  it('builds one entry per business law, ADR, rule, Legal entry, term and Never line, in id order', () => {
    const entries = knowledgeEntries(sources());
    expect(entries.map((entry) => `${entry.kind} ${entry.id}`)).toEqual([
      'business-law BL-PRODUCT-1',
      'business-law BL-QUOTES-1',
      'legal L-GDPR-2',
      'adr api/ADR-0012',
      'never never#6',
      'term term:API key',
      'adr widgets/ADR-0067',
      'rule widgets/BR-PRODUCT-3',
      'rule widgets/BR-PRODUCT-4',
    ]);
  });

  it('gives repository ids the repository\'s short name, and keeps the full name in repo', () => {
    const adr = byId('widgets/ADR-0067');
    expect(adr).toMatchObject({ kind: 'adr', repo: 'acme/widgets', domain: 'access', status: 'adopted', title: 'ADR-0067 — A bad key still connects' });
    expect(adr?.file).toBe('.omni-loop/knowledge/adr/0067-a-bad-key-still-connects.md');
    expect(adr?.body).toBe(ADR_67);
  });

  it('reads a rule with its text, its kind and its status', () => {
    const law = byId('widgets/BR-PRODUCT-3');
    expect(law).toMatchObject({ kind: 'rule', repo: 'acme/widgets', domain: 'product', status: 'law', title: 'A quote shows its total.' });
    expect(law?.body).toContain('A quote shows its total.');
    expect(law?.body).toContain('Kind: law');
    expect(law?.body).toContain('Why: the customer must see what they pay.');
    expect(byId('widgets/BR-PRODUCT-4')?.status).toBe('confirmed');
  });

  it('reads business laws from the law home\'s pack only, with their Why, domains and owner', () => {
    const quotes = byId('BL-QUOTES-1');
    expect(quotes).toMatchObject({ kind: 'business-law', repo: null, domain: 'quotes' });
    expect(quotes?.body).toContain('A quote can be sent only when its total including tax is above zero.');
    expect(quotes?.body).toContain('Why: A customer who receives an empty quote stops trusting the contractor.');
    expect(quotes?.body).toContain('Domains: quotes, invoicing');
    expect(quotes?.body).toContain('Owner: anna');
    expect(byId('BL-QUOTES-9')).toBeUndefined();
  });

  it('reads the business laws even when the law home is not among the repositories the key reads', () => {
    const entries = knowledgeEntries(sources({ repositories: [{ repo: 'acme/api', files: api }] }));
    expect(byId('BL-QUOTES-1', entries)).toBeDefined();
    expect(byId('widgets/ADR-0067', entries)).toBeUndefined();
    expect(byId('api/ADR-0012', entries)).toBeDefined();
  });

  it('adds no entry for a repository with no pack, and none for a product with no law home', () => {
    const entries = knowledgeEntries(sources({ repositories: [{ repo: 'acme/api', files: null }], lawHome: null }));
    expect(entries.map((entry) => entry.kind).sort()).toEqual(['legal', 'never', 'term']);
  });

  it('reads the product\'s own rows: Legal, terms and Never lines', () => {
    expect(byId('L-GDPR-2')).toMatchObject({ kind: 'legal', repo: null, file: null, title: 'Credentials are never stored in clear.' });
    expect(byId('L-GDPR-2')?.body).toContain('Source: https://law.example/gdpr-32');
    expect(byId('L-GDPR-2')?.body).toContain('Owner: anna');
    expect(byId('term:API key')).toMatchObject({ kind: 'term', title: 'API key' });
    expect(byId('term:API key')?.body).toContain('Avoid: token');
    expect(byId('never#6')).toMatchObject({ kind: 'never', title: 'Never locks a workspace in.', body: 'Never locks a workspace in.' });
  });

  it('reads a pack whose config moves the knowledge folder', () => {
    const moved = [
      { path: '.omni-loop/config.yml', content: 'kit: 1\npaths:\n  knowledge: docs/knowledge\n  adr: docs/adr' },
      { path: 'docs/adr/0001-first.md', content: '# ADR-0001 — First' },
      { path: 'docs/knowledge/product/rules.md', content: '## BR-PRODUCT-1\nMoved.' },
    ];
    const entries = knowledgeEntries(sources({ repositories: [{ repo: 'acme/moved', files: moved }], lawHome: null }));
    expect(byId('moved/ADR-0001', entries)).toBeDefined();
    expect(byId('moved/BR-PRODUCT-1', entries)?.title).toBe('Moved.');
  });
});

describe('duplicate ADR numbers', () => {
  const twin = (title: string) => `# ADR-0043 — ${title}\n\n**Status:** accepted\n\nText.`;
  const files = [
    { path: '.omni-loop/knowledge/adr/0043-retries.md', content: twin('Retries') },
    { path: '.omni-loop/knowledge/adr/0043-timeouts.md', content: twin('Timeouts') },
    { path: '.omni-loop/knowledge/adr/0044-other.md', content: '# ADR-0044 — Other\n\n**Status:** accepted' },
  ];
  const entries = knowledgeEntries(sources({ repositories: [{ repo: 'acme/gateway', files }], lawHome: null }));

  it('gives each twin its file name, and every other entry its usual id', () => {
    expect(entries.filter((e) => e.kind === 'adr').map((e) => e.id)).toEqual(['gateway/0043-retries', 'gateway/0043-timeouts', 'gateway/ADR-0044']);
  });

  it('does not rename the same number in two repositories', () => {
    const other = [{ path: '.omni-loop/knowledge/adr/0043-retries.md', content: twin('Retries') }];
    const both = knowledgeEntries(sources({ repositories: [{ repo: 'acme/gateway', files }, { repo: 'acme/edge', files: other }], lawHome: null }));
    expect(byId('edge/ADR-0043', both)).toBeDefined();
  });
});

describe('embedText', () => {
  it('is the title, then the body without its Owner line', () => {
    const law = byId('BL-QUOTES-1');
    const text = embedText(law ?? { title: '', body: '' });
    expect(text.startsWith(`${law?.title ?? ''}\n`)).toBe(true);
    expect(text).toContain('Why: A customer who receives an empty quote');
    expect(text).not.toContain('Owner:');
    expect(text).not.toContain('anna');
  });

  it('drops the Owner line of a Legal entry too, and leaves a body with none whole', () => {
    expect(embedText(byId('L-GDPR-2') ?? { title: '', body: '' })).not.toContain('Owner:');
    expect(embedText({ title: 'T', body: 'a\nb' })).toBe('T\na\nb');
  });
});

describe('law variants in the entries', () => {
  const VARIANTS = JSON.stringify({
    version: 1,
    audiences: [{ id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }],
    variants: [{
      id: 'remove-absences-sidebar-rh',
      condition: { kind: 'flag', key: 'remove-absences-sidebar-rh' },
      feature: 'Where Absences are recorded',
      on: 'Time Entries only',
      off: 'An Absences planning too',
      audiences: { BETA: 'on', GENERAL: 'off' },
      laws: ['BL-QUOTES-1'],
      legal: ['L-GDPR-2'],
      checked: { how: 'live', on: '2026-11-27', release: 'v3.15.9', note: null },
    }],
  });
  const withVariants = [...widgets, { path: '.omni-loop/knowledge/product/law-variants.json', content: VARIANTS }];
  const today = new Date('2026-12-01T00:00:00Z');
  const LINE = 'Differs for: Beta — Where Absences are recorded (flag remove-absences-sidebar-rh) · checked live 2026-11-27 · v3.15.9';
  const entries = (files: typeof widgets = withVariants, now = today) => knowledgeEntries({ ...sources({ lawHome: { repo: 'acme/widgets', files } }), today: now });

  it('ends the body of a law a variant names with its Differs for paragraph', () => {
    expect(byId('BL-QUOTES-1', entries())?.body.endsWith(`\n${LINE}`)).toBe(true);
  });

  it('gives a Legal entry a variant names the same paragraph', () => {
    expect(byId('L-GDPR-2', entries())?.body.endsWith(`\n${LINE}`)).toBe(true);
  });

  it('leaves an entry no variant names unchanged', () => {
    expect(byId('BL-PRODUCT-1', entries())?.body).toBe(byId('BL-PRODUCT-1')?.body);
    expect(byId('L-GDPR-2')?.body).not.toContain('Differs for');
  });

  it('puts the condition key and the feature in the search text of the law', () => {
    const text = embedText(byId('BL-QUOTES-1', entries()) ?? { title: '', body: '' });
    expect(text).toContain('remove-absences-sidebar-rh');
    expect(text).toContain('Where Absences are recorded');
  });

  it('marks a check older than the limit stale, on the caller\'s clock', () => {
    expect(byId('BL-QUOTES-1', entries(withVariants, new Date('2027-02-01T00:00:00Z')))?.body.endsWith('· stale')).toBe(true);
  });

  it('gives the laws as today, with no paragraph, when the file does not read', () => {
    const broken = [...widgets, { path: '.omni-loop/knowledge/product/law-variants.json', content: '{ nope' }];
    expect(byId('BL-QUOTES-1', entries(broken))?.body).toBe(byId('BL-QUOTES-1')?.body);
    expect(byId('L-GDPR-2', entries(broken))?.body).toBe(byId('L-GDPR-2')?.body);
  });

  it('reads the file from the folder the pack\'s config names', () => {
    const moved = [
      { path: '.omni-loop/config.yml', content: 'kit: 1\npaths:\n  knowledge: docs/knowledge' },
      { path: 'docs/knowledge/domains/quotes/business-laws.md', content: QUOTES_LAWS },
      { path: 'docs/knowledge/product/law-variants.json', content: VARIANTS },
    ];
    expect(byId('BL-QUOTES-1', entries(moved))?.body).toContain('Differs for:');
  });
});

describe('law setups and verification in the entries', () => {
  const VARIANTS = JSON.stringify({
    version: 2,
    dimensions: [{ id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] }],
    holds: { 'BL-QUOTES-1': { country: ['BE'] }, 'L-GDPR-2': { country: ['FR'] } },
    variants: [],
  });
  const CHECKS = JSON.stringify({
    version: 1,
    checks: [
      { id: 'BL-QUOTES-1', how: 'live', setup: { country: 'BE' }, on: '2026-11-30', release: 'v3.16.0', reason: null, note: null },
      { id: 'L-GDPR-2', how: 'untestable', setup: { country: 'FR' }, on: '2026-11-28', release: null, reason: 'Only visible in the database', note: null },
    ],
  });
  const file = (name: string, content: string) => ({ path: `.omni-loop/knowledge/product/${name}`, content });
  const today = new Date('2026-12-01T00:00:00Z');
  const entries = (files: readonly { path: string; content: string }[]) =>
    knowledgeEntries({ ...sources({ lawHome: { repo: 'acme/widgets', files: [...widgets, ...files] } }), today });
  const both = [file('law-variants.json', VARIANTS), file('law-checks.json', CHECKS)];

  it('ends a restricted law with its Holds in and Verified paragraphs, the terminal\'s text', () => {
    const body = byId('BL-QUOTES-1', entries(both))?.body ?? '';
    expect(body.split('\n').slice(-2)).toEqual(['Holds in: Country Belgium', 'Verified: live 2026-11-30 · v3.16.0']);
  });

  it('puts them after the Differs for paragraph', () => {
    const variants = JSON.stringify({
      ...JSON.parse(VARIANTS) as object,
      variants: [{
        id: 'v', condition: { kind: 'flag', key: 'k' }, feature: 'F', on: 'a', off: 'b', audiences: { country: { BE: 'on' } },
        laws: ['BL-QUOTES-1'], legal: [], checked: { how: 'live', on: '2026-11-27', release: null, note: null },
      }],
    });
    const lines = (byId('BL-QUOTES-1', entries([file('law-variants.json', variants), file('law-checks.json', CHECKS)]))?.body ?? '').split('\n');
    const at = (prefix: string) => lines.findIndex((line) => line.startsWith(prefix));
    expect(at('Differs for:')).toBeGreaterThan(-1);
    expect(at('Holds in:')).toBeGreaterThan(at('Differs for:'));
    expect(at('Verified:')).toBeGreaterThan(at('Holds in:'));
  });

  it('gives a Legal entry with a record its Verified paragraph, and Holds in when restricted', () => {
    const body = byId('L-GDPR-2', entries(both))?.body ?? '';
    expect(body.split('\n').slice(-2)).toEqual(['Holds in: Country France', 'Verified: not testable — Only visible in the database']);
  });

  it('adds no Verified paragraph without law-checks.json, and Holds in still shows', () => {
    const body = byId('BL-QUOTES-1', entries([file('law-variants.json', VARIANTS)]))?.body ?? '';
    expect(body).not.toContain('Verified');
    expect(body.endsWith('Holds in: Country Belgium')).toBe(true);
  });

  it('says never checked for a law with no record once the file exists', () => {
    const only = JSON.stringify({ version: 1, checks: [] });
    expect(byId('BL-PRODUCT-1', entries([file('law-checks.json', only)]))?.body.endsWith('Verified: never checked')).toBe(true);
  });

  it('leaves a Legal entry no record names without a Verified paragraph', () => {
    const none = JSON.stringify({ version: 1, checks: [] });
    expect(byId('L-GDPR-2', entries([file('law-checks.json', none)]))?.body).toBe(byId('L-GDPR-2')?.body);
  });

  it('ages a record on the caller\'s clock', () => {
    const later = knowledgeEntries({ ...sources({ lawHome: { repo: 'acme/widgets', files: [...widgets, ...both] } }), today: new Date('2027-01-15T00:00:00Z') });
    expect(byId('BL-QUOTES-1', later)?.body).toContain('Verified: stale — Belgium (live 2026-11-30 · v3.16.0)');
  });

  it('adds nothing when a file does not read', () => {
    const broken = [file('law-variants.json', VARIANTS), file('law-checks.json', '{ nope')];
    expect(byId('BL-QUOTES-1', entries(broken))?.body).not.toContain('Verified');
    const noVariants = entries([file('law-variants.json', '{ nope'), file('law-checks.json', CHECKS)]);
    expect(byId('BL-QUOTES-1', noVariants)?.body).not.toContain('Holds in');
  });

  it('reads the checks from the folder the pack\'s config names', () => {
    const moved = [
      { path: '.omni-loop/config.yml', content: 'kit: 1\npaths:\n  knowledge: docs/knowledge' },
      { path: 'docs/knowledge/domains/quotes/business-laws.md', content: QUOTES_LAWS },
      { path: 'docs/knowledge/product/law-checks.json', content: JSON.stringify({ version: 1, checks: [] }) },
    ];
    const built = knowledgeEntries({ ...sources({ lawHome: { repo: 'acme/widgets', files: moved } }), today });
    expect(byId('BL-QUOTES-1', built)?.body).toContain('Verified: never checked');
  });
});

// PRD 3475, s2: `omni check knowledge` reads `product/law-checks.json` and refuses what is wrong in it, by file
// and JSON path, offline; a Legal id the product does not hold is refused online, and only a note while the
// page cannot say. Kept apart from check-knowledge.test.ts, which holds BR-PRODUCT-95's proof. Every law,
// country, release and login is fictional.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { flatCtx } from '../../test/flat-layout.ts';
import { makeRepo } from '../../test/fixture.ts';
import { main } from '../../bin/omni.ts';
import { gradeKnowledge } from './check-knowledge.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const TODAY = new Date('2026-12-01T10:00:00Z');
const LAWS = [
  '## BL-INVOICING-3',
  'An invoice to a Belgian customer carries the reverse-charge mention.',
  'Why: Without it the customer cannot deduct the tax.',
  '',
  '## BL-INVOICING-4',
  'An invoice number is used once.',
  'Why: Two invoices on one number cannot both be booked.',
  '',
].join('\n');

/** The variants the checks are graded against: country covered, BL-INVOICING-3 held in Belgium only. */
const VARIANTS = {
  version: 2,
  dimensions: [
    { id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] },
    { id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro' }, { id: 'enterprise', label: 'Enterprise' }] },
  ],
  holds: { 'BL-INVOICING-3': { country: ['BE'] } },
  variants: [],
};

type Check = Record<string, unknown>;

/** The spec's example checks on this folder's laws, as an object a test may change before it is written. */
const example = () => ({
  version: 1,
  staleAfterDays: 30,
  checks: [
    { id: 'BL-INVOICING-3', how: 'live', setup: { country: 'BE', pack: 'pro' }, on: '2026-11-30', release: 'v3.16.0', reason: null, note: null },
    { id: 'L-PRIVACY-2', how: 'untestable', setup: {}, on: '2026-11-28', release: null, reason: 'Only visible in the database', note: null },
  ] as Check[],
});

/** The example with `change` made to its first record. */
function withCheck(change: Check): ReturnType<typeof example> {
  const file = example();
  file.checks[0] = { ...file.checks[0], ...change };
  return file;
}

/** A file's text: a string as it is, anything else as JSON. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

describe('omni check knowledge — law checks, offline (PRD 3475)', () => {
  const K = 'docs/knowledge';
  const CHECKS = `${K}/product/law-checks.json`;
  const PRODUCT_LAYERS = Object.fromEntries(['principles.md', 'rules.md', 'invariants.md'].map((name) => [`${K}/product/${name}`, '# Product\n']));

  /** The violations of a knowledge folder holding the laws, `variants` and `checks` (each left out when `null`). */
  function grade(checks: unknown, variants: unknown = VARIANTS): string[] {
    const root = mkdtempSync(join(tmpdir(), 'check-law-checks-'));
    roots.push(root);
    const files: Record<string, string> = { ...PRODUCT_LAYERS, [`${K}/domains/invoicing/business-laws.md`]: LAWS };
    if (variants !== null) files[`${K}/product/law-variants.json`] = textOf(variants);
    if (checks !== null) files[CHECKS] = textOf(checks);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const ctx = flatCtx(root, { laws: { source: 'knowledge', owners: ['pm-login'] } }) as Parameters<typeof gradeKnowledge>[0]['ctx'];
    return gradeKnowledge({ ctx, files: [], glossaryText: '', now: () => TODAY }).violations;
  }

  it('passes the spec example, and reads nothing when there is no file', () => {
    expect(grade(example())).toEqual([]);
    expect(grade(null)).toEqual([]);
  });

  it.each([
    ['a setup outside the id\'s holds (acceptance 4)', withCheck({ setup: { country: 'FR' } }), 'checks[0].setup.country — FR is outside where BL-INVOICING-3 holds: country BE'],
    ['a setup value that is not one of its dimension', withCheck({ setup: { country: 'ES' } }), 'checks[0].setup.country — ES is not a value of country'],
    ['a setup key that is no dimension', withCheck({ setup: { region: 'north' } }), 'checks[0].setup.region — not a declared dimension'],
    ['untestable with no reason (acceptance 4)', withCheck({ how: 'untestable', reason: null }), 'checks[0].reason — an untestable check needs its reason'],
    ['a reason on a live check', withCheck({ reason: 'Seen once' }), 'checks[0].reason — only an untestable check carries a reason'],
    ['a day after today (acceptance 4)', withCheck({ on: '2026-12-02' }), 'checks[0].on — 2026-12-02 is after today, 2026-12-01'],
    ['a missing day', withCheck({ on: undefined }), 'checks[0].on — is missing'],
    ['an unknown key (acceptance 4)', withCheck({ checkedBy: 'qa' }), 'checks[0].checkedBy — not a known field'],
    ['an unknown id (acceptance 4)', withCheck({ id: 'BL-QUOTES-9', setup: {} }), 'checks[0].id — BL-QUOTES-9 is none of this knowledge folder\'s business laws, nor shaped L-<CODE>-<n>'],
  ])('refuses %s, by path', (_, checks, problem) => {
    expect(grade(checks)).toEqual([`${CHECKS}: ${problem}`]);
  });

  it('refuses JSON that does not parse, naming the file', () => {
    expect(grade('{ "version": 1,')).toEqual([expect.stringMatching(new RegExp(`^${CHECKS}: does not parse as JSON: `))]);
  });

  it('refuses any setup when there is no law-variants.json', () => {
    expect(grade(example(), null)).toEqual([`${CHECKS}: checks[0].setup.country — not a declared dimension: there is no law-variants.json`, `${CHECKS}: checks[0].setup.pack — not a declared dimension: there is no law-variants.json`]);
  });

  it('does not grade the setups when law-variants.json does not read: only that file is refused', () => {
    const violations = grade(withCheck({ setup: { region: 'north' } }), '{');
    expect(violations).toEqual([expect.stringMatching(new RegExp(`^${K}/product/law-variants.json: does not parse as JSON`))]);
  });
});

describe('omni check knowledge — law checks, through the command (PRD 3475)', () => {
  const K = '.omni-loop/knowledge';
  const HOST = 'omni.test';
  const CHECKS = `${K}/product/law-checks.json`;
  const CONFIG = ['kit: 1', 'repo:', '  slug: acme/widgets', 'laws:', '  source: none', '  owners: [pm-login]', 'ask:', `  url: https://${HOST}`, ''].join('\n');
  const signedIn = { read: (host: string) => (host === HOST ? { access_token: 'a', refresh_token: 'r' } : null), write: () => {} };
  const signedOut = { read: () => null, write: () => {} };
  const business = (): Record<string, unknown> => ({
    state: 'ok',
    business: { name: 'Acme' },
    product: { name: 'Builder' },
    claims: [],
    personas: [],
    legal: [{ id: 'L-PRIVACY-2', statement: 'A customer\'s data is kept in the region.', source: 'GDPR', owner: 'jane' }],
    glossary: [],
    domains: [{ key: 'invoicing', name: 'Invoicing', meaning: 'Invoices and their numbers.' }],
    lawHome: 'acme/widgets',
  });

  /** A page answering every read with the product's knowledge, or none at all when `down`. */
  function page({ down = false }: { down?: boolean } = {}) {
    return (): Promise<Response> => (down ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve(new Response(JSON.stringify(business()))));
  }

  /** `omni check knowledge` in a repository holding the laws, `variants` and `checks` (each left out when `null`). */
  async function check(checks: unknown, { variants = VARIANTS, tokens = signedIn, down = false }: { variants?: unknown; tokens?: unknown; down?: boolean } = {}) {
    const layers = Object.fromEntries(['principles', 'rules', 'invariants'].map((name) => [`${K}/product/${name}.md`, '# Product\n']));
    const files: Record<string, string> = { '.omni-loop/config.yml': CONFIG, ...layers, [`${K}/domains/invoicing/business-laws.md`]: LAWS };
    if (variants !== null) files[`${K}/product/law-variants.json`] = textOf(variants);
    if (checks !== null) files[CHECKS] = textOf(checks);
    const { root } = makeRepo({ git: true, files });
    roots.push(root);
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(['check', 'knowledge'], {
      cwd: root, stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) }, tokens, fetch: page({ down }), now: () => TODAY,
    });
    return { code, out: out.join(''), err: err.join('') };
  }

  /** The example naming one more Legal entry, `id`. */
  const naming = (id: string) => ({ ...example(), checks: [...example().checks, { id, how: 'code', setup: { country: 'FR' }, on: '2026-11-20' }] });

  it('passes a file whose Legal ids the product holds, and prints nothing about the checks', async () => {
    const result = await check(example());
    expect(result).toMatchObject({ code: 0, out: expect.not.stringMatching(/law-checks|Legal not verified|law checks/) as unknown });
  });

  it('refuses a Legal id the product does not hold, by path, signed in', async () => {
    const result = await check(naming('L-PRIVACY-9'));
    expect(result.code).toBe(1);
    expect(result.out).toContain(`${CHECKS}: checks[2].id — names L-PRIVACY-9, which product Builder does not hold.`);
    expect(result.out).not.toContain('checks[1].id');
  });

  it('only notes a Legal id it cannot verify: no sign-in, or the page unreachable', async () => {
    const signedOutRun = await check(naming('L-PRIVACY-9'), { tokens: signedOut });
    expect(signedOutRun.code).toBe(0);
    expect(signedOutRun.out).toContain('Legal not verified: not signed in');
    const down = await check(naming('L-PRIVACY-9'), { down: true });
    expect(down.code).toBe(0);
    expect(down.out).toContain('Legal not verified: page unreachable');
  });

  it('asks the page nothing about a file that does not read, and refuses it offline', async () => {
    const result = await check('{ "version": 1, "checks": [{ "id": "L-PRIVACY-9" }] }', { tokens: signedOut, variants: null });
    expect(result.code).toBe(1);
    expect(result.out).toContain(`${CHECKS}: checks[0].how — is missing`);
    expect(result.out).not.toContain('Legal not verified');
  });

  it('notes once that the setups are not graded when law-variants.json does not read', async () => {
    const result = await check(withCheck({ setup: { region: 'north' } }), { variants: '{', tokens: signedOut });
    expect(result.out.match(/setups not graded/g)).toHaveLength(1);
    expect(result.out).toContain(`law checks: ${CHECKS}: setups not graded — ${K}/product/law-variants.json does not read.`);
    expect(result.out).not.toContain('region');
  });

  it('warns, never refuses, a file over 512 KiB, which a pack would soon leave out', async () => {
    const big = { ...example(), about: 'x'.repeat(530 * 1024) };
    const result = await check(big);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(new RegExp(`warning: ${CHECKS}: 53\\d KiB — over 512 KiB: a pack leaves out a file over 1 MiB, and the Omni page would not see it\\.`));
    expect((await check(example())).out).not.toContain('KiB');
  });
});

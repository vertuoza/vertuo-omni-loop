// PRD 3475, s3: `omni kb business-laws` prints Holds in, a by-dimension Differs for and Verified; `omni kb law-checks
// [--domain] [--base]` prints the domains, what to verify and what changed; `omni kb law-variants` prints by
// dimension and lists holds — each through `main()` on a fixture repository, the clock passed in. Every law,
// pack, flag and country is fictional.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../test/fixture.ts';
import { main } from './omni.ts';

const K = '.omni-loop/knowledge';
const VARIANTS = `${K}/product/law-variants.json`;
const CHECKS = `${K}/product/law-checks.json`;
const NOW = new Date('2026-11-30T08:00:00Z');
const CONFIG = ['kit: 1', 'repo:', '  slug: acme/widgets', 'laws:', '  source: none', '  owners: [pm-login]', ''].join('\n');
const INVOICING = ['## BL-INVOICING-3', 'An invoice names the Belgian mention.', 'Why: The Belgian law requires it.', '', '## BL-INVOICING-4', 'An invoice is numbered.', 'Why: Auditors ask.', ''].join('\n');
const PLANNING = ['## BL-PLANNING-2', 'A crew is proposed for each new job.', 'Why: Nobody plans twice.', ''].join('\n');

const variants = (): string =>
  JSON.stringify({
    version: 2,
    staleAfterDays: 30,
    dimensions: [
      { id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] },
      { id: 'rollout', label: 'Rollout group', values: [{ id: 'INTERNAL', label: 'Internal' }, { id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }] },
      { id: 'pack', label: 'Pack', values: [{ id: 'pro', label: 'Pro' }, { id: 'enterprise', label: 'Enterprise' }] },
    ],
    holds: { 'BL-INVOICING-3': { country: ['BE'] } },
    variants: [
      {
        id: 'smart-planning',
        condition: { kind: 'flag', key: 'smart-planning' },
        feature: 'Planning suggests a crew',
        on: 'The planning proposes a crew',
        off: 'Crews are picked by hand',
        audiences: { rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off' }, pack: { pro: 'off', enterprise: 'on' } },
        laws: ['BL-PLANNING-2'],
        legal: [],
        checked: { how: 'live', on: '2026-11-27', release: 'v3.15.9', note: null },
      },
    ],
  });

type Check = { id: string; how: string; setup: Record<string, string>; on: string; release: string | null; reason: string | null; note: string | null };
const record = (over: Partial<Check>): Check => ({ id: 'BL-INVOICING-3', how: 'live', setup: { country: 'BE' }, on: '2026-11-30', release: 'v3.16.0', reason: null, note: null, ...over });
const checks = (list: Check[]): string => JSON.stringify({ version: 1, staleAfterDays: 30, checks: list });

const BASE = {
  '.omni-loop/config.yml': CONFIG,
  [`${K}/domains/invoicing/business-laws.md`]: INVOICING,
  [`${K}/domains/planning/business-laws.md`]: PLANNING,
  [VARIANTS]: variants(),
};
const RECORDS = [record({}), record({ id: 'BL-PLANNING-2', setup: { country: 'FR' }, on: '2026-11-20' }), ...['FR', 'BE'].map((country) => record({ id: 'L-PRIVACY-2', how: 'untestable', setup: { country }, on: '2026-11-28', release: null, reason: 'Only visible in the database' }))];
const WITH = { ...BASE, [CHECKS]: checks(RECORDS) };

async function omni(root: string, argv: readonly string[], now = NOW) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { cwd: root, stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) }, now: () => now });
  return { code, out: out.join(''), err: err.join('') };
}

const lines = (text: string) => text.trimEnd().split('\n');
const git = (root: string, ...args: string[]) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd: root, stdio: 'ignore' });
const commit = (root: string, message: string) => {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
};

const DIFFERS = '  Differs for: Rollout group Internal, Beta; Pack Enterprise — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9';

describe('omni kb business-laws — Holds in, Differs for by dimension, Verified', () => {
  it('prints the by-dimension Differs for, and Holds in only for the law holds restricts, with no checks file', async () => {
    const { root } = makeRepo({ git: true, files: BASE });
    const { code, out } = await omni(root, ['kb', 'business-laws']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual([
      'kb business-laws — 3 business law(s)',
      'BL-INVOICING-3 — An invoice names the Belgian mention. (invoicing)',
      '  Why: The Belgian law requires it.',
      '  Holds in: Country Belgium',
      'BL-INVOICING-4 — An invoice is numbered. (invoicing)',
      '  Why: Auditors ask.',
      'BL-PLANNING-2 — A crew is proposed for each new job. (planning)',
      '  Why: Nobody plans twice.',
      DIFFERS,
    ]);
    expect(out).not.toContain('Verified');
  });

  it('prints a Verified line under every law once law-checks.json exists, naming the setup behind a status', async () => {
    const { root } = makeRepo({ git: true, files: WITH });
    const { out } = await omni(root, ['kb', 'business-laws']);
    expect(lines(out)).toEqual([
      'kb business-laws — 3 business law(s)',
      'BL-INVOICING-3 — An invoice names the Belgian mention. (invoicing)',
      '  Why: The Belgian law requires it.',
      '  Holds in: Country Belgium',
      '  Verified: live 2026-11-30 · v3.16.0',
      'BL-INVOICING-4 — An invoice is numbered. (invoicing)',
      '  Why: Auditors ask.',
      '  Verified: never checked — France, Belgium',
      'BL-PLANNING-2 — A crew is proposed for each new job. (planning)',
      '  Why: Nobody plans twice.',
      DIFFERS,
      '  Verified: never checked — Belgium',
    ]);
  });

  it('reads stale once a record is older than staleAfterDays', async () => {
    const { root } = makeRepo({ git: true, files: { ...BASE, [CHECKS]: checks([record({ id: 'BL-INVOICING-3', on: '2026-10-02', release: 'v3.14.0' })]) } });
    expect(lines((await omni(root, ['kb', 'business-laws', '--domain', 'invoicing'])).out)).toContain('  Verified: stale — Belgium (live 2026-10-02 · v3.14.0)');
  });

  it('prints one note and no Verified line when law-checks.json does not read, the laws as today', async () => {
    const { root } = makeRepo({ git: true, files: { ...BASE, [CHECKS]: '{ not json' } });
    const { code, out } = await omni(root, ['kb', 'business-laws']);
    expect(code).toBe(0);
    expect(out).not.toContain('Verified');
    expect(lines(out).at(-1)).toMatch(/^law checks: .*law-checks\.json does not read — /);
  });
});

describe('omni kb law-checks', () => {
  it('prints a line per domain, then each law not verified with its setup, then the Legal entries the file names', async () => {
    const { root } = makeRepo({ git: true, files: WITH });
    const { code, out } = await omni(root, ['kb', 'law-checks']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual([
      'invoicing  2 laws · 1 verified · 0 stale · 0 not testable · 1 never checked',
      'planning  1 law · 0 verified · 0 stale · 0 not testable · 1 never checked',
      '',
      'To verify:',
      '  BL-INVOICING-4 · never checked — France, Belgium',
      '  BL-PLANNING-2 · never checked — Belgium',
      '',
      'Legal entries:',
      '  L-PRIVACY-2 · not testable — Only visible in the database',
    ]);
  });

  it('adds · complete to a domain with no stale or never-checked law, and keeps one domain with --domain', async () => {
    const all = [record({ id: 'BL-INVOICING-3' }), record({ id: 'BL-INVOICING-4', setup: { country: 'FR' } }), record({ id: 'BL-INVOICING-4', setup: { country: 'BE' } })];
    const { root } = makeRepo({ git: true, files: { ...BASE, [CHECKS]: checks(all) } });
    expect(lines((await omni(root, ['kb', 'law-checks', '--domain', 'invoicing'])).out)).toEqual(['invoicing  2 laws · 2 verified · 0 stale · 0 not testable · 0 never checked · complete']);
    const planning = await omni(root, ['kb', 'law-checks', '--domain', 'planning']);
    expect(lines(planning.out)).toEqual(['planning  1 law · 0 verified · 0 stale · 0 not testable · 1 never checked', '', 'To verify:', '  BL-PLANNING-2 · never checked — France, Belgium']);
  });

  it('names the file to add with no file, and prints one note when it does not read', async () => {
    const none = makeRepo({ git: true, files: BASE });
    expect(lines((await omni(none.root, ['kb', 'law-checks'])).out)).toEqual([`No law check yet: add product/law-checks.json in ${K}.`]);
    const broken = makeRepo({ git: true, files: { ...BASE, [CHECKS]: '{ not json' } });
    const { code, out } = await omni(broken.root, ['kb', 'law-checks']);
    expect(code).toBe(0);
    expect(lines(out)).toHaveLength(1);
    expect(out).toContain('does not read');
  });

  it('with --base prints only the record whose on changed, as on: old → new', async () => {
    const { root, write } = makeRepo({ git: true, files: WITH });
    write(CHECKS, checks(RECORDS.map((one) => (one.id === 'BL-INVOICING-3' ? { ...one, on: '2026-11-29' } : one))));
    commit(root, 'recheck');
    expect(lines((await omni(root, ['kb', 'law-checks', '--base', 'HEAD~1'])).out)).toEqual([
      'kb law-checks — changed since HEAD~1',
      'changed: BL-INVOICING-3 (country BE)',
      '  on: 2026-11-30 → 2026-11-29',
    ]);
  });

  it('with --base prints the records added and removed, and one line when nothing changed', async () => {
    const { root, write } = makeRepo({ git: true, files: WITH });
    expect(await omni(root, ['kb', 'law-checks', '--base', 'HEAD'])).toMatchObject({ code: 0, out: 'law checks: no change since HEAD\n' });
    write(CHECKS, checks([...RECORDS.slice(0, 2), record({ id: 'BL-INVOICING-4', setup: { country: 'FR' } })]));
    commit(root, 'move');
    expect(lines((await omni(root, ['kb', 'law-checks', '--base', 'HEAD~1'])).out)).toEqual([
      'kb law-checks — changed since HEAD~1',
      'added: BL-INVOICING-4 (country FR) — live 2026-11-30',
      'removed: L-PRIVACY-2 (country FR) — untestable 2026-11-28',
      'removed: L-PRIVACY-2 (country BE) — untestable 2026-11-28',
    ]);
  });

  it('refuses a ref that is not a commit, a stray argument, and --base with --domain', async () => {
    const { root } = makeRepo({ git: true, files: WITH });
    expect(await omni(root, ['kb', 'law-checks', '--base', 'nowhere'])).toMatchObject({ code: 2, err: expect.stringContaining('nowhere') as unknown });
    expect(await omni(root, ['kb', 'law-checks', 'extra'])).toMatchObject({ code: 2 });
    expect(await omni(root, ['kb', 'law-checks', '--base', 'HEAD', '--domain', 'planning'])).toMatchObject({ code: 2 });
  });
});

describe('omni kb law-variants — by dimension', () => {
  it('prints who gets on and off dimension by dimension, and lists holds', async () => {
    const { root } = makeRepo({ git: true, files: BASE });
    const { code, out } = await omni(root, ['kb', 'law-variants']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual([
      'kb law-variants — 1 variant(s)',
      '',
      'smart-planning — Planning suggests a crew',
      '  Condition: flag smart-planning',
      '  On for: Rollout group Internal, Beta; Pack Enterprise',
      '  Off for: Rollout group General; Pack Pro',
      '  On: The planning proposes a crew',
      '  Off: Crews are picked by hand',
      '  Laws: BL-PLANNING-2',
      '  Legal: —',
      '  Checked: live 2026-11-27 · v3.15.9 · fresh (3 days)',
      '',
      'Holds in',
      '  BL-INVOICING-3 — Country Belgium',
    ]);
  });

  it('with --base reads a move from version 1 to version 2 as cell changes, never as JSON noise', async () => {
    const one = JSON.stringify({
      version: 1,
      staleAfterDays: 30,
      audiences: [{ id: 'BETA', label: 'Beta' }],
      variants: [{ id: 'smart-planning', condition: { kind: 'flag', key: 'smart-planning' }, feature: 'Planning suggests a crew', on: 'The planning proposes a crew', off: 'Crews are picked by hand', audiences: { BETA: 'on' }, laws: ['BL-PLANNING-2'], legal: [], checked: { how: 'live', on: '2026-11-27', release: 'v3.15.9', note: null } }],
    });
    const { root, write } = makeRepo({ git: true, files: { ...BASE, [VARIANTS]: one } });
    write(VARIANTS, variants());
    commit(root, 'to version 2');
    const { out } = await omni(root, ['kb', 'law-variants', '--base', 'HEAD~1']);
    expect(lines(out)).toContain('  rollout.BETA: — → on');
    expect(out).not.toContain('{');
  });
});

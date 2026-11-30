// PRD 3375, s2: `omni kb business-laws` prints a Differs for line under each law a variant names, and
// `omni kb law-variants [--base <ref>]` prints the file in words or only what changed — each through `main()` on a
// fixture repository, the clock passed in. Every law, audience and flag is fictional.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../test/fixture.ts';
import { main } from './omni.ts';

const K = '.omni-loop/knowledge';
const FILE = `${K}/product/law-variants.json`;
const NOW = new Date('2026-11-30T08:00:00Z');
const CONFIG = ['kit: 1', 'repo:', '  slug: acme/widgets', 'laws:', '  source: none', '  owners: [pm-login]', ''].join('\n');
const LAWS = ['## BL-QUOTES-1', 'A quote can be sent only when its total including tax is above zero.', 'Why: An empty quote costs trust.', '', '## BL-QUOTES-2', 'A sent quote is never edited.', 'Why: The customer signed it.', ''].join('\n');

type Variant = { audiences: Record<string, string>; checked: { on: string | null }; laws: string[]; id: string; feature: string };
type File = { variants: Variant[] };

const variants = (edit: (file: File) => void = () => {}): string => {
  const file = {
    version: 1,
    about: 'What differs between user types.',
    staleAfterDays: 30,
    audiences: [
      { id: 'INTERNAL', label: 'Internal' },
      { id: 'BETA', label: 'Beta' },
      { id: 'GENERAL', label: 'General' },
      { id: 'new-tenants', label: 'New tenants' },
    ],
    variants: [
      {
        id: 'new-quote-screen',
        condition: { kind: 'flag', key: 'new-quote-screen' },
        feature: 'Where a quote is sent',
        on: 'Sending is a step of the quote screen',
        off: 'Sending is a separate screen',
        audiences: { INTERNAL: 'on', BETA: 'off', GENERAL: 'off', 'new-tenants': 'on' },
        laws: ['BL-QUOTES-1'],
        legal: [],
        checked: { how: 'live', on: '2026-11-27', release: 'v3.15.9', note: null },
      },
      {
        id: 'session-recorder',
        condition: { kind: 'setting', key: 'recorder' },
        feature: 'Session recording',
        on: 'A recorder loads',
        off: 'No recorder loads',
        audiences: { BETA: 'on' },
        laws: [],
        legal: ['L-PRIVACY-1'],
        checked: { how: 'unchecked', on: null, release: null, note: 'read from a ticket' },
      },
    ],
  };
  edit(file as unknown as File);
  return `${JSON.stringify(file, null, 2)}\n`;
};

const FILES = { '.omni-loop/config.yml': CONFIG, [`${K}/domains/quotes/business-laws.md`]: LAWS, [FILE]: variants() };

const WITHOUT = { '.omni-loop/config.yml': CONFIG, [`${K}/domains/quotes/business-laws.md`]: LAWS };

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
const first = (file: File): Variant => file.variants[0] as Variant;
const second = (file: File): Variant => file.variants[1] as Variant;

const DIFFERS = 'Differs for: Internal, New tenants — Where a quote is sent (flag new-quote-screen) · checked live 2026-11-27 · v3.15.9';

describe('omni kb business-laws — Differs for', () => {
  it('prints one line under the Why of each law a variant names, and nothing under the others', async () => {
    const { root } = makeRepo({ git: true, files: FILES });
    const { code, out } = await omni(root, ['kb', 'business-laws']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual([
      'kb business-laws — 2 business law(s)',
      'BL-QUOTES-1 — A quote can be sent only when its total including tax is above zero. (quotes)',
      '  Why: An empty quote costs trust.',
      `  ${DIFFERS}`,
      'BL-QUOTES-2 — A sent quote is never edited. (quotes)',
      '  Why: The customer signed it.',
    ]);
  });

  it('ends the line with · stale past staleAfterDays, and reads · not checked for an unchecked variant', async () => {
    const { root } = makeRepo({ git: true, files: { ...FILES, [FILE]: variants((file) => { second(file).laws = ['BL-QUOTES-2']; }) } });
    const stale = await omni(root, ['kb', 'business-laws'], new Date('2026-12-28T08:00:00Z'));
    expect(lines(stale.out)).toContain(`  ${DIFFERS} · stale`);
    expect(lines(stale.out)).toContain('  Differs for: Beta — Session recording (setting recorder) · not checked');
    const fresh = await omni(root, ['kb', 'business-laws'], new Date('2026-12-27T08:00:00Z'));
    expect(lines(fresh.out)).toContain(`  ${DIFFERS}`);
  });

  it('prints the same lines with --domain and --spec', async () => {
    const { root, write } = makeRepo({ git: true, files: FILES });
    write('spec.md', '---\nprd: 7\nareas: [quotes]\n---\nA quote.\n');
    expect(lines((await omni(root, ['kb', 'business-laws', '--domain', 'quotes'])).out)).toContain(`  ${DIFFERS}`);
    expect(lines((await omni(root, ['kb', 'business-laws', '--spec', 'spec.md'])).out)).toContain(`  ${DIFFERS}`);
  });

  it('prints the laws as today and one note when the file does not read', async () => {
    const { root } = makeRepo({ git: true, files: { ...FILES, [FILE]: '{ not json' } });
    const { code, out } = await omni(root, ['kb', 'business-laws']);
    expect(code).toBe(0);
    expect(out).not.toContain('Differs for');
    expect(out).toContain('BL-QUOTES-1');
    expect(lines(out).at(-1)).toMatch(/^law variants: .*law-variants\.json does not read — /);
  });

  it('prints nothing about variants with no file', async () => {
    const { root } = makeRepo({ git: true, files: WITHOUT });
    const { out } = await omni(root, ['kb', 'business-laws']);
    expect(out).not.toContain('Differs for');
    expect(out).not.toContain('law variants');
  });
});

describe('omni kb law-variants', () => {
  it('prints a block per variant, one naming no law included', async () => {
    const { root } = makeRepo({ git: true, files: FILES });
    const { code, out } = await omni(root, ['kb', 'law-variants']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual([
      'kb law-variants — 2 variant(s)',
      'What differs between user types.',
      '',
      'new-quote-screen — Where a quote is sent',
      '  Condition: flag new-quote-screen',
      '  On for: Internal, New tenants',
      '  Off for: Beta, General',
      '  On: Sending is a step of the quote screen',
      '  Off: Sending is a separate screen',
      '  Laws: BL-QUOTES-1',
      '  Legal: —',
      '  Checked: live 2026-11-27 · v3.15.9 · fresh (3 days)',
      '',
      'session-recorder — Session recording',
      '  Condition: setting recorder',
      '  On for: Beta',
      '  Off for: —',
      '  Not known for: Internal, General, New tenants',
      '  On: A recorder loads',
      '  Off: No recorder loads',
      '  Laws: —',
      '  Legal: L-PRIVACY-1',
      '  Checked: not checked — read from a ticket',
    ]);
  });

  it('says so in one line with no file, and prints one note when it does not read', async () => {
    const none = makeRepo({ git: true, files: WITHOUT });
    expect(lines((await omni(none.root, ['kb', 'law-variants'])).out)).toEqual([`kb law-variants — no law variant yet: add ${FILE}.`]);
    const broken = makeRepo({ git: true, files: { ...FILES, [FILE]: '{ not json' } });
    const { code, out } = await omni(broken.root, ['kb', 'law-variants']);
    expect(code).toBe(0);
    expect(out).toContain('does not read');
  });

  it('with --base prints only the variant that changed, as old → new, and nothing about the others', async () => {
    const { root, write } = makeRepo({ git: true, files: FILES });
    write(FILE, variants((file) => { first(file).audiences.BETA = 'on'; }));
    commit(root, 'beta on');
    const { code, out } = await omni(root, ['kb', 'law-variants', '--base', 'HEAD~1']);
    expect(code).toBe(0);
    expect(lines(out)).toEqual(['kb law-variants — changed since HEAD~1', 'changed: new-quote-screen — Where a quote is sent', '  BETA: off → on']);
    expect(out).not.toContain('session-recorder');
  });

  it('with --base prints the checked field as old → new, and the added and removed variants', async () => {
    const { root, write } = makeRepo({ git: true, files: FILES });
    write(FILE, variants((file) => {
      first(file).checked.on = '2026-11-29';
      file.variants = [first(file), { ...second(file), id: 'new-one', feature: 'A new one' }];
    }));
    commit(root, 'move');
    expect(lines((await omni(root, ['kb', 'law-variants', '--base', 'HEAD~1'])).out)).toEqual([
      'kb law-variants — changed since HEAD~1',
      'added: new-one — A new one',
      'removed: session-recorder — Session recording',
      'changed: new-quote-screen — Where a quote is sent',
      '  checked: live 2026-11-27 → live 2026-11-29',
    ]);
  });

  it('with --base and no change prints one line and exits 0', async () => {
    const { root } = makeRepo({ git: true, files: FILES });
    expect(await omni(root, ['kb', 'law-variants', '--base', 'HEAD'])).toMatchObject({ code: 0, out: 'law variants: no change since HEAD\n' });
  });

  it('with --base lists every variant as added when the file is absent at the ref', async () => {
    const { root, write } = makeRepo({ git: true, files: WITHOUT });
    write(FILE, variants());
    commit(root, 'add file');
    expect(lines((await omni(root, ['kb', 'law-variants', '--base', 'HEAD~1'])).out)).toEqual([
      'kb law-variants — changed since HEAD~1',
      'added: new-quote-screen — Where a quote is sent',
      'added: session-recorder — Session recording',
    ]);
  });

  it('refuses a ref that is not a commit and a stray argument', async () => {
    const { root } = makeRepo({ git: true, files: FILES });
    expect(await omni(root, ['kb', 'law-variants', '--base', 'nowhere'])).toMatchObject({ code: 2, err: expect.stringContaining('nowhere') as unknown });
    expect(await omni(root, ['kb', 'law-variants', 'extra'])).toMatchObject({ code: 2 });
  });
});

describe("the variants of the law home's pack", () => {
  const HOST = 'omni.test';
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
  const packFiles = { [`${K}/domains/quotes/business-laws.md`]: LAWS, [FILE]: variants() };
  const fetch = (url: string): Promise<Response> => {
    if (url.includes('/api/knowledge-packs')) {
      const files = Object.entries(packFiles).map(([path, content]) => ({ path, content, sha256: sha256(content) }));
      return Promise.resolve(new Response(JSON.stringify({ repository: 'acme/plan', sha: 'b'.repeat(40), committedAt: '2026-11-03T09:00:00Z', madeAt: '2026-11-03T09:01:00Z', files })));
    }
    return Promise.resolve(new Response(JSON.stringify({ state: 'ok', business: { name: 'Acme' }, product: { name: 'Builder' }, claims: [], personas: [], legal: [], glossary: [], domains: [], lawHome: 'acme/plan' })));
  };

  it('prints the Differs for line and the blocks from the pack, not this checkout', async () => {
    const { root } = makeRepo({ git: true, files: { '.omni-loop/config.yml': `${CONFIG}ask:\n  url: https://${HOST}\n` } });
    const run = async (argv: string[]) => {
      const out: string[] = [];
      const code = await main(argv, { cwd: root, stdout: { write: (s) => out.push(s) }, stderr: { write: () => 0 }, tokens: { read: () => ({ access_token: 'a', refresh_token: 'r' }), write: () => {} }, fetch, now: () => NOW });
      return { code, out: out.join('') };
    };
    expect(lines((await run(['kb', 'business-laws'])).out)).toContain(`  ${DIFFERS}`);
    const blocks = await run(['kb', 'law-variants']);
    expect(blocks.code).toBe(0);
    expect(blocks.out).toContain('new-quote-screen — Where a quote is sent');
  });
});

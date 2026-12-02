import { describe, expect, it, vi } from 'vitest';
import type { KnowledgePacksDb } from '../knowledge-packs/knowledge-packs.repository';
import { loadBusinessLaws, readLawsOf } from './business-laws-load';

const reader = vi.hoisted(() => ({ kind: 'unreadable' }));
vi.mock('server-only', () => ({}));
vi.mock('./constituents/knowledge-reader', () => ({ knowledgeReader: () => Promise.resolve(reader) }));

// The laws the section reads from a law home's newest pack (PRD 2632 s6): the knowledge folder and the owners
// come from the pack's own config, a stranger reads no pack, and a failed read says so. The database is a fake.

type Answer = { data: unknown; error: { code?: string; message?: string } | null };

function fakeDb(answers: Answer[]): KnowledgePacksDb {
  const chain = (): unknown => new Proxy({}, {
    get(_, key: string) {
      if (key === 'then') {
        const answer = answers.shift() ?? { data: null, error: { message: 'no answer left' } };
        return (resolve: (value: Answer) => unknown) => resolve(answer);
      }
      return () => chain();
    },
  });
  return { from: () => chain() } as unknown as KnowledgePacksDb;
}

const PACK = { id: 'k-1', repository: 'acme/plan', sha: 'c'.repeat(40), committed_at: '2026-11-01T09:00:00Z', made_at: '2026-11-01T09:01:00Z' };
const LAW = '## BL-QUOTES-1\nA quote is sent only with a total above zero.\nWhy: An empty quote loses the customer.\n';

describe('the laws of a law home', () => {
  it('reads the laws of the pack, in the folder its config names, owned by its laws.owners', async () => {
    const config = 'kit: 1\npaths:\n  knowledge: docs/knowledge/\nlaws:\n  owners:\n    - pm\n    - login: lead\n      delegate: pm\n';
    const files = [
      { path: 'docs/knowledge/domains/quotes/business-laws.md', sha256: 'a', content: LAW },
      { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', sha256: 'b', content: LAW.replace('QUOTES-1', 'QUOTES-2') },
      { path: '.omni-loop/config.yml', sha256: 'c', content: config },
    ];
    const read = await readLawsOf(fakeDb([{ data: [PACK], error: null }, { data: files, error: null }]), 'acme/plan');
    expect(read.state).toBe('read');
    if (read.state !== 'read') return;
    expect(read.laws.map((l) => l.id)).toEqual(['BL-QUOTES-1']);
    expect(read.owners).toEqual(['pm', 'lead']);
    expect(read.sha).toBe(PACK.sha);
  });

  it('uses the default folder and no owner when the pack holds no config, or one it cannot read', async () => {
    const file = { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', sha256: 'a', content: LAW };
    for (const extra of [[], [{ path: '.omni-loop/config.yml', sha256: 'c', content: ': : not yaml [' }]]) {
      const read = await readLawsOf(fakeDb([{ data: [PACK], error: null }, { data: [file, ...extra], error: null }]), 'acme/plan');
      expect(read).toMatchObject({ state: 'read', owners: [] });
      expect(read.state === 'read' && read.laws).toHaveLength(1);
    }
  });

  it('says there is no pack yet for a home with none, and that it cannot be read when the database refuses', async () => {
    expect(await readLawsOf(fakeDb([{ data: [], error: null }]), 'acme/plan')).toEqual({ state: 'none', why: 'no-pack' });
    expect(await readLawsOf(fakeDb([{ data: null, error: { code: '42501', message: 'denied' } }]), 'acme/plan')).toEqual({ state: 'none', why: 'unreadable' });
    expect(await readLawsOf(fakeDb([{ data: [PACK], error: null }, { data: null, error: { message: 'boom' } }]), 'acme/plan')).toEqual({ state: 'none', why: 'unreadable' });
  });
});

// The law variants (PRD 3375 s4) ride the same pack read as the laws, in the same folder, so laws and variants are always of one commit.
describe('the law variants of a law home', () => {
  const VARIANTS = JSON.stringify({
    version: 1, audiences: [{ id: 'BETA', label: 'Beta' }],
    variants: [{
      id: 'new-quotes', condition: { kind: 'flag', key: 'new-quotes' }, feature: 'The new quote page', on: 'New page', off: 'Old page',
      audiences: { BETA: 'on' }, laws: ['BL-QUOTES-1'], legal: [], checked: { how: 'live', on: '2026-11-20', release: null, note: null },
    }],
  });
  const read = (files: { path: string; content: string }[]) =>
    readLawsOf(fakeDb([{ data: [PACK], error: null }, { data: files.map((file) => ({ ...file, sha256: 'x' })), error: null }]), 'acme/plan');
  const law = { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', content: LAW };

  it('returns the variants of the same pack, from the folder its config names', async () => {
    const config = { path: '.omni-loop/config.yml', content: 'kit: 1\npaths:\n  knowledge: docs/knowledge/\n' };
    const result = await read([
      { path: 'docs/knowledge/domains/quotes/business-laws.md', content: LAW },
      { path: 'docs/knowledge/product/law-variants.json', content: VARIANTS },
      { path: '.omni-loop/knowledge/product/law-variants.json', content: '{ not json' },
      config,
    ]);
    expect(result.state === 'read' && result.variants).toMatchObject({ state: 'read', variants: { variants: [{ id: 'new-quotes' }] } });
    expect(result.state === 'read' && result.laws.map((l) => l.id)).toEqual(['BL-QUOTES-1']);
  });

  it('has no variants when the pack holds no file', async () => {
    expect((await read([law])).state === 'read' && (await read([law]))).toMatchObject({ variants: { state: 'none' } });
  });

  it('returns the laws and a note, never unreadable, when the file does not read', async () => {
    const result = await read([law, { path: '.omni-loop/knowledge/product/law-variants.json', content: '{ "version": 2 }' }]);
    expect(result.state).toBe('read');
    if (result.state !== 'read') return;
    expect(result.laws).toHaveLength(1);
    expect(result.variants).toMatchObject({ state: 'unreadable', note: 'law variants: .omni-loop/knowledge/product/law-variants.json does not read — version — must be 1' });
  });
});

// The law checks (PRD 3475 s5) ride the same pack read, from the same folder.
describe('the law checks of a law home', () => {
  const CHECKS = JSON.stringify({ version: 1, checks: [{ id: 'BL-QUOTES-1', how: 'live', setup: {}, on: '2026-11-20' }] });
  const read = (files: { path: string; content: string }[]) =>
    readLawsOf(fakeDb([{ data: [PACK], error: null }, { data: files.map((file) => ({ ...file, sha256: 'x' })), error: null }]), 'acme/plan');
  const law = { path: '.omni-loop/knowledge/domains/quotes/business-laws.md', content: LAW };

  it('returns the checks of the same pack, from the folder its config names', async () => {
    const config = { path: '.omni-loop/config.yml', content: 'kit: 1\npaths:\n  knowledge: docs/knowledge/\n' };
    const result = await read([
      { path: 'docs/knowledge/domains/quotes/business-laws.md', content: LAW },
      { path: 'docs/knowledge/product/law-checks.json', content: CHECKS },
      { path: '.omni-loop/knowledge/product/law-checks.json', content: '{ not json' },
      config,
    ]);
    expect(result.state === 'read' && result.checks).toMatchObject({ state: 'read', checks: { checks: [{ id: 'BL-QUOTES-1' }] } });
  });

  it('has no checks when the pack holds no file', async () => {
    expect(await read([law])).toMatchObject({ state: 'read', checks: { state: 'none' } });
  });

  it('returns the laws and a note, never unreadable, when the file does not read', async () => {
    const result = await read([law, { path: '.omni-loop/knowledge/product/law-checks.json', content: '{ "version": 2 }' }]);
    expect(result.state).toBe('read');
    if (result.state !== 'read') return;
    expect(result.laws).toHaveLength(1);
    expect(result.checks?.state === 'unreadable' && result.checks.note).toBe('law checks: .omni-loop/knowledge/product/law-checks.json does not read — version — must be 1');
  });
});

describe('the demo', () => {
  it('shows a two-dimension variants file and a checks file on fictional laws, with no database', async () => {
    reader.kind = 'demo';
    const demo = await loadBusinessLaws('demo-product-1');
    reader.kind = 'unreadable';
    expect(demo.state).toBe('read');
    if (demo.state !== 'read' || demo.variants.state !== 'read' || demo.checks?.state !== 'read') throw new Error('the demo reads its variants and its checks');
    expect(demo.variants.variants.dimensions.map((d) => d.id)).toEqual(['country', 'rollout']);
    expect(demo.variants.variants.variants).toHaveLength(1);
    expect(demo.variants.variants.variants[0]?.laws).toEqual(['BL-INVOICING-1']);
    expect(demo.checks.checks.checks.length).toBeGreaterThan(0);
  });
});

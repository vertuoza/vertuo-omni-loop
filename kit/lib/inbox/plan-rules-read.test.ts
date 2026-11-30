import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../config.ts';
import { ruleBookAt, ruleBooks } from './plan-rules-read.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'plan-rules-read-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const LAW = '## BR-PRODUCT-1\n\nA rule.\n\nGoverns: kit/\nLocked: @someone, 2026-01-01\n';

describe('plan-rules-read (PRD omni-loop-37)', () => {
  it('reads the decision records, the register entries and the business laws a repository holds', () => {
    const root = repo({
      '.omni-loop/knowledge/adr/0012-tenant-data.md': '# Tenant data\n',
      '.omni-loop/knowledge/product/rules.md': LAW,
      '.omni-loop/knowledge/domains/quotes/business-laws.md': '## BL-QUOTES-1\n\nA quote is signed once.\n\nWhy: a person signs it.\n',
    });
    const book = ruleBookAt({ root, knowledge: '.omni-loop/knowledge', adr: '.omni-loop/knowledge/adr' });
    expect(book?.holds).toBe(true);
    expect([...(book?.ids ?? [])].sort()).toEqual(['ADR-0012', 'BL-QUOTES-1', 'BR-PRODUCT-1']);
  });

  it('holds nothing with an empty ADR folder and no law, and knows nothing where no folder is', () => {
    const root = repo({ '.omni-loop/knowledge/adr/README.md': '# Decisions\n', 'elsewhere/flow/config.yml': 'kit: 1\n' });
    expect(ruleBookAt({ root, knowledge: '.omni-loop/knowledge', adr: '.omni-loop/knowledge/adr' })).toEqual({ holds: false, ids: new Set() });
    expect(ruleBookAt({ root, knowledge: 'elsewhere', adr: 'elsewhere/adr' })).toBeNull();
  });

  it("gives this repository's book under null and its short name, and a target's from its imported copy", () => {
    const root = repo({
      '.omni-loop/knowledge/adr/0001-one.md': '# One\n',
      '.omni-loop/knowledge/repos/api/adr/0007-seven.md': '# Seven\n',
    });
    const config = parseConfig('kit: 1\nrepo:\n  slug: acme/plan\nplan:\n  targets:\n    - repo: acme/api\n      role: back-end\n      knowledge: imported\n      readAt: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n    - repo: acme/web\n      role: front-end\n      knowledge: none\n');
    const books = ruleBooks({ root, config });
    expect([...books.keys()]).toEqual([null, 'plan', 'api']);
    expect([...(books.get('plan')?.ids ?? [])]).toEqual(['ADR-0001']);
    expect([...(books.get('api')?.ids ?? [])]).toEqual(['ADR-0007']);
  });
});

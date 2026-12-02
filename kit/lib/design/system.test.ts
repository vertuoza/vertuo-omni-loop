import { describe, expect, it } from 'vitest';
import { parseDeclaration, readPackageDeclaration } from './system.ts';

const declared = { name: 'acme-ui', setup: 'acme setup --write', check: 'acme check', mcp: 'acme-ui', manifest: '.acme/design.json' };

describe('a design system declaration (PRD omni-loop-38)', () => {
  it('reads a declaration with its five fields', () => {
    expect(parseDeclaration(declared)).toEqual({ kind: 'read', declaration: declared });
  });

  it.each(['name', 'setup', 'check', 'mcp', 'manifest'] as const)('refuses a missing %s, naming the field', (field) => {
    const rest = Object.fromEntries(Object.entries(declared).filter(([key]) => key !== field));
    expect(parseDeclaration(rest)).toEqual({ kind: 'refused', refusals: [expect.stringContaining(`omni.design.${field}:`)] });
  });

  it('refuses an mcp that is no text and an empty setup, each named', () => {
    const read = parseDeclaration({ ...declared, mcp: 7, setup: '' });
    expect(read.kind).toBe('refused');
    if (read.kind === 'refused') {
      expect(read.refusals.some((line) => line.startsWith('omni.design.mcp:'))).toBe(true);
      expect(read.refusals.some((line) => line.startsWith('omni.design.setup:'))).toBe(true);
    }
  });

  it('refuses a value that is no object', () => {
    expect(parseDeclaration('acme').kind).toBe('refused');
  });

  it('reads it from a package.json, and says when the package declares none', () => {
    expect(readPackageDeclaration({ name: '@acme/ui-cli', omni: { design: declared } })).toEqual({ kind: 'read', declaration: declared });
    expect(readPackageDeclaration({ name: '@acme/ui-cli' })).toEqual({ kind: 'refused', refusals: ['omni.design: the package declares no design system'] });
    expect(readPackageDeclaration({ omni: {} }).kind).toBe('refused');
    expect(readPackageDeclaration(null).kind).toBe('refused');
  });
});

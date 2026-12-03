import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { designConfigKey, designSessionLines, readDoctorCache, writeDoctorCache } from './cache.ts';
import { connectedConfigText, installLineOf, npmrcRegistry, registryAdvice, scopeOf, systemBlock } from './connect.ts';
import type { DoctorResult } from './doctor.ts';

const block = systemBlock({ name: 'acme-ui', setup: 'acme setup', check: 'acme check', mcp: 'acme-ui', manifest: '.acme/m.json' }, '@acme/ui-cli', 'allow');

describe('the install line', () => {
  it.each([
    [['pnpm-lock.yaml'], 'pnpm add -D x'],
    [['yarn.lock'], 'yarn add -D x'],
    [['bun.lockb'], 'bun add -d x'],
    [['package-lock.json'], 'npm install --save-dev x'],
    [[], 'npm install --save-dev x'],
  ])('with %j reads %s', (files, line) => {
    expect(installLineOf('x', (name) => files.includes(name))).toBe(line);
  });

  it('takes the first lockfile in the order pnpm, yarn, bun, npm', () => {
    expect(installLineOf('x', () => true)).toBe('pnpm add -D x');
  });
});

describe('the scoped registry', () => {
  it('reads the scope of a package name', () => {
    expect(scopeOf('@acme/ui-cli')).toBe('@acme');
    expect(scopeOf('acme-ui-cli')).toBeNull();
  });

  it('reads the registry, the token line and the variable it reads', () => {
    const npmrc = '# a comment\n@acme:registry=https://registry.acme.test/npm/\n//registry.acme.test/npm/:_authToken=${ACME_TOKEN}\n';
    expect(npmrcRegistry(npmrc, '@acme')).toMatchObject({ url: 'https://registry.acme.test/npm/', tokenVar: 'ACME_TOKEN', literalToken: null });
  });

  it('reads a token written in clear as a secret, with no variable', () => {
    const npmrc = '@acme:registry=https://registry.acme.test/\n//registry.acme.test/:_authToken=abc123\n';
    expect(npmrcRegistry(npmrc, '@acme')).toMatchObject({ tokenVar: null, literalToken: 'abc123' });
  });

  it('reads a registry with no token line, and none for another scope', () => {
    expect(npmrcRegistry('@acme:registry=https://registry.acme.test/\n', '@acme')).toMatchObject({ tokenLine: null, tokenVar: null });
    expect(npmrcRegistry('@acme:registry=https://registry.acme.test/\n', '@other')).toBeNull();
  });

  it('says nothing of an unscoped package, and what a private registry needs for a scoped one', () => {
    expect(registryAdvice('acme', null)).toEqual([]);
    expect(registryAdvice('@acme/ui-cli', null).join('\n')).toContain('@acme:registry=');
  });
});

describe('the config text', () => {
  const text = 'kit: 1\n# keep me\ndesign:\n  enabled: false\n';

  it('writes design.system, design.enabled and the manifest in place, keeping comments', () => {
    const next = connectedConfigText(text, block) ?? '';
    expect(next).toContain('# keep me');
    expect(parse(next)).toMatchObject({ kit: 1, design: { enabled: true, manifest: '.acme/m.json', system: block } });
  });

  it('keeps a manifest the config already names', () => {
    const next = connectedConfigText('kit: 1\ndesign:\n  manifest: mine.json\n', block) ?? '';
    expect(parse(next)).toMatchObject({ design: { manifest: 'mine.json' } });
  });

  it('writes nothing when the config already holds all three', () => {
    const wired = connectedConfigText(text, block) ?? '';
    expect(connectedConfigText(wired, block)).toBeNull();
  });

  it('writes again when one of them differs', () => {
    const wired = connectedConfigText(text, block) ?? '';
    expect(connectedConfigText(wired, { ...block, check: 'acme check --strict' })).not.toBeNull();
  });
});

describe('the doctor cache', () => {
  const graded: DoctorResult = { kind: 'graded', name: 'acme-ui', package: '@acme/ui-cli', verdict: 'red', lines: [{ check: 'mcp', state: 'red', detail: 'it hangs', fix: 'start it by hand' }] };
  const design = { enabled: true, manifest: '.acme/m.json', system: block };
  const day = Date.parse('2026-12-02T10:00:00Z');

  it('reads back for the same configuration on the same day only', () => {
    const root = mkdtempSync(join(tmpdir(), 'omni-design-cache-'));
    writeDoctorCache(root, designConfigKey(design), day, graded);
    expect(readDoctorCache(root, designConfigKey(design), day + 3_600_000)).toEqual(graded);
    expect(readDoctorCache(root, designConfigKey(design), day + 86_400_000)).toBeNull();
    expect(readDoctorCache(root, designConfigKey({ ...design, system: { ...block, fleet: 'off' } }), day)).toBeNull();
  });

  it('is no line without a system, not checked yet without a result, and the first red line with one', () => {
    const root = mkdtempSync(join(tmpdir(), 'omni-design-cache-'));
    expect(designSessionLines(root, { enabled: false }, day)).toEqual([]);
    expect(designSessionLines(root, design, day)).toEqual(['design: not checked yet · omni design doctor']);
    writeDoctorCache(root, designConfigKey(design), day, graded);
    expect(designSessionLines(root, design, day)).toEqual(['design: 🔴 mcp: it hangs → start it by hand']);
  });

  it('prints green, and orange for a note', () => {
    const root = mkdtempSync(join(tmpdir(), 'omni-design-cache-'));
    writeDoctorCache(root, designConfigKey(design), day, { ...graded, verdict: 'green', lines: [] });
    expect(designSessionLines(root, design, day)).toEqual(['design: 🟢 acme-ui works here']);
    writeDoctorCache(root, designConfigKey(design), day, { ...graded, verdict: 'orange', lines: [{ check: 'fleet', state: 'orange', detail: 'fleet jobs will not load acme-ui', fix: 'design.system.fleet: allow' }] });
    expect(designSessionLines(root, design, day)).toEqual(['design: 🟠 fleet: fleet jobs will not load acme-ui → design.system.fleet: allow']);
  });
});

// `omni design connect <package>` (PRD omni-loop-38), through `main()` on a fixture repository with a
// fictional design package in its node_modules whose setup writes a manifest and a tool-server entry.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { BARE_CONFIG, designRepo, omni, plainRepo } from '../test/fixtures/design-package/repo.ts';

const configOf = (root: string): string => readFileSync(join(root, '.omni-loop/config.yml'), 'utf8');
const SYSTEM = { name: 'acme-ui', package: '@acme/ui-cli', setup: 'node node_modules/@acme/ui-cli/setup.mjs', check: 'node node_modules/@acme/ui-cli/check.mjs', mcp: 'acme-ui', manifest: '.acme/omni-design.json', fleet: 'allow' };

describe('omni design connect', () => {
  it('AC-1: one command wires a design system: its setup ran, the config holds design.system with fleet allow and design on, and the doctor is green', async () => {
    const { root } = designRepo();
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.out).toContain('🟢 config');
    expect(result.out).toContain('🟢 package');
    expect(result.out).toContain('🟢 mcp');
    expect(result.out).toContain('🟢 check');
    expect(result.out).toContain('🟢 fleet');
    expect(result.out).not.toContain('🔴');
    expect(result.code).toBe(0);
    expect(existsSync(join(root, '.acme/omni-design.json'))).toBe(true);
    const design = (parse(configOf(root)) as { design: Record<string, unknown> }).design;
    expect(design).toMatchObject({ enabled: true, manifest: '.acme/omni-design.json', system: SYSTEM });
  });

  it('keeps the config comments when it writes in place', async () => {
    const { root } = designRepo();
    await omni(root, ['design', 'connect', '@acme/ui-cli']);
    const text = configOf(root);
    expect(text).toContain('# a comment the connect must keep');
    expect(text).toContain('# and this one');
  });

  it('writes a design section into a config that has none', async () => {
    const { root } = designRepo({ config: 'kit: 1\nrepo:\n  slug: acme/widgets\n' });
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.code).toBe(0);
    expect(parse(configOf(root))).toMatchObject({ design: { enabled: true, system: SYSTEM } });
  });

  it('AC-2: connecting twice changes nothing and prints the doctor again', async () => {
    const { root } = designRepo();
    await omni(root, ['design', 'connect', '@acme/ui-cli']);
    const before = { config: configOf(root), mcp: readFileSync(join(root, '.mcp.json'), 'utf8'), manifest: readFileSync(join(root, '.acme/omni-design.json'), 'utf8') };
    const again = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(again.code).toBe(0);
    expect(again.out).toContain('🟢 mcp');
    expect(again.out).not.toContain('design.system is');
    expect({ config: configOf(root), mcp: readFileSync(join(root, '.mcp.json'), 'utf8'), manifest: readFileSync(join(root, '.acme/omni-design.json'), 'utf8') }).toEqual(before);
  });

  it('a second run keeps a fleet flag a person set to off', async () => {
    const { root } = designRepo();
    await omni(root, ['design', 'connect', '@acme/ui-cli']);
    await omni(root, ['design', 'connect', '@acme/ui-cli']);
    const off = configOf(root).replace('fleet: allow', 'fleet: off');
    const { root: other } = designRepo({ config: off });
    await omni(other, ['design', 'connect', '@acme/ui-cli']);
    expect(configOf(other)).toContain('fleet: off');
  });

  it('AC-3: a missing package prints the install line for the repository package manager and the registry token it needs, and changes no file', async () => {
    const config = BARE_CONFIG;
    const { root } = designRepo({ installed: false, config, files: { '.npmrc': '@acme:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${ACME_REGISTRY_TOKEN}\n' } });
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('pnpm add -D @acme/ui-cli');
    expect(result.out).toContain('@acme:registry=https://npm.pkg.github.com');
    expect(result.out).toContain('ACME_REGISTRY_TOKEN');
    expect(result.out).toContain('read:packages');
    expect(configOf(root)).toBe(config);
    expect(existsSync(join(root, '.mcp.json'))).toBe(false);
  });

  it('a missing scoped package with no .npmrc line says what a private registry needs', async () => {
    const { root } = designRepo({ installed: false });
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.out).toContain('.npmrc has no line for @acme');
  });

  it.each([
    ['yarn.lock', 'yarn add -D acme-ui-cli'],
    ['bun.lock', 'bun add -d acme-ui-cli'],
    ['package-lock.json', 'npm install --save-dev acme-ui-cli'],
    [null, 'npm install --save-dev acme-ui-cli'],
  ])('reads the install line from the lockfile %s', async (lockfile, line) => {
    const { root } = designRepo({ installed: false, lockfile });
    expect((await omni(root, ['design', 'connect', 'acme-ui-cli'])).out).toContain(line);
  });

  it('refuses a repository that is not on Omni Loop, and says to run init', async () => {
    const { root } = plainRepo();
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain('init');
  });

  it('a package that declares no design system is refused, naming the field', async () => {
    const { root } = designRepo();
    writeFileSync(join(root, 'node_modules/@acme/ui-cli/package.json'), JSON.stringify({ name: '@acme/ui-cli', omni: { design: { name: 'acme-ui' } } }));
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('omni.design.setup');
    expect(configOf(root)).toBe(BARE_CONFIG);
  });

  it('a setup that fails writes nothing to the config', async () => {
    const { root } = designRepo();
    writeFileSync(join(root, 'node_modules/@acme/ui-cli/setup.mjs'), 'process.stderr.write("acme-ui: no network\\n"); process.exit(4);\n');
    const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('no network');
    expect(configOf(root)).toBe(BARE_CONFIG);
  });

  describe('another design system already set', () => {
    const other = `${BARE_CONFIG.replace('enabled: false # and this one', 'enabled: true')}  manifest: other.json\n  system:\n    name: other-ui\n    package: other-ui-cli\n    setup: other-ui setup\n    check: other-ui check\n    mcp: other-ui\n    manifest: other.json\n    fleet: allow\n`;

    it('asks which one to keep, and changes nothing', async () => {
      const { root } = designRepo({ config: other });
      const result = await omni(root, ['design', 'connect', '@acme/ui-cli']);
      expect(result.code).toBe(1);
      expect(result.out).toContain('already other-ui');
      expect(result.out).toContain('--replace');
      expect(configOf(root)).toBe(other);
      expect(existsSync(join(root, '.acme'))).toBe(false);
    });

    it('--replace switches to the new one', async () => {
      const { root } = designRepo({ config: other });
      await omni(root, ['design', 'connect', '@acme/ui-cli', '--replace']);
      expect(parse(configOf(root))).toMatchObject({ design: { system: { name: 'acme-ui', fleet: 'allow' } } });
    });

    it('under OMNI_UNATTENDED it changes nothing, even with --replace, and says to record a high outbox item', async () => {
      const { root } = designRepo({ config: other });
      const result = await omni(root, ['design', 'connect', '@acme/ui-cli', '--replace'], { OMNI_UNATTENDED: '1' });
      expect(result.code).toBe(1);
      expect(result.out).toContain('high outbox item');
      expect(configOf(root)).toBe(other);
      expect(existsSync(join(root, '.acme'))).toBe(false);
    });
  });

  it('is a usage error without a package', async () => {
    const { root } = designRepo();
    const result = await omni(root, ['design', 'connect']);
    expect(result.code).toBe(2);
    expect(result.err).toContain('usage: omni design connect <package>');
  });
});

// `omni design doctor` and the session start's `design` line (PRD omni-loop-38), through `main()` on a
// fixture repository wired to a fictional design package. The tool server is the fixture's own.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESIGN_DOCTOR_FILE } from '../lib/design/cache.ts';
import { main } from './omni.ts';
import { BARE_CONFIG, designRepo, omni } from '../test/fixtures/design-package/repo.ts';

/** The config `omni design connect` writes for the fictional package. */
const WIRED = `kit: 1
repo:
  slug: acme/widgets
design:
  enabled: true
  manifest: .acme/omni-design.json
  system:
    name: acme-ui
    package: '@acme/ui-cli'
    setup: node node_modules/@acme/ui-cli/setup.mjs
    check: node node_modules/@acme/ui-cli/check.mjs
    mcp: acme-ui
    manifest: .acme/omni-design.json
    fleet: allow
`;

/** A repository connected to the fictional package, its doctor green. */
async function connected(options: Parameters<typeof designRepo>[0] = {}) {
  const repo = designRepo(options);
  const result = await omni(repo.root, ['design', 'connect', '@acme/ui-cli']);
  expect(result.code).toBe(0);
  return repo;
}

/** Points the design server's entry in `.mcp.json` somewhere else. */
function serveFrom(root: string, command: string, args: string[]): void {
  writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { 'acme-ui': { command, args } } }));
}

describe('omni design doctor', () => {
  it('prints one green line per check on a connected repository, and exits 0', async () => {
    const { root } = await connected();
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(0);
    expect(result.out.split('\n').filter((line) => line.startsWith('🟢'))).toHaveLength(5);
    expect(result.out).toContain('acme-ui answers initialize and tools/list · 2 tools');
  });

  it('prints design system: none and exits 0 with no design.system', async () => {
    const { root } = designRepo();
    const result = await omni(root, ['design', 'doctor']);
    expect(result).toMatchObject({ code: 0, out: 'design system: none\n' });
  });

  it('AC-4: a server started from a path in a home folder is red, naming the path and the fix, and exits 1', async () => {
    const { root } = await connected();
    serveFrom(root, 'node', ['/Users/someone/acme-ui/apps/mcp/main.ts']);
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('🔴 mcp');
    expect(result.out).toContain('/Users/someone/acme-ui/apps/mcp/main.ts');
    expect(result.out).toContain('run the setup from the installed package, not a checkout');
  });

  it('AC-5: a server that never answers tools/list is red after 10 seconds, stopped, and the command exits 1', async () => {
    const { root } = await connected();
    serveFrom(root, 'node', ['.acme/server.ts', 'hang']);
    const started = Date.now();
    const result = await omni(root, ['design', 'doctor']);
    expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
    expect(result.code).toBe(1);
    expect(result.out).toContain('🔴 mcp  acme-ui did not answer tools/list within 10 s, and was stopped');
  }, 30_000);

  it('a server that exits before it answers is red with its error', async () => {
    const { root } = await connected();
    serveFrom(root, 'node', ['.acme/server.ts', 'exit']);
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('exited with 3 before it answered: acme-ui: cannot find the design tokens');
  });

  it('the server gets the command env: a variable .mcp.json reads is filled', async () => {
    const { root } = await connected();
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { 'acme-ui': { command: 'node', args: ['.acme/server.ts', '${ACME_UI_MODE}'] } } }));
    const result = await omni(root, ['design', 'doctor'], { ACME_UI_MODE: 'exit' });
    expect(result.code).toBe(1);
    expect(result.out).toContain('exited with 3');
  });

  it('a failing check of the system is red with its exit code and fix', async () => {
    const { root } = await connected();
    writeFileSync(join(root, 'node_modules/@acme/ui-cli/check.mjs'), 'process.stderr.write("acme-ui: stale laws\\n"); process.exit(2);\n');
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('🔴 check');
    expect(result.out).toContain('exits 2');
    expect(result.out).toContain('run node node_modules/@acme/ui-cli/check.mjs and fix what it reports');
  });

  it('a package that is not installed is red with the install line, and its check is never run', async () => {
    const { root } = designRepo({ installed: false, config: WIRED });
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('🔴 package  @acme/ui-cli is not installed → install it: pnpm add -D @acme/ui-cli');
    expect(result.out).toContain('🔴 check  not checked');
  });

  it('a scoped registry whose token is not set is red, naming the variable and never a value', async () => {
    const npmrc = '@acme:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${ACME_REGISTRY_TOKEN}\n';
    const { root } = await connected();
    writeFileSync(join(root, '.npmrc'), npmrc);
    const missing = await omni(root, ['design', 'doctor'], { ACME_REGISTRY_TOKEN: undefined });
    expect(missing.code).toBe(1);
    expect(missing.out).toContain('ACME_REGISTRY_TOKEN is not set');
    const present = await omni(root, ['design', 'doctor'], { ACME_REGISTRY_TOKEN: 'sekret-registry-value' });
    expect(present.code).toBe(0);
    expect(present.out).toContain('@acme token here');
    expect(present.out).not.toContain('sekret-registry-value');
  });

  it('a token in the output of the system check is masked', async () => {
    const { root } = await connected();
    writeFileSync(join(root, 'node_modules/@acme/ui-cli/check.mjs'), 'process.stderr.write(`failed with ${process.env.ACME_REGISTRY_TOKEN}\\n`); process.exit(2);\n');
    writeFileSync(join(root, '.npmrc'), '@acme:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=${ACME_REGISTRY_TOKEN}\n');
    const result = await omni(root, ['design', 'doctor'], { ACME_REGISTRY_TOKEN: 'sekret-registry-value' });
    expect(result.out).toContain('failed with [masked]');
    expect(result.out).not.toContain('sekret-registry-value');
  });

  it('AC-10: with fleet off the fleet line is orange, naming design.system.fleet: allow, and the command exits 0', async () => {
    const { root } = await connected();
    const config = join(root, '.omni-loop/config.yml');
    writeFileSync(config, readFileSync(config, 'utf8').replace('fleet: allow', 'fleet: off'));
    const result = await omni(root, ['design', 'doctor']);
    expect(result.code).toBe(0);
    expect(result.out).toContain('🟠 fleet  fleet jobs will not load acme-ui → design.system.fleet: allow');
  });

  it('--json prints the same lines as data', async () => {
    const { root } = await connected();
    const result = await omni(root, ['design', 'doctor', '--json']);
    const parsed = JSON.parse(result.out) as { kind: string; verdict: string; lines: { check: string; state: string }[] };
    expect(parsed).toMatchObject({ kind: 'graded', verdict: 'green' });
    expect(parsed.lines.map((line) => `${line.check}:${line.state}`)).toEqual(['config:green', 'package:green', 'mcp:green', 'check:green', 'fleet:green']);
    expect((await omni(root, ['design', 'doctor', '--json'], {})).code).toBe(0);
  });

  it('--json of a repository with no design.system says none', async () => {
    const { root } = designRepo();
    expect(JSON.parse((await omni(root, ['design', 'doctor', '--json'])).out)).toEqual({ kind: 'none' });
  });

  it('is a usage error with an operand or an unknown flag', async () => {
    const { root } = designRepo();
    expect((await omni(root, ['design', 'doctor', 'extra'])).code).toBe(2);
    expect((await omni(root, ['design', 'doctor', '--nope'])).code).toBe(2);
  });
});

describe('the doctor keeps its result for the session start', () => {
  const BYTES = (root: string) => existsSync(join(root, DESIGN_DOCTOR_FILE));

  /** `omni session start`, offline, at the real time: its printed lines. */
  async function sessionStart(root: string): Promise<string[]> {
    const out: string[] = [];
    await main(['session', 'start'], {
      cwd: root,
      stdout: { write: (s: string) => out.push(s) },
      stderr: { write: () => undefined },
      env: { ...process.env },
      tokens: { read: () => null, write: () => undefined },
      fetch: () => Promise.reject(new TypeError('fetch failed')),
      now: () => Date.now(),
      syncBudgetMs: 1,
    });
    return out.join('').split('\n');
  }

  it('AC-11: a repository with no design.system prints no design line', async () => {
    const { root } = designRepo({ config: BARE_CONFIG });
    await omni(root, ['design', 'doctor']);
    expect((await sessionStart(root)).filter((line) => line.startsWith('design:'))).toEqual([]);
  });

  it('prints design: not checked yet without a result, never green', async () => {
    const { root } = designRepo({ config: WIRED });
    const lines = await sessionStart(root);
    expect(lines).toContain('design: not checked yet · omni design doctor');
  });

  it('prints the green line from the cache, once the doctor ran', async () => {
    const { root } = await connected();
    await omni(root, ['design', 'doctor']);
    expect(await sessionStart(root)).toContain('design: 🟢 acme-ui works here');
  });

  it('prints the first red line and its fix from the cache', async () => {
    const { root } = await connected();
    serveFrom(root, 'node', ['/Users/someone/acme-ui/main.ts']);
    await omni(root, ['design', 'doctor']);
    const line = (await sessionStart(root)).find((l) => l.startsWith('design:')) ?? '';
    expect(line).toContain('🔴 mcp: ');
    expect(line).toContain('run the setup from the installed package, not a checkout');
  });

  it('a changed configuration reads as not checked yet: the cache is per configuration', async () => {
    const { root } = await connected();
    await omni(root, ['design', 'doctor']);
    const config = join(root, '.omni-loop/config.yml');
    writeFileSync(config, readFileSync(config, 'utf8').replace('fleet: allow', 'fleet: off'));
    expect(await sessionStart(root)).toContain('design: not checked yet · omni design doctor');
  });

  it('--fleet keeps no result: a runner keeps its own', async () => {
    const { root } = designRepo({ config: WIRED });
    await omni(root, ['design', 'doctor', '--fleet']);
    expect(BYTES(root)).toBe(false);
    await omni(root, ['design', 'doctor']);
    expect(BYTES(root)).toBe(true);
  });
});

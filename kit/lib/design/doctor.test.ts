import { describe, expect, it } from 'vitest';
import { attempt, doctorExitCode, formatDoctor, gradeDoctor, type DoctorReads, type DoctorResult } from './doctor.ts';
import { parseManifest } from './manifest.ts';

const ROOT = '/work/acme-shop';
const HOME = '/home/dana';
const system = { name: 'acme-ui', package: '@acme/ui-cli', setup: 'acme setup --write', check: 'acme check', mcp: 'acme-ui', manifest: '.acme/design.json', fleet: 'allow' };
const manifest = parseManifest({ 'omni-design': 1 });

/** Every read green: a wired repository whose server answers and whose check passes. */
function reads(over: Partial<DoctorReads> = {}): DoctorReads {
  return {
    root: ROOT,
    home: HOME,
    config: { enabled: true, system, manifestPath: '.acme/design.json', manifest },
    package: { installed: true, installLine: 'pnpm add -D @acme/ui-cli', registry: null },
    mcp: { kind: 'entry', command: 'node', args: ['node_modules/@acme/ui-cli/mcp.mjs'] },
    probe: { kind: 'answered', tools: 4 },
    check: { code: 0, output: 'all screens follow acme-ui' },
    secrets: [],
    ...over,
  };
}

function graded(result: DoctorResult) {
  if (result.kind !== 'graded') throw new Error('expected a graded doctor');
  return result;
}

const line = (result: DoctorResult, check: string) => {
  const found = graded(result).lines.find((l) => l.check === check);
  if (!found) throw new Error(`no ${check} line`);
  return found;
};

describe('the design doctor grades its reads (PRD omni-loop-38)', () => {
  it('says design system: none when the config sets no design.system', () => {
    const result = gradeDoctor(reads({ config: { enabled: true, system: undefined, manifestPath: null, manifest: { kind: 'none' } } }));
    expect(result).toEqual({ kind: 'none' });
    expect(formatDoctor(result)).toEqual(['design system: none']);
    expect(doctorExitCode(result)).toBe(0);
  });

  it('grades a wired repository green on its five lines, in order, and exits 0', () => {
    const result = graded(gradeDoctor(reads()));
    expect(result.lines.map((l) => [l.check, l.state])).toEqual([
      ['config', 'green'],
      ['package', 'green'],
      ['mcp', 'green'],
      ['check', 'green'],
      ['fleet', 'green'],
    ]);
    expect(result.lines.every((l) => l.fix === null)).toBe(true);
    expect(result.verdict).toBe('green');
    expect(doctorExitCode(result)).toBe(0);
    expect(formatDoctor(result)[0]).toBe('design system: acme-ui (@acme/ui-cli)');
    expect(formatDoctor(result).slice(1).every((text) => text.startsWith('🟢 '))).toBe(true);
  });

  describe('each line red with its fix', () => {
    const cases: [string, Partial<DoctorReads>, string, string][] = [
      ['design off', { config: { enabled: false, system, manifestPath: '.acme/design.json', manifest } }, 'config', 'design.enabled: true'],
      ['a design.system that does not read', { config: { enabled: true, system: { ...system, fleet: 'sometimes' }, manifestPath: '.acme/design.json', manifest } }, 'config', 'design.system'],
      ['no design.manifest', { config: { enabled: true, system, manifestPath: null, manifest: { kind: 'none' } } }, 'config', 'design.manifest: .acme/design.json'],
      ['a manifest Omni refuses', { config: { enabled: true, system, manifestPath: '.acme/design.json', manifest: { kind: 'refused', refusals: ['omni-design: Invalid input'] } } }, 'config', 'acme setup --write'],
      ['the package not installed', { package: { installed: false, installLine: 'pnpm add -D @acme/ui-cli', registry: null } }, 'package', 'pnpm add -D @acme/ui-cli'],
      ['the registry token missing', { package: { installed: true, installLine: 'pnpm add -D @acme/ui-cli', registry: { scope: '@acme', url: 'https://npm.pkg.github.com', tokenVar: 'NODE_AUTH_TOKEN', tokenPresent: false } } }, 'package', 'NODE_AUTH_TOKEN'],
      ['no .mcp.json', { mcp: { kind: 'no-file' }, probe: null }, 'mcp', 'acme setup --write'],
      ['no server of that name', { mcp: { kind: 'missing' }, probe: null }, 'mcp', 'acme setup --write'],
      ['a server with no command', { mcp: { kind: 'no-command' }, probe: null }, 'mcp', 'command'],
      ['a server that exits', { probe: { kind: 'exited', code: 3, stderr: 'cannot find module' } }, 'mcp', 'node node_modules/@acme/ui-cli/mcp.mjs'],
      ['a server that fails to start', { probe: { kind: 'failed', error: 'spawn node ENOENT' } }, 'mcp', 'node node_modules/@acme/ui-cli/mcp.mjs'],
      ['a check that fails', { check: { code: 2, output: 'inbox: 3 colours off the palette\nsee acme check --explain' } }, 'check', 'acme check'],
      ['a check that never finished', { check: { code: null, output: '' } }, 'check', 'acme check'],
    ];

    it.each(cases)('%s', (_name, over, check, fix) => {
      const result = graded(gradeDoctor(reads(over)));
      const red = line(result, check);
      expect(red.state).toBe('red');
      expect(red.fix).toContain(fix);
      expect(result.verdict).toBe('red');
      expect(doctorExitCode(result)).toBe(1);
      expect(formatDoctor(result).find((text) => text.startsWith(`🔴 ${check}`))).toContain(fix);
    });
  });

  it('names the refused design.system field, and marks every line that needs it not checked, never green', () => {
    const result = graded(gradeDoctor(reads({ config: { enabled: true, system: { ...system, setup: 7 }, manifestPath: '.acme/design.json', manifest } })));
    expect(line(result, 'config').detail).toContain('design.system.setup');
    for (const check of ['package', 'mcp', 'check', 'fleet']) {
      expect(line(result, check).state).toBe('red');
      expect(line(result, check).detail).toContain('not checked');
    }
  });

  it('a timeout of the server names the wait and that it was stopped', () => {
    const result = graded(gradeDoctor(reads({ probe: { kind: 'timeout', ms: 10_000 } })));
    expect(line(result, 'mcp').state).toBe('red');
    expect(line(result, 'mcp').detail).toContain('10 s');
    expect(line(result, 'mcp').detail).toContain('stopped');
  });

  it('AC-4: a design server started from a path in a home folder is red, naming the path and the setup from the installed package', () => {
    const path = '/home/dana/system-design/apps/mcp/main.ts';
    const result = graded(gradeDoctor(reads({ mcp: { kind: 'entry', command: 'bun', args: [path] }, probe: null })));
    const mcp = line(result, 'mcp');
    expect(mcp.state).toBe('red');
    expect(mcp.detail).toContain(path);
    expect(mcp.detail).toContain('home folder');
    expect(mcp.fix).toContain('run the setup from the installed package, not a checkout');
    expect(mcp.fix).toContain('acme setup --write');
    expect(doctorExitCode(result)).toBe(1);
  });

  it.each([
    ['a macOS home folder', 'bun', ['/Users/dana/acme/mcp.ts'], 'home folder'],
    ['a tilde path', '~/acme/bin/acme-mcp', [], 'home folder'],
    ['an absolute command outside the repository', '/opt/acme/bin/acme-mcp', [], 'outside the repository'],
    ['an absolute argument outside the repository', 'node', ['/srv/acme/mcp.mjs'], 'outside the repository'],
  ])('%s is red', (_name, command, args, words) => {
    const mcp = line(gradeDoctor(reads({ mcp: { kind: 'entry', command, args }, probe: null })), 'mcp');
    expect(mcp.state).toBe('red');
    expect(mcp.detail).toContain(words);
  });

  it('an absolute path inside the repository is no laptop path', () => {
    const inside = `${ROOT}/node_modules/@acme/ui-cli/mcp.mjs`;
    expect(line(gradeDoctor(reads({ mcp: { kind: 'entry', command: 'node', args: [inside] } })), 'mcp').state).toBe('green');
  });

  it('a repository inside the home folder still reads its own paths as inside', () => {
    const root = '/home/dana/acme-shop';
    const result = gradeDoctor(reads({ root, mcp: { kind: 'entry', command: `${root}/node_modules/.bin/acme-mcp`, args: [] } }));
    expect(line(result, 'mcp').state).toBe('green');
  });

  it('a laptop path is red even when no probe ran, and never reads as a pass', () => {
    const result = graded(gradeDoctor(reads({ mcp: { kind: 'entry', command: 'bun', args: ['/home/dana/x.ts'] }, probe: null })));
    expect(result.verdict).toBe('red');
  });

  it('a server whose probe never ran is red, never green', () => {
    const mcp = line(gradeDoctor(reads({ probe: null })), 'mcp');
    expect(mcp.state).toBe('red');
    expect(mcp.detail).toContain('not checked');
  });

  it('fleet: off is orange, a note naming the fix, and exits 0', () => {
    const result = graded(gradeDoctor(reads({ config: { enabled: true, system: { ...system, fleet: 'off' }, manifestPath: '.acme/design.json', manifest } })));
    expect(line(result, 'fleet')).toEqual({ check: 'fleet', state: 'orange', detail: 'fleet jobs will not load acme-ui', fix: 'design.system.fleet: allow' });
    expect(result.verdict).toBe('orange');
    expect(doctorExitCode(result)).toBe(0);
    expect(formatDoctor(result).find((text) => text.startsWith('🟠 fleet'))).toBe('🟠 fleet  fleet jobs will not load acme-ui → design.system.fleet: allow');
  });

  it('a fleet left unset reads as off', () => {
    const unset = Object.fromEntries(Object.entries(system).filter(([key]) => key !== 'fleet'));
    expect(line(gradeDoctor(reads({ config: { enabled: true, system: unset, manifestPath: '.acme/design.json', manifest } })), 'fleet').state).toBe('orange');
  });

  describe('a crashed read is red, never green', () => {
    const crash = { kind: 'crashed', error: 'EACCES: permission denied' } as const;
    it.each([
      ['config', { config: crash }],
      ['package', { package: crash }],
      ['mcp', { mcp: crash }],
      ['mcp', { probe: crash }],
      ['check', { check: crash }],
    ] as [string, Partial<DoctorReads>][])('%s', (check, over) => {
      const result = graded(gradeDoctor(reads(over)));
      expect(line(result, check).state).toBe('red');
      expect(line(result, check).detail).toContain('EACCES');
      expect(result.verdict).toBe('red');
    });

    it('a crashed config leaves no line green', () => {
      const result = graded(gradeDoctor(reads({ config: crash })));
      expect(result.lines.some((l) => l.state === 'green')).toBe(false);
    });
  });

  it('attempt turns a throw into a crashed read, and passes a value through', () => {
    expect(attempt(() => 7)).toBe(7);
    expect(
      attempt(() => {
        throw new Error('boom\nstack');
      }),
    ).toEqual({ kind: 'crashed', error: 'boom' });
  });

  it('masks a known secret and token-shaped strings in every line', () => {
    const token = `npm_${'a'.repeat(36)}`;
    const github = `ghp_${'b'.repeat(36)}`;
    const known = `s3cr3t-${'c'.repeat(12)}`;
    const result = gradeDoctor(
      reads({
        secrets: [known],
        probe: { kind: 'exited', code: 1, stderr: `401 with ${token} and ${known}` },
        check: { code: 1, output: `auth ${github} refused` },
      }),
    );
    const text = formatDoctor(result).join('\n') + JSON.stringify(result);
    expect(text).not.toContain(token);
    expect(text).not.toContain(github);
    expect(text).not.toContain(known);
    expect(text).toContain('[masked]');
  });
});

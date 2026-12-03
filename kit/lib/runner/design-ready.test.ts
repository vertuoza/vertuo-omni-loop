// The runner's design gate (PRD omni-loop-38, s5): `designReady` runs the design doctor in each checkout whose
// config sets design.system, caches its verdict per repository and config commit, runs it again every 10 minutes
// while it is red, and the gate holds back a repository while its doctor runs or is red. A fake doctor and a fake
// clock stand in for the real ones; nothing here starts a process.
import { describe, expect, it } from 'vitest';
import { DESIGN_RECHECK_MS, designHolds, designReady, doctorHold, heldBack, newDesignGate } from './design-ready.ts';
import type { DesignReads, DoctorRun } from './design-ready.ts';

const T0 = Date.parse('2026-12-02T12:00:00.000Z');
const REPO = 'acme/widgets';
const OTHER = 'acme/gadgets';

/** A doctor's `--json` output: its lines as the doctor grades them. */
function graded(verdict: 'green' | 'orange' | 'red', lines: { check: string; state: string; detail: string; fix: string | null }[]): string {
  return JSON.stringify({ kind: 'graded', name: 'acme-ui', package: '@acme/ui-cli', verdict, lines });
}

const GREEN: DoctorRun = { code: 0, stdout: graded('green', [{ check: 'config', state: 'green', detail: 'design on', fix: null }]), stderr: '' };
const RED: DoctorRun = {
  code: 1,
  stdout: graded('red', [
    { check: 'config', state: 'green', detail: 'design on', fix: null },
    { check: 'mcp', state: 'red', detail: 'acme-ui did not answer tools/list within 10 s, and was stopped', fix: 'start it by hand and read its error: npx acme-ui-mcp' },
    { check: 'check', state: 'red', detail: 'acme-ui check exits 2', fix: 'run acme-ui check and fix what it reports' },
  ]),
  stderr: '',
};

/** Fake reads: each repository's config commit and whether it sets design.system, and the doctor's answers in turn. */
function fakeReads(configs: Record<string, { commit: string; system: boolean } | Error>, answers: Record<string, (DoctorRun | Error)[]>) {
  const ran: string[] = [];
  const reads: DesignReads = {
    config: (repo) => {
      const config = configs[repo];
      if (config === undefined) return { commit: 'none', system: false };
      if (config instanceof Error) throw config;
      return config;
    },
    doctor: (repo) => {
      ran.push(repo);
      const answer = answers[repo]?.shift() ?? GREEN;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  return { reads, ran, configs };
}

describe('doctorHold', () => {
  it('holds nothing back on a green or orange doctor', () => {
    expect(doctorHold(REPO, GREEN)).toBeNull();
    expect(doctorHold(REPO, { code: 0, stdout: graded('orange', [{ check: 'fleet', state: 'orange', detail: 'fleet jobs will not load acme-ui', fix: 'design.system.fleet: allow' }]), stderr: '' })).toBeNull();
  });

  it('holds back a checkout whose config sets no design.system while its origin\'s does: it is behind, never ready', () => {
    expect(doctorHold(REPO, { code: 0, stdout: '{"kind":"none"}\n', stderr: '' })).toEqual({
      repo: REPO,
      check: 'doctor: the runner\'s checkout sets no design.system, though its origin does',
      fix: 'pull the runner\'s checkout of the repository · reproduce: omni design doctor --fleet',
    });
  });

  it('holds the repository back on a red doctor, naming its first red check, its fix and the line that reproduces it', () => {
    expect(doctorHold(REPO, RED)).toEqual({
      repo: REPO,
      check: 'mcp: acme-ui did not answer tools/list within 10 s, and was stopped',
      fix: 'start it by hand and read its error: npx acme-ui-mcp · reproduce: omni design doctor --fleet',
    });
  });

  it('counts a doctor that crashed, printed no JSON or exited non-zero on a green verdict as red, never green (BL-GATE-1)', () => {
    const crashed = doctorHold(REPO, { code: 2, stdout: '', stderr: 'TypeError: cannot read design\n    at doctor (doctor.ts:1)\n' });
    expect(crashed).toEqual({ repo: REPO, check: 'doctor: exited 2: TypeError: cannot read design', fix: 'run it in the repository and read its error · reproduce: omni design doctor --fleet' });
    expect(doctorHold(REPO, { code: 0, stdout: 'not json', stderr: '' })?.check).toBe('doctor: its output does not read as the doctor\'s');
    expect(doctorHold(REPO, { code: 1, stdout: GREEN.stdout, stderr: '' })?.check).toBe('doctor: exited 1 on a green verdict');
    expect(doctorHold(REPO, { code: null, stdout: '', stderr: '' })?.check).toBe('doctor: did not finish');
  });

  it('names the error of a doctor that crashed on a checkout not installed, never the stack\'s location, and says to install it (#3512)', () => {
    const stderr = [
      'node:internal/modules/package_json_reader:331',
      '  throw new ERR_MODULE_NOT_FOUND(packageName, fileURLToPath(base), null);',
      '        ^',
      '',
      'Error [ERR_MODULE_NOT_FOUND]: Cannot find package \'yaml\' imported from /home/runner/repos/widgets/kit/lib/config.ts',
      '    at Object.getPackageJSONURL (node:internal/modules/package_json_reader:331:9)',
      '',
    ].join('\n');
    expect(doctorHold(REPO, { code: 1, stdout: '', stderr })).toEqual({
      repo: REPO,
      check: 'doctor: exited 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package \'yaml\' imported from /home/runner/repos/widgets/kit/lib/config.ts',
      fix: 'install the runner\'s checkout of the repository, then check again · reproduce: omni design doctor --fleet',
    });
  });

  it('picks the error line past a stack\'s location, says to install only for a module the checkout lacks, and keeps the first line when no line reads as an error', () => {
    const located = (error: string): DoctorRun => ({ code: 1, stdout: '', stderr: `file:///repo/kit/lib/design/doctor.ts:12\n    at doctor\n${error}\n` });
    expect(doctorHold(REPO, located('TypeError: cannot read design'))).toEqual({
      repo: REPO, check: 'doctor: exited 1: TypeError: cannot read design', fix: 'run it in the repository and read its error · reproduce: omni design doctor --fleet',
    });
    expect(doctorHold(REPO, located('Error: Cannot find module \'/repo/kit/bin/omni.ts\''))?.fix)
      .toBe('install the runner\'s checkout of the repository, then check again · reproduce: omni design doctor --fleet');
    expect(doctorHold(REPO, { code: 3, stdout: '', stderr: '\n  killed by the runner\n  later line\n' })?.check).toBe('doctor: exited 3: killed by the runner');
    expect(doctorHold(REPO, { code: 1, stdout: '', stderr: 'the stack mentions an Error, this is no error line\n' })?.check)
      .toBe('doctor: exited 1: the stack mentions an Error, this is no error line');
  });

  it('masks a secret and keeps each text within 160 characters, the reproduce line kept whole', () => {
    const token = ['npm', 'a'.repeat(36)].join('_');
    const long = 'x'.repeat(300);
    const hold = doctorHold(REPO, {
      code: 1,
      stdout: graded('red', [{ check: 'package', state: 'red', detail: `the registry refused ${token} ${long}`, fix: `set NPM_TOKEN=${token} ${long}` }]),
      stderr: '',
    });
    expect(hold).not.toBeNull();
    expect(JSON.stringify(hold)).not.toContain(token);
    expect(hold?.check.length).toBeLessThanOrEqual(160);
    expect(hold?.fix.length).toBeLessThanOrEqual(160);
    expect(hold?.fix.endsWith(' · reproduce: omni design doctor --fleet')).toBe(true);
  });
});

describe('designReady', () => {
  it('runs no doctor and holds nothing back in a repository whose config sets no design.system (AC-11)', async () => {
    const gate = newDesignGate();
    const { reads, ran } = fakeReads({ [REPO]: { commit: 'c1', system: false } }, {});
    await designReady(gate, new Map([[REPO, '/repos/widgets']]), reads, T0);
    expect(ran).toEqual([]);
    expect(designHolds(gate)).toEqual([]);
    expect(heldBack(gate, REPO)).toBe(false);
  });

  it('holds a repository back while its doctor runs, then while it is red, and lifts it once a doctor ten minutes later is green (AC-6, AC-7)', async () => {
    const gate = newDesignGate();
    const { reads, ran } = fakeReads({ [REPO]: { commit: 'c1', system: true } }, { [REPO]: [RED, GREEN] });
    const pass = designReady(gate, new Map([[REPO, '/repos/widgets']]), reads, T0);
    // Marked before the doctor's first await: not finished is never passed.
    expect(heldBack(gate, REPO)).toBe(true);
    expect(designHolds(gate)).toEqual([{ repo: REPO, check: 'doctor: still running', fix: 'wait for it to end · reproduce: omni design doctor --fleet' }]);
    await pass;
    expect(heldBack(gate, REPO)).toBe(true);
    expect(designHolds(gate)[0]?.check).toBe('mcp: acme-ui did not answer tools/list within 10 s, and was stopped');

    // Within ten minutes, the cached red stands: no doctor runs again.
    await designReady(gate, new Map([[REPO, '/repos/widgets']]), reads, T0 + DESIGN_RECHECK_MS - 1);
    expect(ran).toEqual([REPO]);

    // Ten minutes after it started, it runs again; its red hold stays while it runs, and the green lifts it.
    const again = designReady(gate, new Map([[REPO, '/repos/widgets']]), reads, T0 + DESIGN_RECHECK_MS);
    expect(designHolds(gate)[0]?.check).toBe('mcp: acme-ui did not answer tools/list within 10 s, and was stopped');
    await again;
    expect(ran).toEqual([REPO, REPO]);
    expect(designHolds(gate)).toEqual([]);
    expect(heldBack(gate, REPO)).toBe(false);
  });

  it('caches a green doctor per repository and config commit: it runs again only once the config commit moves', async () => {
    const gate = newDesignGate();
    const { reads, ran, configs } = fakeReads({ [REPO]: { commit: 'c1', system: true } }, { [REPO]: [GREEN, RED] });
    const checkouts = new Map([[REPO, '/repos/widgets']]);
    await designReady(gate, checkouts, reads, T0);
    await designReady(gate, checkouts, reads, T0 + 5 * DESIGN_RECHECK_MS);
    expect(ran).toEqual([REPO]);
    configs[REPO] = { commit: 'c2', system: true };
    await designReady(gate, checkouts, reads, T0 + 6 * DESIGN_RECHECK_MS);
    expect(ran).toEqual([REPO, REPO]);
    expect(heldBack(gate, REPO)).toBe(true);
  });

  it('counts a doctor that could not be started as red, with its error', async () => {
    const gate = newDesignGate();
    const { reads } = fakeReads({ [REPO]: { commit: 'c1', system: true } }, { [REPO]: [new Error('spawn omni ENOENT')] });
    await designReady(gate, new Map([[REPO, '/repos/widgets']]), reads, T0);
    expect(designHolds(gate)).toEqual([{ repo: REPO, check: 'doctor: could not run: spawn omni ENOENT', fix: 'run it in the repository and read its error · reproduce: omni design doctor --fleet' }]);
  });

  it('lifts a hold once the config no longer sets design.system', async () => {
    const gate = newDesignGate();
    const { reads, configs } = fakeReads({ [REPO]: { commit: 'c1', system: true } }, { [REPO]: [RED] });
    const checkouts = new Map([[REPO, '/repos/widgets']]);
    await designReady(gate, checkouts, reads, T0);
    expect(heldBack(gate, REPO)).toBe(true);
    configs[REPO] = { commit: 'c2', system: false };
    await designReady(gate, checkouts, reads, T0 + 1000);
    expect(heldBack(gate, REPO)).toBe(false);
    expect(designHolds(gate)).toEqual([]);
  });

  it('keeps what it knew of a repository whose config could not be read, and gates no repository it never read', async () => {
    const gate = newDesignGate();
    const { reads, configs, ran } = fakeReads({ [REPO]: { commit: 'c1', system: true }, [OTHER]: new Error('fetch failed') }, { [REPO]: [RED] });
    const checkouts = new Map([[REPO, '/repos/widgets'], [OTHER, '/repos/gadgets']]);
    await designReady(gate, checkouts, reads, T0);
    expect(heldBack(gate, OTHER)).toBe(false);
    configs[REPO] = new Error('fetch failed');
    await designReady(gate, checkouts, reads, T0 + DESIGN_RECHECK_MS);
    expect(ran).toEqual([REPO]);
    expect(heldBack(gate, REPO)).toBe(true);
  });

  it('holds back each red repository, sorted, fifty at most', async () => {
    const gate = newDesignGate();
    const repos = Array.from({ length: 60 }, (_, n) => `acme/repo-${String(n).padStart(2, '0')}`);
    const { reads } = fakeReads(Object.fromEntries(repos.map((repo) => [repo, { commit: 'c1', system: true }])), Object.fromEntries(repos.map((repo) => [repo, [RED]])));
    await designReady(gate, new Map(repos.map((repo) => [repo, `/repos/${repo}`])), reads, T0);
    const holds = designHolds(gate);
    expect(holds).toHaveLength(50);
    expect(holds[0]?.repo).toBe('acme/repo-00');
    expect(heldBack(gate, 'acme/repo-59')).toBe(true);
  });
});

// `omni session wave <prd> --wave <w>` and `omni session opener` (PRD omni-loop-36 s6), through `main()`
// on a fixture plan repository, with a fake opener that writes each sub-session's result as it opens.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../../test/fixture.ts';
import { main } from '../../bin/omni.ts';
import { waveResultDir } from './lead.ts';
import type { Opener, OpenerKind, SubSessionStart } from './opener.ts';
import { resultPath, writeResult } from './result.ts';

const PLAN = [
  '# Plan',
  '',
  '## Slices',
  '',
  '| id | repo | slice | territory | blocked by | wave | tier |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  '| s1 | acme/api | one | `src/a` | — | 1 | build |',
  '| s2 | acme/web | two | `src/b` | — | 1 | build |',
  '| s3 | acme/api | three | `src/c` | s1 | 2 | build |',
  '',
].join('\n');

function io() {
  const out: string[] = [];
  return { out: () => out.join(''), stdout: { write: (s: string) => out.push(s) }, stderr: { write: () => undefined } };
}

/** A plan repository with the plan and a checkout per target, under the worktrees folder. */
function planRepo({ checkouts = ['api', 'web'], kitIn = [] as string[] } = {}) {
  const { root } = makeRepo({ git: true, files: { '.omni-loop/config.yml': 'kit: 1\nrepo:\n  slug: acme/plan\nlimits:\n  parallelSteps: 3\n  claimStaleMinutes: 30\n', 'plan.md': PLAN } });
  for (const name of checkouts) mkdirSync(join(root, '.claude/worktrees/targets', `${name}@omni-loop-36`), { recursive: true });
  for (const name of kitIn) {
    const bin = join(root, '.claude/worktrees/targets', `${name}@omni-loop-36`, '.omni-loop/bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'omni.mjs'), '');
  }
  return root;
}

/** An opener that records each start and writes its result at once, each slice merged. */
function writingOpener(scratch: string, kind: OpenerKind = 'tmux') {
  const starts: SubSessionStart[] = [];
  const opener: Opener = {
    kind,
    open(start) {
      starts.push(start);
      writeResult(resultPath(waveResultDir(start.prd, start.wave, scratch), start.repo), {
        prd: start.prd,
        wave: start.wave,
        repo: start.repo,
        slices: start.slices.map((slice) => ({ slice, status: 'merged', reason: null, out: null })),
      });
      return Promise.resolve({ id: start.repo, opener: kind, folder: start.folder });
    },
    transcript: () => Promise.resolve([]),
    sent: () => Promise.resolve(true),
  };
  return { opener, starts };
}

async function run(args: string[], { root, env = {}, openers, home, scratch }: { root: string; env?: Record<string, string>; openers?: (kind: OpenerKind) => Opener | null; home?: string; scratch?: string }) {
  const s = io();
  const kinds: OpenerKind[] = [];
  const factory = openers === undefined ? undefined : (kind: OpenerKind) => (kinds.push(kind), openers(kind));
  const code = await main(['session', ...args], { cwd: root, ...s, env, openers: factory, home: home ?? mkdtempSync(join(tmpdir(), 'omni-home-')), scratch, sleep: () => Promise.resolve(), script: '/lead/omni.mjs' });
  return { code, out: s.out(), kinds };
}

describe('omni session wave', () => {
  it('AC-3: opens one sub-session per repository with slices in the wave, inside its checkout, and writes the wave result', async () => {
    const root = planRepo({ kitIn: ['web'] });
    const scratch = mkdtempSync(join(tmpdir(), 'omni-scratch-'));
    const fake = writingOpener(scratch);
    const { code, out } = await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, env: { TMUX: '/tmp/tmux,1,0' }, openers: () => fake.opener, scratch });
    const file = join(waveResultDir('omni-loop-36' as never, 1, scratch), 'wave.json');
    expect(out).toBe(
      [
        'wave 1 · acme/api: sub-session opened in tmux',
        'wave 1 · acme/web: sub-session opened in tmux',
        'acme/api: s1 merged',
        'acme/api: done',
        'acme/web: s2 merged',
        'acme/web: done',
        'wave 1: 2 merged, 0 left open, 0 failed',
        `wave result: ${file}`,
        '',
      ].join('\n'),
    );
    expect(code).toBe(0);
    const targets = join(root, '.claude/worktrees/targets');
    expect(fake.starts.map(({ repo, slices, cap }) => ({ repo, slices, cap }))).toEqual([
      { repo: 'acme/api', slices: ['s1'], cap: 2 },
      { repo: 'acme/web', slices: ['s2'], cap: 1 },
    ]);
    expect(fake.starts.map((start) => start.folder.endsWith(join('targets', start.repo === 'acme/api' ? 'api@omni-loop-36' : 'web@omni-loop-36')))).toEqual([true, true]);
    expect(fake.starts.map((start) => start.kit)).toEqual(['/lead/omni.mjs', join(fake.starts[1]?.checkout ?? '', '.omni-loop/bin/omni.mjs')]);
    expect(fake.starts[0]?.checkout.endsWith(join('targets', 'api@omni-loop-36'))).toBe(true);
    expect(existsSync(targets)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ prd: 'omni-loop-36', wave: 1, repos: ['acme/api', 'acme/web'], failed: [] });
  });

  it('AC-10: refuses a target whose checkout is not there, and opens the others', async () => {
    const root = planRepo({ checkouts: ['api'] });
    const scratch = mkdtempSync(join(tmpdir(), 'omni-scratch-'));
    const fake = writingOpener(scratch);
    const { code, out } = await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, openers: () => fake.opener, scratch });
    expect(code).toBe(0);
    expect(fake.starts.map((start) => start.repo)).toEqual(['acme/api']);
    expect(out).toMatch(/^acme\/web: not opened: \S+\/\.claude\/worktrees\/targets\/web@omni-loop-36 does not exist$/m);
    expect(out).toContain('wave 1: 1 merged, 0 left open, 1 failed');
  });

  it('bug #3465: on a runner, opens each sub-session in the clone /omni:ultra-yolo made for the job, targets/job-<id>/<name>', async () => {
    const root = planRepo({ checkouts: [] });
    for (const name of ['api', 'web']) mkdirSync(join(root, '.claude/worktrees/targets/job-4821', name), { recursive: true });
    const scratch = mkdtempSync(join(tmpdir(), 'omni-scratch-'));
    const fake = writingOpener(scratch, 'runner');
    const { code, out } = await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, env: { OMNI_JOB: '4821' }, openers: () => fake.opener, scratch });
    expect(out).not.toContain('not opened');
    expect(code).toBe(0);
    expect(fake.starts.map((start) => start.checkout)).toEqual([
      join(root, '.claude/worktrees/targets/job-4821/api'),
      join(root, '.claude/worktrees/targets/job-4821/web'),
    ]);
  });

  it('picks the opener from where it runs, and the person’s own setting wins', async () => {
    const root = planRepo();
    const scratch = mkdtempSync(join(tmpdir(), 'omni-scratch-'));
    const home = mkdtempSync(join(tmpdir(), 'omni-home-'));
    const fake = writingOpener(scratch);
    expect((await run(['wave', 'omni-loop-36', '--wave', '2', '--plan', 'plan.md'], { root, env: { TERM_PROGRAM: 'WarpTerminal' }, openers: () => fake.opener, scratch, home })).kinds).toEqual(['warp']);
    expect((await run(['wave', 'omni-loop-36', '--wave', '2', '--plan', 'plan.md'], { root, env: { OMNI_JOB: 'job-7' }, openers: () => fake.opener, scratch, home })).kinds).toEqual(['runner']);
    await run(['opener', 't3'], { root, home });
    expect((await run(['wave', 'omni-loop-36', '--wave', '2', '--plan', 'plan.md'], { root, env: { OMNI_JOB: 'job-7' }, openers: () => fake.opener, scratch, home })).kinds).toEqual(['t3']);
  });

  it('says so in one line, exit 1, when the kit has no opener of that kind, the wave has no slices, or there is no plan', async () => {
    const root = planRepo();
    expect(await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, openers: () => null })).toMatchObject({ code: 1, out: 'wave 1: no headless opener in this kit yet; build the wave with /omni:ultra-wave\n' });
    expect(await run(['wave', 'omni-loop-36', '--wave', '3', '--plan', 'plan.md'], { root, openers: () => null })).toMatchObject({ code: 1, out: 'wave 3: no repository has slices in it\n' });
    expect(await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'nope.md'], { root })).toMatchObject({ code: 1, out: `wave 1: no plan at ${join(root, 'nope.md')}\n` });
  });

  it("the kit's own openers: none for a runner job with no Omni page, nor for T3 with no T3 account (PRD omni-loop-36 s7)", async () => {
    const root = planRepo();
    const home = mkdtempSync(join(tmpdir(), 'omni-home-'));
    expect(await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, env: { OMNI_JOB: 'job-7' }, home })).toMatchObject({ code: 1, out: 'wave 1: no runner opener in this kit yet; build the wave with /omni:ultra-wave\n' });
    expect((await run(['opener', 't3'], { root, home })).code).toBe(0);
    expect(await run(['wave', 'omni-loop-36', '--wave', '1', '--plan', 'plan.md'], { root, home })).toMatchObject({ code: 1, out: 'wave 1: no t3 opener in this kit yet; build the wave with /omni:ultra-wave\n' });
  });

  it('refuses a missing or malformed wave, and a missing PRD', async () => {
    const root = planRepo();
    expect((await run(['wave', 'omni-loop-36'], { root })).code).toBe(2);
    expect((await run(['wave', 'omni-loop-36', '--wave', 'two'], { root })).code).toBe(2);
    expect((await run(['wave', '--wave', '1'], { root })).code).toBe(2);
  });
});

describe('omni session opener', () => {
  it('prints the opener picked from where it runs, keeps one as the person’s own, and forgets it', async () => {
    const root = planRepo();
    const home = mkdtempSync(join(tmpdir(), 'omni-home-'));
    expect(await run(['opener'], { root, home, env: { TERM_PROGRAM: 'WarpTerminal' } })).toMatchObject({ code: 0, out: 'opener: warp (from where this runs)\n' });
    expect(await run(['opener', 'TMUX'], { root, home, env: { TERM_PROGRAM: 'WarpTerminal' } })).toMatchObject({ code: 0, out: 'opener: tmux (your setting, on this machine)\n' });
    expect(await run(['opener'], { root, home })).toMatchObject({ out: 'opener: tmux (your setting, on this machine)\n' });
    expect(await run(['opener', '--clear'], { root, home })).toMatchObject({ code: 0, out: 'opener: headless (from where this runs)\n' });
    expect(await run(['opener', '--clear'], { root, home })).toMatchObject({ out: 'no opener of yours was set\nopener: headless (from where this runs)\n' });
  });

  it('refuses an opener it does not know, and the runner, which only a runner job is', async () => {
    const root = planRepo();
    expect((await run(['opener', 'iterm'], { root })).code).toBe(2);
    expect((await run(['opener', 'runner'], { root })).code).toBe(2);
    expect((await run(['opener', 'tmux', 'warp'], { root })).code).toBe(2);
  });
});

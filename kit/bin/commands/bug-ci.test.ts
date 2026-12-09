import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readEnv } from '../../lib/env/read.ts';
import { ci } from './bug-ci.ts';

// `omni bug ci` on logs each runner of the table writes (PRD 3606): every repository, symbol and log
// line below is fictional. gh is faked and answers reads of runs only; git finds no commit, so the shas
// are taken as given.

const RED_SHA = 'aaaaaaa1111';
const FIX_SHA = 'bbbbbbb2222';
const RUN = 'https://github.com/acme/widgets/actions/runs/1/job/10';
const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** `lines` as `gh run view --log` prints them: job, step and timestamp before each. */
const ghLog = (lines: readonly string[]): string => lines.map((line, index) => `unit\tRun tests\t2026-11-02T10:00:${String(index % 60).padStart(2, '0')}.000Z ${line}\n`).join('');

/** A fake gh: one run per commit, one job `unit` in each, failed on the reproduction (unless `redConclusion` says otherwise) and passed on the fix. */
function fakeGh(redLog: string, greenLog: string, redConclusion = 'failure') {
  const jobs = (id: number, conclusion: string) => ({ jobs: [{ databaseId: id, name: 'unit', status: 'completed', conclusion, url: `https://github.com/acme/widgets/actions/runs/1/job/${String(id)}` }] });
  return ((file: string, args: readonly string[]) => {
    if (file !== 'gh') throw new Error(`${file} is not run here`);
    if (args[0] !== 'run') throw new Error(`gh ${args.join(' ')} is not a read of runs`);
    if (args[1] === 'list') return JSON.stringify([{ databaseId: args.includes(RED_SHA) ? 1 : 2, conclusion: null }]);
    if (args[2] === '--job') return args[3] === '10' ? redLog : greenLog;
    return JSON.stringify(args[2] === '1' ? jobs(10, redConclusion) : jobs(20, 'success'));
  }) as never;
}

async function run(test: string, redLog: string, greenLog = '', redConclusion = 'failure') {
  const root = mkdtempSync(join(tmpdir(), 'omni-bug-ci-'));
  roots.push(root);
  const out: string[] = [];
  const err: string[] = [];
  const dir = join(root, 'proof');
  const code = await ci(['12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', test, '--out', dir], {
    cwd: root,
    stdout: { write: (text: string) => out.push(text) },
    stderr: { write: (text: string) => err.push(text) },
    exec: fakeGh(redLog, greenLog, redConclusion),
    env: {},
    vars: readEnv({}),
  });
  return { code, dir, stdout: out.join('').trim(), stderr: err.join('').trim() };
}

const red = (dir: string): string => readFileSync(join(dir, 'red.txt'), 'utf8');

describe('omni bug ci — a red read through the runner that wrote it (PRD 3606)', () => {
  it('AC-8: refuses a red that is a failed import, the test file never loading, and writes no red.txt', async () => {
    const log = ghLog([
      ' RUN  v4.1.2 /home/runner/work/widgets/widgets',
      '',
      ' ❯ src/save.test.ts (0 test)',
      '',
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      '',
      ' FAIL  src/save.test.ts [ src/save.test.ts ]',
      'Error: STORE_URL is not set',
      ' ❯ src/store.ts:3:9',
      ' ❯ src/save.test.ts:2:1',
      '',
      '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯',
      '',
      ' Test Files  1 failed (1)',
      '      Tests  no tests',
    ]);
    const { code, dir, stdout, stderr } = await run('saves once', log);
    expect(code).toBe(1);
    expect(stderr).toBe('the named test failed before its assertion on aaaaaaa: suite did not load');
    expect(stdout).toBe('');
    expect(existsSync(join(dir, 'red.txt'))).toBe(false);
  });

  it('AC-9: accepts a red on the named test\'s assertion written by Vitest, and writes red.txt with the masked excerpt', async () => {
    const secret = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_');
    const log = ghLog([
      ' RUN  v4.1.2 /home/runner/work/widgets/widgets',
      '',
      'stdout | src/save.test.ts > saves once',
      `store called with token ${secret}`,
      '',
      ' ❯ src/save.test.ts (1 test | 1 failed) 4ms',
      '     × saves once 3ms',
      '',
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
      '',
      ' FAIL  src/save.test.ts > saves once',
      'AssertionError: expected 2 to be 1 // Object.is equality',
      ' ❯ src/save.test.ts:9:22',
      "      8|   it('saves once', async () => {",
      '      9|     expect(rows.length).toBe(1);',
      '       |                      ^',
      '',
      ' Test Files  1 failed (1)',
    ]);
    const green = ghLog([' ✓ src/save.test.ts (1 test) 2ms', '     ✓ saves once 1ms', ' Test Files  1 passed (1)']);
    const { code, dir, stdout, stderr } = await run('saves once', log, green);
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout).toBe(dir);
    const text = red(dir);
    expect(text.startsWith('#34 · aaaaaaa · job unit\n')).toBe(true);
    expect(text).toContain('store called with token [masked]');
    expect(text).not.toContain(secret);
    expect(text).toContain(' FAIL  src/save.test.ts > saves once\nAssertionError: expected 2 to be 1');
    expect(text.endsWith(`Run: ${RUN}\n`)).toBe(true);
  });

  it('AC-9: accepts a red on the named test\'s assertion written by PHPUnit, and writes red.txt with the excerpt', async () => {
    const log = ghLog([
      'PHPUnit 11.5.3 by Sebastian Bergmann and contributors.',
      '',
      'F                                                                   1 / 1 (100%)',
      '',
      'There was 1 failure:',
      '',
      '1) Tests\\Unit\\SaveTest::testSavesOnce',
      'Failed asserting that 2 is identical to 1.',
      '',
      '/home/runner/work/shop/shop/tests/Unit/SaveTest.php:17',
      '',
      'FAILURES!',
      'Tests: 1, Assertions: 1, Failures: 1.',
    ]);
    const { code, dir, stderr } = await run('testSavesOnce', log, ghLog(['OK (1 test, 1 assertion)']));
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(red(dir)).toContain('1) Tests\\Unit\\SaveTest::testSavesOnce\nFailed asserting that 2 is identical to 1.');
    expect(red(dir).endsWith(`Run: ${RUN}\n`)).toBe(true);
  });

  it('AC-9: accepts a red on the named test\'s assertion written by Pest, and writes red.txt with the excerpt', async () => {
    const log = ghLog([
      '   FAIL  Tests\\Unit\\SaveTest',
      '  ⨯ it saves once                                                       0.02s',
      '  ────────────────────────────────────────────────────────────────────────────',
      '   FAILED  Tests\\Unit\\SaveTest > it saves once',
      '  Failed asserting that 2 is identical to 1.',
      '',
      '  at tests/Unit/SaveTest.php:9',
      "      8▕ it('saves once', function () {",
      '  ➜   9▕     expect(count($rows))->toBe(1);',
      '     10▕ });',
      '',
      '  Tests:    1 failed (1 assertions)',
      '  Duration: 0.18s',
    ]);
    const { code, dir, stderr } = await run('saves once', log, ghLog(['  ✓ it saves once   0.01s']));
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(red(dir)).toContain('FAILED  Tests\\Unit\\SaveTest > it saves once');
  });

  it('AC-10: says no known test runner reads a failed log that names the test in another runner\'s shape, and writes no red.txt', async () => {
    const log = ghLog(['=== RUN   TestSavesOnce', '    save_test.go:14: got 2 rows, want 1', '--- FAIL: TestSavesOnce (0.00s)', 'FAIL', 'FAIL\tacme/widgets/store\t0.012s']);
    const { code, dir, stdout, stderr } = await run('TestSavesOnce', log);
    expect(code).toBe(1);
    expect(stderr).toBe('no known test runner in the failed log of unit');
    expect(stdout).toBe('');
    expect(existsSync(join(dir, 'red.txt'))).toBe(false);
  });
});

describe('omni bug ci — a reproduction commit where every check passed (PRD 3606)', () => {
  it('AC-12: says the named test did not run when the logs list the tests that passed and it is not among them, and writes no red.txt', async () => {
    const log = ghLog(['RUN  v2.1.0 /work', ' ✓ src/save.test.ts > saves twice 3ms', ' ✓ src/save.test.ts > saves on retry 2ms', ' Test Files  1 passed (1)']);
    const { code, dir, stdout, stderr } = await run('saves once', log, '', 'success');
    expect(code).toBe(1);
    expect(stderr).toBe('the named test did not run on aaaaaaa');
    expect(stdout).toBe('');
    expect(existsSync(join(dir, 'red.txt'))).toBe(false);
  });
});

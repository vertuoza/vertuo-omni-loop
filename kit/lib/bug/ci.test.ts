import { describe, expect, it } from 'vitest';
import { PrNumberSchema } from '../ids.ts';
import { logNames, finished, proveCi, proveRed, waitingLine } from './ci.ts';
import type { CiJob, CiSide } from './ci.ts';

const TEST = 'saves once';
const RED_SHA = '1111111aaaa';
const GREEN_SHA = '2222222bbbb';
/** Vitest's header of the named test's failure: the line a runner-shaped log reports it on. */
const HEADER = `FAIL  src/save.test.ts > ${TEST}`;

const job = (over: Partial<CiJob> = {}): CiJob => ({
  name: 'stories',
  status: 'completed',
  conclusion: 'success',
  url: 'https://github.com/acme/widgets/actions/runs/7/job/70',
  log: '',
  ...over,
});
const red = (over: Partial<CiJob> = {}): CiJob =>
  job({ conclusion: 'failure', log: `stories\tRun tests\t2026-11-02T10:00:00.000Z ${HEADER}\nstories\tRun tests\t2026-11-02T10:00:01.000Z AssertionError: expected 2 to be 1\n`, ...over });
const green = (over: Partial<CiJob> = {}): CiJob => job({ log: `✓ ${TEST}\n`, ...over });
/** A Vitest log of a passing job that lists `title` among its passed tests. */
const PASSED_LOG = (title: string): string => `RUN  v2.1.0 /home/runner/work/widgets\n ✓ src/save.test.ts > ${title} 2ms\n Test Files  1 passed (1)\n`;
const UNLISTED = 'every check passed on 1111111: the logs do not list the tests that passed';
const side = (sha: string, ...jobs: CiJob[]): CiSide => ({ sha, jobs });
const prove = (reproduction: CiSide, fix: CiSide) => proveCi({ pr: PrNumberSchema.parse(34), test: TEST, reproduction, fix });

describe('proveCi — level B (PRD 2578)', () => {
  it('proves the red and the green when a check failed naming the test, then passed on the fix commit', () => {
    const proof = prove(side(RED_SHA, red()), side(GREEN_SHA, green()));
    expect(proof).toEqual({
      ok: true,
      red: '#34 · 1111111 · job stories\nFAIL  src/save.test.ts > saves once\nAssertionError: expected 2 to be 1\nRun: https://github.com/acme/widgets/actions/runs/7/job/70\n',
      green: '#34 · 2222222 · job stories\n✓ saves once\nRun: https://github.com/acme/widgets/actions/runs/7/job/70\n',
    });
  });

  it('takes the lines around the test: five before, fourteen after', () => {
    const lines = Array.from({ length: 40 }, (_, index) => (index === 20 ? HEADER : `line ${index}`));
    const proof = prove(side(RED_SHA, red({ log: lines.join('\n') })), side(GREEN_SHA, green()));
    if (!proof.ok) throw new Error(proof.line);
    const shown = proof.red.split('\n').slice(1, -2);
    expect(shown[0]).toBe('line 15');
    expect(shown.at(-1)).toBe('line 34');
    expect(shown).toHaveLength(20);
  });

  it('shows the tail of a green log that does not name the test', () => {
    const lines = Array.from({ length: 30 }, (_, index) => `ok ${index}`);
    const proof = prove(side(RED_SHA, red()), side(GREEN_SHA, green({ log: lines.join('\n') })));
    if (!proof.ok) throw new Error(proof.line);
    const shown = proof.green.split('\n').slice(1, -2);
    expect(shown[0]).toBe('ok 10');
    expect(shown.at(-1)).toBe('ok 29');
  });

  it('masks a secret of the log in both excerpts', () => {
    const secret = ['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_');
    const proof = prove(
      side(RED_SHA, red({ log: `${HEADER}\ntoken ${secret}\n` })),
      side(GREEN_SHA, green({ log: `✓ ${TEST} Authorization: Bearer abc.def-123\n` })),
    );
    if (!proof.ok) throw new Error(proof.line);
    expect(proof.red).toContain('token [masked]');
    expect(proof.red).not.toContain('ghp_');
    expect(proof.green).toContain('Bearer [masked]');
    expect(proof.green).not.toContain('abc.def-123');
  });

  it('names a skipped job', () => {
    expect(prove(side(RED_SHA, job({ conclusion: 'skipped' })), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'job stories skipped' });
  });

  it('names a skipped job even when another check failed without naming the test', () => {
    const lint = red({ name: 'lint', log: 'eslint: 3 problems' });
    expect(prove(side(RED_SHA, lint, job({ conclusion: 'skipped' })), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'job stories skipped' });
  });

  it('says the reproduction run was cancelled, never that every check passed', () => {
    expect(prove(side(RED_SHA, job({ conclusion: 'cancelled' }), green({ name: 'lint' })), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the reproduction run was cancelled' });
  });

  it('says the reproduction run was cancelled when the checks that finished failed without naming the test', () => {
    const lint = red({ name: 'lint', log: 'eslint: 3 problems' });
    expect(prove(side(RED_SHA, lint, job({ conclusion: 'cancelled' })), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the reproduction run was cancelled' });
  });

  it('says the reproduction run was cancelled, never that a job the CI skips on every pull request skipped (#3579)', () => {
    const deploy = job({ name: 'deploy', conclusion: 'skipped' });
    const reproduction = side(RED_SHA, deploy, job({ conclusion: 'cancelled' }));
    expect(prove(reproduction, side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the reproduction run was cancelled' });
    expect(proveRed({ pr: PrNumberSchema.parse(34), test: TEST, reproduction })).toEqual({ ok: false, line: 'the reproduction run was cancelled' });
  });

  it('proves the red from a failed PHPUnit job naming the class, beside a run the next push cancelled', () => {
    const at = (line: string) => `PHP 7.4 / lint and phpunit\tUNKNOWN STEP\t2026-12-09T15:56:50.4377643Z ${line}`;
    const log = [
      'PHPUnit 9.6.21 by Sebastian Bergmann and contributors.',
      'There were 2 failures:',
      '1) PhotoNoteTest::testKeepsTheLetters with data set #0 (\'add_note\')',
      'Failed asserting that two strings are identical.',
      '2) PhotoNoteTest::testKeepsTheLetters with data set #1 (\'copy_note\')',
      'Failed asserting that two strings are identical.',
      'FAILURES!',
      'Tests: 1219, Assertions: 6369, Failures: 2.',
    ].map(at).join('\n');
    const phpunit = job({ name: 'PHP 7.4 / lint and phpunit', conclusion: 'failure', log });
    const merge = job({ name: 'All checks are successful', conclusion: 'cancelled' });
    const proof = proveRed({ pr: PrNumberSchema.parse(34), test: 'PhotoNoteTest', reproduction: side(RED_SHA, phpunit, merge) });
    expect(proof.ok).toBe(true);
  });

  it('proves a vitest red as `gh run view --log` prints it: escapes as ^[ text, a project label before the file (#3636)', () => {
    const at = (line: string) => `unit-tests\tUNKNOWN STEP\t2026-12-09T16:04:32.9902704Z ${line}`;
    const log = [
      '^[[1m^[[30m^[[46m RUN ^[[49m^[[39m^[[22m ^[[36mv5.1.2 ^[[39m^[[90m/home/runner/work/widgets/widgets^[[39m',
      '^[[31m⎯⎯⎯⎯⎯⎯⎯^[[39m^[[1m^[[41m Failed Tests 1 ^[[49m^[[22m^[[31m⎯⎯⎯⎯⎯⎯⎯^[[39m',
      '',
      `^[[41m^[[1m FAIL ^[[22m^[[49m ^[[30m^[[42m unit ^[[49m^[[39m src/save.test.tsx^[[2m > ^[[22m${TEST}`,
      '^[[31m^[[1mAssertionError^[[22m: expected 2 to be 1^[[39m',
      '',
      '^[[36m ^[[2m❯^[[22m src/save.test.tsx:^[[2m7:24^[[22m^[[39m',
      '    ^[[90m  7|^[[39m   expect(save()).toBe(1)',
      '    ^[[90m   |^[[39m                  ^[[31m^^[[39m',
      '',
      '^[[2m Test Files ^[[22m ^[[1m^[[31m1 failed^[[39m^[[22m^[[2m | ^[[22m^[[1m^[[32m23 passed^[[39m^[[22m^[[90m (24)^[[39m',
      '^[[2m      Tests ^[[22m ^[[1m^[[31m1 failed^[[39m^[[22m^[[2m | ^[[22m^[[1m^[[32m414 passed^[[39m^[[22m^[[90m (415)^[[39m',
    ]
      .map(at)
      .join('\n');
    const passed = ['^[[2m Test Files ^[[22m ^[[1m^[[32m24 passed^[[39m^[[22m^[[90m (24)^[[39m', '^[[2m      Tests ^[[22m ^[[1m^[[32m415 passed^[[39m^[[22m^[[90m (415)^[[39m'].map(at).join('\n');
    const proof = prove(side(RED_SHA, red({ name: 'unit-tests', log })), side(GREEN_SHA, green({ name: 'unit-tests', log: passed })));
    expect(proof.ok ? 'proven' : proof.line).toBe('proven');
    if (!proof.ok) throw new Error(proof.line);
    expect(proof.red).toContain(`\n FAIL   unit  src/save.test.tsx > ${TEST}\nAssertionError: expected 2 to be 1\n`);
    expect(proof.green).toContain('\n Test Files  24 passed (24)\n      Tests  415 passed (415)\n');
    expect(`${proof.red}${proof.green}`).not.toContain('^[');
  });

  it('still proves the red when a failed check names the test beside a cancelled one', () => {
    expect(prove(side(RED_SHA, red(), job({ name: 'lint', conclusion: 'cancelled' })), side(GREEN_SHA, green())).ok).toBe(true);
  });

  it('says no failed log names the test', () => {
    expect(prove(side(RED_SHA, red({ log: 'something else failed' })), side(GREEN_SHA, green()))).toEqual({ ok: false, line: `no failed log names ${TEST}` });
  });

  it('refuses a failed job whose runner reports the named test failed before its assertion, naming the class', () => {
    const load = red({ log: ['⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯', ' FAIL  src/save.test.ts [ src/save.test.ts ]', 'Error: STORE_URL is not set', '', ' Test Files  1 failed (1)'].join('\n') });
    expect(prove(side(RED_SHA, load), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the named test failed before its assertion on 1111111: suite did not load' });
    const missing = red({ log: `${HEADER}\nTypeError: saveOnce is not a function\n` });
    expect(proveRed({ pr: PrNumberSchema.parse(34), test: TEST, reproduction: side(RED_SHA, missing) })).toEqual({
      ok: false,
      line: 'the named test failed before its assertion on 1111111: missing symbol',
    });
  });

  it('says no known test runner reads a failed log that names the test in a shape of its own', () => {
    const other = red({ name: 'unit', log: `--- FAIL: ${TEST} (0.00s)\n    save_test.go:14: got 2, want 1\n` });
    expect(prove(side(RED_SHA, other), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'no known test runner in the failed log of unit' });
  });

  it('takes the red of one job over a failure before the assertion in another, and that failure over a log no runner reads', () => {
    const before = red({ name: 'unit', log: `${HEADER}\nTypeError: saveOnce is not a function\n` });
    const other = red({ name: 'e2e', log: `--- FAIL: ${TEST} (0.00s)\n` });
    const proof = prove(side(RED_SHA, other, before, red()), side(GREEN_SHA, green()));
    expect(proof.ok && proof.red.startsWith('#34 · 1111111 · job stories\n')).toBe(true);
    expect(prove(side(RED_SHA, other, before), side(GREEN_SHA, green()))).toEqual({
      ok: false,
      line: 'the named test failed before its assertion on 1111111: missing symbol',
    });
  });

  it('says every check passed and the logs list no tests, when no runner lists the passing tests', () => {
    expect(prove(side(RED_SHA, green()), side(GREEN_SHA, green()))).toEqual({ ok: false, line: UNLISTED });
  });

  it('says the named test passed on the reproduction commit when a passed job lists it as passed (PRD 3606)', () => {
    const listed = job({ log: PASSED_LOG(TEST) });
    expect(prove(side(RED_SHA, job({ name: 'lint' }), listed), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the named test passed on 1111111' });
  });

  it('says the named test did not run when the logs list tests and it is not among them', () => {
    const other = job({ log: PASSED_LOG('saves twice') });
    expect(prove(side(RED_SHA, job({ name: 'lint' }), other), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the named test did not run on 1111111' });
  });

  it('says the test passed when one job lists it, whatever the others show', () => {
    const lines = [job({ name: 'lint' }), job({ name: 'a', log: PASSED_LOG('saves twice') }), job({ name: 'b', log: PASSED_LOG(TEST) })];
    expect(prove(side(RED_SHA, ...lines), side(GREEN_SHA, green()))).toEqual({ ok: false, line: 'the named test passed on 1111111' });
  });

  it('never reads a passed job as the green of a commit with a failed one', () => {
    expect(prove(side(RED_SHA, job({ log: PASSED_LOG(TEST) }), job({ name: 'lint', conclusion: 'failure' })), side(GREEN_SHA, green()))).toEqual({
      ok: false,
      line: `no failed log names ${TEST}`,
    });
  });

  it('says the same job skipped, failed or did not run on the fix commit', () => {
    const repro = side(RED_SHA, red());
    expect(prove(repro, side(GREEN_SHA, job({ conclusion: 'skipped' })))).toEqual({ ok: false, line: 'job stories skipped' });
    expect(prove(repro, side(GREEN_SHA, red()))).toEqual({ ok: false, line: 'job stories did not pass on 2222222' });
    expect(prove(repro, side(GREEN_SHA, green({ name: 'lint' })))).toEqual({ ok: false, line: 'job stories did not run on 2222222' });
  });

  it('proves with the job of the fix commit that passed, among jobs of the same name', () => {
    const proof = prove(side(RED_SHA, red()), side(GREEN_SHA, job({ conclusion: 'cancelled' }), green()));
    expect(proof.ok).toBe(true);
  });
});

describe('finished and logNames', () => {
  it('is finished only when there is a job and every one completed', () => {
    expect(finished(side(RED_SHA))).toBe(false);
    expect(finished(side(RED_SHA, green(), job({ status: 'in_progress', conclusion: '' })))).toBe(false);
    expect(finished(side(RED_SHA, green(), red()))).toBe(true);
  });

  it('names the failed jobs only', () => {
    expect(logNames(side(RED_SHA, green({ name: 'lint' }), red()))).toEqual(['stories']);
  });

  it('names the passed jobs when none failed, whose logs say whether the test ran', () => {
    expect(logNames(side(RED_SHA, green({ name: 'lint' }), green()))).toEqual(['lint', 'stories']);
  });
});

describe('waitingLine and proveRed — the park (PRD 3480)', () => {
  const running = job({ status: 'in_progress', conclusion: '' });

  it('names the short sha of each side not finished, and nothing when both finished', () => {
    expect(waitingLine([side(RED_SHA, red()), side(GREEN_SHA, green())])).toBeNull();
    expect(waitingLine([side(RED_SHA, red()), side(GREEN_SHA, running)])).toBe('waiting: 2222222');
    expect(waitingLine([side(RED_SHA, running), side(GREEN_SHA)])).toBe('waiting: 1111111 2222222');
  });

  it('proves the red of the reproduction side alone, or says why not', () => {
    const asked = { pr: PrNumberSchema.parse(34), test: TEST };
    expect(proveRed({ ...asked, reproduction: side(RED_SHA, red()) })).toEqual({
      ok: true,
      red: '#34 · 1111111 · job stories\nFAIL  src/save.test.ts > saves once\nAssertionError: expected 2 to be 1\nRun: https://github.com/acme/widgets/actions/runs/7/job/70\n',
    });
    expect(proveRed({ ...asked, reproduction: side(RED_SHA, job({ conclusion: 'skipped' })) })).toEqual({ ok: false, line: 'job stories skipped' });
    expect(proveRed({ ...asked, reproduction: side(RED_SHA, green()) })).toEqual({ ok: false, line: UNLISTED });
    expect(proveRed({ ...asked, reproduction: side(RED_SHA, job({ conclusion: 'cancelled' })) })).toEqual({ ok: false, line: 'the reproduction run was cancelled' });
  });
});

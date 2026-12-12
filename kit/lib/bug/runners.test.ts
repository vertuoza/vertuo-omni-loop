import { describe, expect, it } from 'vitest';
import { readGreen, readRed } from './runners.ts';

// Every log below is fictional: an invented repository, invented symbols, invented lines. Each keeps the
// shape its runner prints in a CI job, colours included where a runner sends them to a CI log.

const read = (log: string, test: string) => readRed(log.split('\n'), test);

describe('Vitest (and Jest) — the entry that reads both', () => {
  const ASSERTION = [
    ' RUN  v4.1.2 /home/runner/work/widgets/widgets',
    '',
    ' ❯ src/basket.test.ts (2 tests | 1 failed) 3ms',
    '     × basket > keeps one line 2ms',
    '     ✓ basket > counts lines 0ms',
    '',
    '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
    '',
    ' FAIL  src/basket.test.ts > basket > keeps one line',
    'AssertionError: expected 2 to be 1 // Object.is equality',
    '',
    '- Expected',
    '+ Received',
    '',
    ' ❯ src/basket.test.ts:7:24',
    "      5| describe('basket', () => {",
    "      6|   it('keeps one line', () => {",
    '      7|     expect(add(line, line)).toBe(1);',
    '       |                        ^',
    '      8|   });',
    '',
    '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯',
    '',
    ' Test Files  1 failed (1)',
    '      Tests  1 failed | 1 passed (2)',
  ].join('\n');

  it('accepts the named test failing on an assertion', () => {
    expect(read(ASSERTION, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
    expect(read(ASSERTION, 'basket > keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
    expect(read(ASSERTION, 'src/basket.test.ts > basket > keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
  });

  it('reads a log whose colours CI kept', () => {
    const coloured = ASSERTION.replace(' FAIL ', ' \u001b[31m\u001b[1mFAIL\u001b[22m\u001b[39m ').replace('AssertionError', '\u001b[31mAssertionError');
    expect(read(coloured, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
  });

  it('reads a log as `gh run view --log` prints it, each escape written as the two characters ^[ (#3636)', () => {
    const caret = ASSERTION.replace(' RUN  v4.1.2', '^[[1m^[[30m^[[46m RUN ^[[49m^[[39m^[[22m ^[[36mv4.1.2^[[39m')
      .replace('⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯', '^[[31m⎯⎯⎯⎯⎯⎯⎯^[[39m^[[1m^[[41m Failed Tests 1 ^[[49m^[[22m^[[31m⎯⎯⎯⎯⎯⎯⎯^[[39m')
      .replace(' FAIL  src/basket.test.ts > basket > keeps one line', '^[[41m^[[1m FAIL ^[[22m^[[49m src/basket.test.ts^[[2m > ^[[22mbasket^[[2m > ^[[22mkeeps one line')
      .replace('AssertionError', '^[[31m^[[1mAssertionError^[[22m')
      .replace(' Test Files  1 failed (1)', '^[[2m Test Files ^[[22m ^[[1m^[[31m1 failed^[[39m^[[22m^[[90m (1)^[[39m');
    expect(read(caret, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
  });

  it('names the file and the test of a header carrying a vitest project label, coloured or not (#3636)', () => {
    const labelled = (header: string) => ASSERTION.replace(' FAIL  src/basket.test.ts > basket > keeps one line', header);
    const coloured = labelled('^[[41m^[[1m FAIL ^[[22m^[[49m ^[[30m^[[42m unit ^[[49m^[[39m src/basket.test.ts^[[2m > ^[[22mbasket^[[2m > ^[[22mkeeps one line');
    const plain = labelled(' FAIL  |unit| src/basket.test.ts > basket > keeps one line');
    for (const log of [coloured, plain]) {
      expect(read(log, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
      expect(read(log, 'src/basket.test.ts > basket > keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
      expect(read(log, 'counts lines')).toEqual({ kind: 'none' });
    }
    const load = ['⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯', ' FAIL   unit  src/store.test.ts [ src/store.test.ts ]', "Error: Cannot find module './basket-store'", '', ' Test Files  1 failed (1)'];
    expect(read(load.join('\n'), 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'missing symbol' });
  });

  it('accepts an error thrown while the test body ran', () => {
    const log = [
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/quote.test.ts > quote > keeps the total',
      'RangeError: total below zero',
      ' ❯ src/quote.test.ts:4:11',
      "      2| describe('quote', () => {",
      "      3|   it('keeps the total', () => {",
      "      4|     throw new RangeError('total below zero');",
      '       |           ^',
    ].join('\n');
    expect(read(log, 'keeps the total')).toEqual({ kind: 'red', runner: 'vitest' });
  });

  it('refuses a missing function, in the body or at the import', () => {
    const body = [
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/basket.test.ts > basket > merges two lines',
      'TypeError: mergeLines is not a function',
      ' ❯ src/basket.test.ts:6:12',
    ].join('\n');
    expect(read(body, 'merges two lines')).toEqual({ kind: 'before', runner: 'vitest', class: 'missing symbol' });
    const load = [
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/store.test.ts [ src/store.test.ts ]',
      "Error: Cannot find module './basket-store' imported from /home/runner/work/widgets/widgets/src/store.test.ts",
      ' ❯ src/store.test.ts:2:1',
      '',
      ' Test Files  1 failed (1)',
    ].join('\n');
    expect(read(load, 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'missing symbol' });
  });

  it('refuses a test file that did not load', () => {
    const log = [
      ' ❯ src/store.test.ts (0 test)',
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/store.test.ts [ src/store.test.ts ]',
      'Error: STORE_URL is not set',
      ' ❯ src/store.test.ts:3:7',
      '',
      ' Test Files  1 failed (1)',
    ].join('\n');
    expect(read(log, 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'suite did not load' });
  });

  it('refuses a syntax error', () => {
    const log = [
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/note.test.ts [ src/note.test.ts ]',
      'Error: Transform failed with 1 error:',
      '[PARSE_ERROR] Unexpected token',
      '',
      ' Test Files  1 failed (1)',
    ].join('\n');
    expect(read(log, 'parses the note')).toEqual({ kind: 'before', runner: 'vitest', class: 'fatal error' });
  });

  it('refuses a failure a beforeEach threw, which Vitest reports on the test', () => {
    const log = [
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/invoice.test.ts > invoice > rounds the tax',
      'Error: database unreachable',
      ' ❯ src/invoice.test.ts:4:11',
      "      2| describe('invoice', () => {",
      '      3|   beforeEach(() => {',
      "      4|     throw new Error('database unreachable');",
      '       |           ^',
      '      5|   });',
      "      6|   it('rounds the tax', () => {",
    ].join('\n');
    expect(read(log, 'rounds the tax')).toEqual({ kind: 'before', runner: 'vitest', class: 'setup failed' });
  });

  it('refuses a failure a beforeAll threw, which Vitest reports on the suite', () => {
    const log = [
      ' ❯ src/ledger.test.ts (1 test | 1 skipped) 2ms',
      '     ↓ sums the rows',
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/ledger.test.ts > ledger',
      'Error: seed refused',
      ' ❯ src/ledger.test.ts:4:11',
      '',
      ' Test Files  1 failed (1)',
    ].join('\n');
    expect(read(log, 'sums the rows')).toEqual({ kind: 'before', runner: 'vitest', class: 'setup failed' });
  });

  it('reads the named test only: a failure of another test, or another file that did not load beside it passing, is none of its', () => {
    expect(read(ASSERTION, 'counts lines')).toEqual({ kind: 'none' });
    const other = [
      ' ✓ src/basket.test.ts (1 test) 2ms',
      '     ✓ keeps one line 1ms',
      '⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/store.test.ts [ src/store.test.ts ]',
      'Error: STORE_URL is not set',
      '',
      ' Test Files  1 failed | 1 passed (2)',
    ].join('\n');
    expect(read(other, 'keeps one line')).toEqual({ kind: 'none' });
  });

  it('accepts the red when one data row fails on its assertion beside another that is a missing symbol', () => {
    const log = [
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/basket.test.ts > basket > keeps one line',
      'TypeError: addTwice is not a function',
      '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯',
      ' FAIL  src/basket.test.ts > basket > keeps one line',
      'AssertionError: expected 2 to be 1',
      '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯',
    ].join('\n');
    expect(read(log, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
  });

  describe("Jest's report, read by the same entry", () => {
    it('accepts the named test failing on an expectation', () => {
      const log = [
        'FAIL src/basket.test.js',
        '  basket',
        '    ✕ keeps one line (5 ms)',
        '    ✓ counts lines (1 ms)',
        '',
        '  ● basket › keeps one line',
        '',
        '    expect(received).toBe(expected) // Object.is equality',
        '',
        '    Expected: 1',
        '    Received: 2',
        '',
        "       9 |   it('keeps one line', () => {",
        '    > 10 |     expect(add(line, line)).toBe(1);',
        '         |                             ^',
        '      11 |   });',
        '',
        '      at Object.toBe (src/basket.test.js:10:29)',
        '',
        'Test Suites: 1 failed, 1 total',
        'Tests:       1 failed, 1 passed, 2 total',
      ].join('\n');
      expect(read(log, 'keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
      expect(read(log, 'basket > keeps one line')).toEqual({ kind: 'red', runner: 'vitest' });
      expect(read(log, 'counts lines')).toEqual({ kind: 'none' });
    });

    it('refuses a suite that failed to run, by its cause', () => {
      const suite = (cause: string) =>
        ['FAIL src/store.test.js', '  ● Test suite failed to run', '', `    ${cause}`, '', 'Test Suites: 1 failed, 1 total'].join('\n');
      expect(read(suite("Cannot find module './basket-store' from 'src/store.test.js'"), 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'missing symbol' });
      expect(read(suite('SyntaxError: Unexpected token (3:12)'), 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'fatal error' });
      expect(read(suite('Error: STORE_URL is not set'), 'writes one row')).toEqual({ kind: 'before', runner: 'vitest', class: 'suite did not load' });
    });

    it('refuses a failure a beforeEach threw', () => {
      const log = [
        '  ● invoice › rounds the tax',
        '',
        '    database unreachable',
        '',
        '       3 |   beforeEach(() => {',
        "    >  4 |     throw new Error('database unreachable');",
        '         |           ^',
        '       5 |   });',
        '',
        'Test Suites: 1 failed, 1 total',
      ].join('\n');
      expect(read(log, 'rounds the tax')).toEqual({ kind: 'before', runner: 'vitest', class: 'setup failed' });
    });

    it('accepts a TypeError the production code threw while the body ran', () => {
      const log = [
        '  ● quote › keeps the total',
        '',
        "    TypeError: Cannot read properties of undefined (reading 'lines')",
        '',
        '      at total (src/quote.js:12:20)',
        '',
        'Test Suites: 1 failed, 1 total',
      ].join('\n');
      expect(read(log, 'keeps the total')).toEqual({ kind: 'red', runner: 'vitest' });
    });
  });
});

describe('PHPUnit', () => {
  const report = (section: string, title: string, message: string) =>
    [
      'PHPUnit 11.5.3 by Sebastian Bergmann and contributors.',
      '',
      'Runtime:       PHP 8.3.14',
      'Configuration: /home/runner/work/shop/shop/phpunit.xml',
      '',
      '.F                                                                  2 / 2 (100%)',
      '',
      'Time: 00:00.052, Memory: 10.00 MB',
      '',
      `There was 1 ${section}:`,
      '',
      `1) ${title}`,
      message,
      '',
      '/home/runner/work/shop/shop/tests/Unit/BasketTest.php:14',
      '',
      section === 'failure' ? 'FAILURES!' : 'ERRORS!',
      `Tests: 2, Assertions: 2, ${section === 'failure' ? 'Failures' : 'Errors'}: 1.`,
    ].join('\n');

  it('accepts the named test failing on an assertion, by its method, its class or with a data set', () => {
    const log = report('failure', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'Failed asserting that 2 is identical to 1.');
    expect(read(log, 'testKeepsOneLine')).toEqual({ kind: 'red', runner: 'phpunit' });
    expect(read(log, 'BasketTest::testKeepsOneLine')).toEqual({ kind: 'red', runner: 'phpunit' });
    expect(read(log, 'Tests\\Unit\\BasketTest::testKeepsOneLine')).toEqual({ kind: 'red', runner: 'phpunit' });
    const rows = report('failure', 'Tests\\Unit\\BasketTest::testKeepsOneLine with data set #0 (2, 1)', 'Failed asserting that 2 is identical to 1.');
    expect(read(rows, 'testKeepsOneLine')).toEqual({ kind: 'red', runner: 'phpunit' });
    expect(read(log, 'testCountsLines')).toEqual({ kind: 'none' });
  });

  it('accepts an exception thrown while the body ran', () => {
    expect(read(report('error', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'RuntimeException: basket total below zero'), 'testKeepsOneLine')).toEqual({ kind: 'red', runner: 'phpunit' });
  });

  it('refuses a class, a method or a function not found', () => {
    for (const message of ['Error: Class "App\\Basket\\Store" not found', 'Error: Call to undefined method App\\Basket\\Basket::mergeLines()', 'Error: Call to undefined function App\\Basket\\merge_lines()']) {
      expect(read(report('error', 'Tests\\Unit\\BasketTest::testKeepsOneLine', message), 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'missing symbol' });
    }
  });

  it('refuses a parse error, and a fatal error that ended the run', () => {
    expect(read(report('error', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'ParseError: syntax error, unexpected token ";"'), 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'fatal error' });
    const died = ['PHPUnit 11.5.3 by Sebastian Bergmann and contributors.', '', 'PHP Fatal error:  Allowed memory size of 134217728 bytes exhausted in /home/runner/work/shop/shop/src/Basket.php on line 40'].join('\n');
    expect(read(died, 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'fatal error' });
    const missing = ['PHPUnit 11.5.3 by Sebastian Bergmann and contributors.', '', 'PHP Fatal error:  Uncaught Error: Class "App\\Basket\\Store" not found in /home/runner/work/shop/shop/tests/Unit/BasketTest.php:12'].join('\n');
    expect(read(missing, 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'missing symbol' });
  });

  it('refuses a failure of setUpBeforeClass, or of the class as a whole', () => {
    expect(read(report('error', 'Tests\\Unit\\BasketTest::setUpBeforeClass', 'RuntimeException: database unreachable'), 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'setup failed' });
    expect(read(report('error', 'Tests\\Unit\\BasketTest', 'RuntimeException: database unreachable'), 'testKeepsOneLine')).toEqual({ kind: 'before', runner: 'phpunit', class: 'setup failed' });
  });

  it('accepts the named test as the class holding the failed method, each data row its own block', () => {
    const rows = report('failure', 'PhotoNoteTest::testKeepsTheLetters with data set #0 (\'add_note\')', 'Failed asserting that two strings are identical.');
    expect(read(rows, 'PhotoNoteTest')).toEqual({ kind: 'red', runner: 'phpunit' });
    expect(read(report('failure', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'Failed asserting that 2 is identical to 1.'), 'BasketTest')).toEqual({ kind: 'red', runner: 'phpunit' });
    expect(read(report('failure', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'Failed asserting that 2 is identical to 1.'), 'QuoteTest')).toEqual({ kind: 'none' });
  });

  it('reads no block of a section that is not an error or a failure', () => {
    const risky = report('risky test', 'Tests\\Unit\\BasketTest::testKeepsOneLine', 'This test did not perform any assertions');
    expect(read(risky, 'testKeepsOneLine')).toEqual({ kind: 'none' });
  });
});

describe('Pest', () => {
  const report = (header: string, message: string, frame: readonly string[] = []) =>
    [
      '   FAIL  Tests\\Unit\\BasketTest',
      '  ✓ it counts lines                                                     0.01s',
      '  ⨯ it keeps one line                                                   0.02s',
      '  ────────────────────────────────────────────────────────────────────────────',
      `   FAILED  ${header}`,
      `  ${message}`,
      '',
      '  at tests/Unit/BasketTest.php:12',
      ...frame,
      '',
      '  1   tests/Unit/BasketTest.php:12',
      '',
      '',
      '  Tests:    1 failed, 1 passed (2 assertions)',
      '  Duration: 0.21s',
    ].join('\n');
  const TITLE = 'Tests\\Unit\\BasketTest > it keeps one line';

  it('accepts the named test failing on an expectation, named with or without its "it"', () => {
    const log = report(TITLE, 'Failed asserting that 2 is identical to 1.', [
      "     11▕ it('keeps one line', function () {",
      '  ➜  12▕     expect(add($line, $line))->toBe(1);',
      '     13▕ });',
    ]);
    expect(read(log, 'keeps one line')).toEqual({ kind: 'red', runner: 'pest' });
    expect(read(log, 'it keeps one line')).toEqual({ kind: 'red', runner: 'pest' });
    expect(read(log, 'counts lines')).toEqual({ kind: 'none' });
  });

  it('accepts an exception thrown while the body ran, its class at the end of the header', () => {
    expect(read(report(`${TITLE}                     RuntimeException`, 'basket total below zero'), 'keeps one line')).toEqual({ kind: 'red', runner: 'pest' });
  });

  it('refuses a method not found', () => {
    expect(read(report(`${TITLE}                     Error`, 'Call to undefined method App\\Basket\\Basket::mergeLines()'), 'keeps one line')).toEqual({ kind: 'before', runner: 'pest', class: 'missing symbol' });
  });

  it('refuses a failure a beforeEach threw', () => {
    const log = report(`${TITLE}                     RuntimeException`, 'database unreachable', [
      '      7▕ beforeEach(function () {',
      "  ➜   8▕     throw new RuntimeException('database unreachable');",
      '      9▕ });',
    ]);
    expect(read(log, 'keeps one line')).toEqual({ kind: 'before', runner: 'pest', class: 'setup failed' });
  });

  it('accepts the named test whose FAILED header Collision cut, read whole from its ⨯ line (#3639)', () => {
    // A PHP kernel CI's log: Collision cuts the header to the terminal's width.
    const log = [
      '   FAIL  Src\\repositories\\Files\\Mappers\\FileUploadedMapperUnit',
      '  ✓ FileUploadedMapper → quoteAttachmentModelToEntity → it maps a legacy quote file with dataset "stored file"',
      '  ⨯ FileUploadedMapper → quoteAttachmentModelToEntity without a v_files row → it falls back to the legacy file URL',
      '  ✓ FileUploadedMapper → serializeCreate → it should serialize create mutation data correctly',
      '  ─────────────────────────────────────────────',
      '   FAILED  Src\\repositories\\Files\\Mappers\\FileUploadedMapperUnit > `FileUplo…   ',
      '  Failed asserting that two strings are identical.',
      "  -'https://app.example.com/files/devis/docs/900/d_doc_1.pdf'",
      "  +'http://example.com//'",
      '',
      '  at src/repositories/Files/Mappers/FileUploadedMapperUnit.spec.php:185',
      '',
      '  Tests:    1 failed, 2 passed (5 assertions)',
    ].join('\n');
    expect(read(log, 'falls back to the legacy file URL')).toEqual({ kind: 'red', runner: 'pest' });
    expect(read(log, 'it should serialize create mutation data correctly')).toEqual({ kind: 'none' });
  });

  it('refuses a parse error that ended the run', () => {
    const log = ['   FAIL  Tests\\Unit\\BasketTest', 'PHP Parse error:  syntax error, unexpected token ";" in /home/runner/work/shop/shop/tests/Unit/BasketTest.php on line 12'].join('\n');
    expect(read(log, 'keeps one line')).toEqual({ kind: 'before', runner: 'pest', class: 'fatal error' });
  });
});

describe('a log no entry reads', () => {
  it('is unknown when it names the test, and none when it does not', () => {
    const log = ['=== RUN   TestKeepsOneLine', '--- FAIL: TestKeepsOneLine (0.00s)', '    basket_test.go:14: got 2, want 1', 'FAIL', 'FAIL\tacme/widgets/basket\t0.012s'].join('\n');
    expect(read(log, 'TestKeepsOneLine')).toEqual({ kind: 'unknown' });
    expect(read('eslint: 3 problems', 'TestKeepsOneLine')).toEqual({ kind: 'none' });
  });
});

describe('readGreen — the log of a job that passed (PRD 3606, s5)', () => {
  const green = (...lines: string[]) => lines;
  it('says passed when Vitest lists the named test among the passed ones, and did not run when it lists others', () => {
    const log = green('RUN  v2.1.0 /work', ' ✓ src/save.test.ts > saves once 2ms', ' ✓ src/save.test.ts > saves twice 3ms', ' Test Files  1 passed (1)');
    expect(readGreen(log, 'saves once')).toBe('passed');
    expect(readGreen(log, 'saves never')).toBe('did not run');
  });

  it('reads a listing gh printed with each escape as ^[ text, a project label included (#3636)', () => {
    const log = green('^[[1m^[[30m^[[46m RUN ^[[49m^[[39m^[[22m ^[[36mv5.1.2 ^[[39m', ' ^[[32m✓^[[39m ^[[30m^[[42m unit ^[[49m^[[39m src/save.test.ts^[[2m > ^[[22msaves once^[[33m 2^[[2mms^[[22m^[[39m');
    expect(readGreen(log, 'saves once')).toBe('passed');
    expect(readGreen(log, 'saves never')).toBe('did not run');
  });

  it('lists nothing for a Vitest default report, which prints a count of tests per file', () => {
    expect(readGreen(green('RUN  v2.1.0 /work', ' ✓ src/save.test.ts (3 tests) 5ms', ' Test Files  1 passed (1)'), 'saves once')).toBe('unlisted');
  });

  it('reads a Pest listing, and PHPUnit as unlisted, since its default output lists no passing test', () => {
    const pest = green('   PASS  Tests\\Unit\\BasketTest', '  ✓ it counts lines                                                     0.01s', '  Tests:    1 passed (1 assertions)');
    expect(readGreen(pest, 'counts lines')).toBe('passed');
    expect(readGreen(pest, 'keeps one line')).toBe('did not run');
    expect(readGreen(green('PHPUnit 10.5.1 by Sebastian Bergmann and contributors.', '..', 'OK (2 tests, 2 assertions)'), 'testKeepsOneLine')).toBe('unlisted');
  });

  it('is unlisted for a log no entry reads, and for an empty one', () => {
    expect(readGreen(green('ok  \tacme/widgets/basket\t0.012s'), 'TestKeepsOneLine')).toBe('unlisted');
    expect(readGreen([], 'saves once')).toBe('unlisted');
  });
});

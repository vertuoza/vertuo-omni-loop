/**
 * **Which runner wrote a failed CI log, and whether the named test failed on its own** (PRD 3606, slice s4).
 *
 * A failed job whose log names the test is not yet a red: the test's file may not have loaded, a symbol
 * the fix adds may be missing, or a setup hook may have thrown before the test's body ran. Each is a
 * failure before the assertion, and proves nothing of the bug. This module reads a log through the
 * runner that wrote it, from a table of three entries: Vitest (Jest's report has the same shape and is
 * read by the same entry), PHPUnit and Pest. It is pure: the lines in, one reading out.
 *
 * - `red`: the runner reports the named test failed, on an assertion or on an error thrown while its
 *   body ran.
 * - `before`: it failed before its assertion, with the class of why. The first class that fits wins, in
 *   this order: `missing symbol` (a module, class, function or method not found), `fatal error` (a
 *   syntax or fatal error), `suite did not load` (the file failed to load), `setup failed` (a setup or
 *   teardown hook threw).
 * - `unknown`: no entry reads the log, and the log names the test. Any other runner's red is never read
 *   as a red: one more runner is one more entry of the table, with its test.
 * - `none`: the log says nothing of the named test.
 *
 * On a commit where every check passed (PRD 3606, slice s5), `readGreen` reads the log of a job that passed:
 * the named test is listed as passed, is not among the tests the log lists, or the log lists none.
 */

export type BeforeClass = 'suite did not load' | 'missing symbol' | 'fatal error' | 'setup failed';

export type RunnerName = 'vitest' | 'phpunit' | 'pest';

export type GreenReading = 'passed' | 'did not run' | 'unlisted';

export type RedReading =
  | { kind: 'red'; runner: RunnerName }
  | { kind: 'before'; runner: RunnerName; class: BeforeClass }
  | { kind: 'unknown' }
  | { kind: 'none' };

/** Where a reported failure sits: in a test, in the loading of a file, or in a hook around the tests. */
type Scope = 'test' | 'load' | 'hook';

/** One failure a runner reported: its title as printed, where it sits, and the lines under it. */
type Failure = { title: string; scope: Scope; body: readonly string[] };

type Runner = {
  name: RunnerName;
  /** Whether the log is this runner's: a banner, a header or a summary only it prints. */
  reads(lines: readonly string[]): boolean;
  failures(lines: readonly string[]): Failure[];
  /** The titles of the tests the log lists as passed: none when the runner's output lists none. */
  passedTitles(lines: readonly string[]): string[];
};

/**
 * The colour sequences a runner leaves in a CI log: the escape character itself, built so no pattern holds it, or
 * the two characters `^[` that `gh run view --log` prints in its place (#3636).
 */
const ANSI = new RegExp(`(?:${String.fromCharCode(27)}|\\^\\[)\\[[0-?]*[ -/]*[@-~]`, 'g');

/** `line` without its colour sequences, in either form. */
export const uncoloured = (line: string): string => line.replace(ANSI, '');

// ─── The test's name ────────────────────────────────────────────────────────────────────────────────

/** A data row's label, which names no other test: `… with data set #0 (2, 1)`, `… with dataset "two"` (Pest). */
const DATA_SET = / with data ?set .*$/;
/** The separators runners print between a file or class, its groups, and the test (` → ` in Pest's compact form). */
const NAME_PARTS = / > | › | → |::/;

const parts = (name: string): string[] =>
  name
    .replace(DATA_SET, '')
    .split(NAME_PARTS)
    .map((part) => part.trim())
    .filter((part) => part !== '');

/** A Pest or Jest title with its leading `it ` or `test `, which a person may leave out of the name. */
const bare = (name: string): string => name.replace(/^(it|test) /, '');

/**
 * Whether `title`, as a runner printed it, is the test `test` names. The name may stop short of the file,
 * class or group (`saves once`, `basket > saves once`, `BasketTest::testSaves`), and a file or class may
 * be named by its last part (`BasketTest` for `Tests\Unit\BasketTest`). The name may also stop short of
 * the test itself: a file, class or group names every test it holds (`BasketTest` for
 * `BasketTest::testSaves`), the name agents most often give a PHPUnit reproduction.
 */
function namesTest(title: string, test: string): boolean {
  const have = parts(title);
  const want = parts(test);
  if (want.length === 0 || want.length > have.length) return false;
  const group = (got: string, part: string): boolean => got === part || got.endsWith(`\\${part}`) || got.endsWith(`/${part}`);
  const tail = have.length - want.length;
  const atTail = want.every((part, index) => {
    const got = have[tail + index] ?? '';
    return index === want.length - 1 ? got === part || bare(got) === bare(part) : group(got, part);
  });
  if (atTail) return true;
  return Array.from({ length: tail }, (_, offset) => offset).some((offset) => want.every((part, index) => group(have[offset + index] ?? '', part)));
}

// ─── Why a failure came before its assertion ───────────────────────────────────────────────────────

/** A module, class, function or method that was not found. */
const MISSING = [
  /Cannot find (module|package) /,
  /Failed to (load url|resolve import) /,
  /does not provide an export named /,
  /\bTypeError: \S+ is not a (function|constructor)\b/,
  /\bReferenceError: \S+ is not defined\b/,
  /\b(Class|Interface|Trait|Enum) ["'][^"']+["'] not found\b/,
  /\bCall to undefined (function|method) /,
];
/** A syntax or fatal error PHP reports, wherever it is raised. */
const FATAL_PHP = [/\b(ParseError|CompileError)\b/, /\bPHP (Fatal|Parse) error\b/, /^\s*(Fatal|Parse) error: /];
/**
 * A syntax error in a file that did not load. In a test's body the same words are a value the code
 * under test threw (a JSON parse error), so they are read only on a file that failed to load.
 */
const FATAL_LOAD = [/\bSyntaxError\b/, /\[PARSE_ERROR\]/, /Transform failed/, /Jest encountered an unexpected token/];

/** A line of a stack or of a code frame: the message above it is what the failure says. */
const TRACE = /^\s*(❯ |at |➜|>?\s*\d+\s?[|▕])/;

/** The lines of a failure up to its stack or code frame. */
function message(body: readonly string[]): string[] {
  const end = body.findIndex((line) => TRACE.test(line));
  return end === -1 ? [...body] : body.slice(0, end);
}

/** A line of a code frame: Vitest `  4|`, Jest `> 4 |` and Collision `➜  4▕`, the marker on the line that threw. */
const FRAME = /^\s*(>|➜)?\s*\d+\s?[|▕](.*)$/;
/** Vitest's caret under the line that threw. */
const CARET = /^\s*\|\s*\^/;
const HOOK = /(?<![\w.$])(beforeEach|beforeAll|afterEach|afterAll|setUp|tearDown|setUpBeforeClass|tearDownAfterClass)\s*\(/;
const TEST = /(?<![\w.$])(it|test|fit|xit)(\.\w+)*\s*\(|\bfunction\s+test\w*\s*\(/;

/** Whether the code frame under a failure shows it thrown in a hook: the nearest hook or test above the line that threw. */
function thrownInHook(body: readonly string[]): boolean {
  const frame: { code: string; marked: boolean }[] = [];
  body.forEach((line, index) => {
    const match = FRAME.exec(line);
    if (match) frame.push({ code: match[2] ?? '', marked: match[1] !== undefined || CARET.test(body[index + 1] ?? '') });
  });
  for (let index = frame.findIndex((line) => line.marked); index >= 0; index -= 1) {
    const code = frame[index]?.code ?? '';
    if (HOOK.test(code)) return true;
    if (TEST.test(code)) return false;
  }
  return false;
}

/** Why `failure` came before its assertion, or null when it is the test's own failure. */
function classify(failure: Failure): BeforeClass | null {
  const said = message(failure.body);
  const any = (patterns: readonly RegExp[]): boolean => said.some((line) => patterns.some((pattern) => pattern.test(line)));
  if (any(MISSING)) return 'missing symbol';
  if (any(FATAL_PHP) || (failure.scope === 'load' && any(FATAL_LOAD))) return 'fatal error';
  if (failure.scope === 'load') return 'suite did not load';
  if (failure.scope === 'hook' || thrownInHook(failure.body)) return 'setup failed';
  return null;
}

// ─── The table ─────────────────────────────────────────────────────────────────────────────────────

const someLine = (lines: readonly string[], patterns: readonly RegExp[]): boolean => lines.some((line) => patterns.some((pattern) => pattern.test(line)));

/**
 * Cuts `lines` into failures: `open` reads a line that starts one (null when it does not), `close` a line
 * that ends the one open without starting another. A line outside every failure goes to `outside`.
 */
function blocks(
  lines: readonly string[],
  open: (line: string) => Omit<Failure, 'body'> | null,
  close: (line: string) => boolean,
  outside: (line: string) => Failure | null = () => null,
): Failure[] {
  const found: Failure[] = [];
  let current: { title: string; scope: Scope; body: string[] } | null = null;
  for (const line of lines) {
    const head = open(line);
    if (head) {
      current = { ...head, body: [] };
      found.push(current);
    } else if (close(line)) current = null;
    else if (current) current.body.push(line);
    else {
      const alone = outside(line);
      if (alone) found.push(alone);
    }
  }
  return found;
}

/** A passing file's line, `✓ src/a.test.ts (3 tests) 5ms`: a count of tests, not a test. */
const FILE_LINE = /\(\d+ tests?[^)]*\)$/;

/** A passing test's line, `✓ title 2ms` or `✓ title (2 ms)`: its title. */
function passedTitles(lines: readonly string[], mark: RegExp, duration: RegExp): string[] {
  return lines.flatMap((line) => {
    const match = mark.exec(line);
    const title = match ? (match[1] ?? '').replace(duration, '').trim() : '';
    return title === '' || FILE_LINE.test(title) ? [] : [title];
  });
}

/**
 * Vitest's header of a failure, ` FAIL  src/a.test.ts > group > test` or ` FAIL  src/a.test.ts [ src/a.test.ts ]`.
 * A project's label may stand between `FAIL` and the file (#3636): ` FAIL   unit  src/a.test.ts > test` once its
 * colours are gone, ` FAIL  |unit| src/a.test.ts > test` when Vitest prints none. The label is read only when the
 * line does not read without one.
 */
const VITEST_HEADER = /^\s*FAIL\s+(?:\|[^|]+\|\s+|\S(?:.*?\S)?\s{2,})??(\S+)(?: \[ .+ \]| > (.+))\s*$/;
/** Jest's header of a failure, `● group › test`, and of a file that did not run. */
const JEST_HEADER = /^\s*● (.+)$/;
const JEST_SUITE = 'Test suite failed to run';
const SEPARATOR = /^\s*⎯{3,}/;
const VITEST_SECTION = /⎯ Failed (Tests|Suites) \d+ ⎯/;

const vitest: Runner = {
  name: 'vitest',
  reads: (lines) =>
    someLine(lines, [/^\s*RUN\s+v\d/, /^\s*Test Files\s+\d/, VITEST_SECTION, VITEST_HEADER, /^\s*Test Suites:\s+\d/, /^\s*(FAIL|PASS) \S+\.(test|spec)\.[cm]?[jt]sx?\s*$/, /^\s*● \S/]),
  failures(lines) {
    let suites = false;
    return blocks(
      lines,
      (line) => {
        const section = VITEST_SECTION.exec(line);
        if (section) suites = section[1] === 'Suites';
        const vitestHead = VITEST_HEADER.exec(line);
        if (vitestHead) {
          const [, file = '', test] = vitestHead;
          if (test === undefined) return { title: file, scope: 'load' };
          return { title: `${file} > ${test}`, scope: suites ? 'hook' : 'test' };
        }
        const jestHead = JEST_HEADER.exec(line);
        if (!jestHead || jestHead[1] === 'Console') return null;
        const title = (jestHead[1] ?? '').trim();
        return title === JEST_SUITE ? { title: '', scope: 'load' } : { title, scope: 'test' };
      },
      (line) => SEPARATOR.test(line) || VITEST_SECTION.test(line) || /^\s*(Test Files|Test Suites:)\s/.test(line) || /^\s*(FAIL|PASS) \S+\s*$/.test(line),
    );
  },
  passedTitles: (lines) => passedTitles(lines, /^\s*[✓√]\s+(.+)$/, /\s+(\d+(\.\d+)?\s*m?s|\(\d+(\.\d+)?\s*m?s\))$/),
};

/** A fatal error PHP printed outside every failure block: the run died before it could report one. */
const phpDied = (line: string): Failure | null => (FATAL_PHP.some((pattern) => pattern.test(line)) ? { title: '', scope: 'load', body: [line] } : null);

const PHPUNIT_SECTION = /^There (?:was|were) \d+ (.+?):$/;
const PHPUNIT_BLOCK = /^(\d+)\) (.+)$/;

const phpunit: Runner = {
  name: 'phpunit',
  reads: (lines) => someLine(lines, [/^PHPUnit \d+\.\d+/, /^(FAILURES|ERRORS)!$/, /^Tests: \d+, Assertions: \d+/]),
  failures(lines) {
    let reported = false;
    return blocks(
      lines,
      (line) => {
        const section = PHPUNIT_SECTION.exec(line);
        if (section) reported = /^(error|failure)s?$/.test(section[1] ?? '');
        const head = reported ? PHPUNIT_BLOCK.exec(line) : null;
        if (!head) return null;
        const title = (head[2] ?? '').replace(DATA_SET, '');
        // A class's own failure (`Tests\Unit\BasketTest`) or a hook's (`…::setUpBeforeClass`) sits around the tests.
        const hook = !title.includes('::') || /::(setUp|tearDown)\w*$/.test(title);
        return { title, scope: hook ? 'hook' : 'test' };
      },
      (line) => PHPUNIT_SECTION.test(line) || /^(FAILURES|ERRORS|OK)\b/.test(line) || /^Tests: \d+/.test(line),
      phpDied,
    );
  },
  // PHPUnit's default output lists no test that passed.
  passedTitles: () => [],
};

/** Collision's header of a failure, `FAILED  Tests\Unit\BasketTest > it saves   RuntimeException`. */
const PEST_HEADER = /^\s*FAILED\s{2}(.+?)(?:\s{2,}(\S+))?\s*$/;

/** A failed test's own line, `  ⨯ group → it keeps one line   0.02s`. */
const PEST_FAILED_LINE = /^\s*⨯\s+(.+)$/;
const PEST_DURATION = /\s+\d+(\.\d+)?s$/;
/** A header Collision cut to the terminal's width: `Tests\Unit\BasketTest > `Bask…`. */
const PEST_CUT = /^(.+?) > (.*)…$/;

/**
 * The failure with its whole title when Collision cut its header (#3639): the test's own `⨯` line
 * starting the same way, in the order the cut headers come.
 */
function untruncated(failure: Failure, lines: readonly string[], all: readonly Failure[]): Failure {
  const cut = PEST_CUT.exec(failure.title);
  if (!cut) return failure;
  const plain = (text: string): string => text.replace(/`/g, '');
  const start = plain(cut[2] ?? '');
  const marked = lines.flatMap((line) => {
    const match = PEST_FAILED_LINE.exec(line);
    const title = match ? plain(match[1] ?? '').replace(PEST_DURATION, '').trim() : '';
    return title.startsWith(start) ? [title] : [];
  });
  const rank = all.filter((other) => other.title === failure.title).indexOf(failure);
  const title = marked[rank];
  return title === undefined ? failure : { ...failure, title: `${cut[1] ?? ''} > ${title}` };
}

const pest: Runner = {
  name: 'pest',
  reads: (lines) => someLine(lines, [PEST_HEADER, /^\s*(FAIL|PASS)\s{2}\S*\\\S+\s*$/, /^\s*Tests:\s+.*\(\d+ assertions?\)/, /^\s*⨯ /]),
  failures: (lines) => {
    const found = blocks(
      lines,
      (line) => {
        const head = PEST_HEADER.exec(line);
        if (!head) return null;
        const title = head[1] ?? '';
        return { title, scope: title.includes(' > ') ? 'test' : 'hook' };
      },
      (line) => /^\s*Tests:\s/.test(line) || /^\s*(FAIL|PASS)\s{2}\S/.test(line),
      phpDied,
    );
    return found.map((failure) => untruncated(failure, lines, found));
  },
  passedTitles: (lines) => passedTitles(lines, /^\s*[✓✔]\s+(.+)$/, PEST_DURATION),
};

/** The runners a log is read by, in the order they are tried. */
const RUNNERS: readonly Runner[] = [vitest, phpunit, pest];

/** The reading of a failed job's log `lines` for `test`: see the module's comment. */
export function readRed(lines: readonly string[], test: string): RedReading {
  const plain = lines.map(uncoloured);
  const runner = RUNNERS.find((candidate) => candidate.reads(plain));
  if (!runner) return plain.some((line) => line.includes(test)) ? { kind: 'unknown' } : { kind: 'none' };
  const failures = runner.failures(plain);
  // A test reported more than once (one data row each) is red when one of them failed on its own.
  const classes = failures.filter((failure) => failure.scope === 'test' && namesTest(failure.title, test)).map(classify);
  if (classes.includes(null)) return { kind: 'red', runner: runner.name };
  const first = classes[0];
  if (first) return { kind: 'before', runner: runner.name, class: first };
  if (runner.passedTitles(plain).some((title) => namesTest(title, test))) return { kind: 'none' };
  const around = failures.find((failure) => failure.scope !== 'test');
  return around ? { kind: 'before', runner: runner.name, class: classify(around) ?? 'suite did not load' } : { kind: 'none' };
}

/**
 * The reading of a passed job's log `lines` for `test`: `passed` when the runner lists the named test among
 * the tests that passed, `did not run` when it lists tests and the named one is not among them, `unlisted`
 * when no entry reads the log or its output lists no passing test (PHPUnit's default). Said, never guessed.
 */
export function readGreen(lines: readonly string[], test: string): GreenReading {
  const plain = lines.map(uncoloured);
  const runner = RUNNERS.find((candidate) => candidate.reads(plain));
  const titles = runner ? runner.passedTitles(plain) : [];
  if (titles.length === 0) return 'unlisted';
  return titles.some((title) => namesTest(title, test)) ? 'passed' : 'did not run';
}

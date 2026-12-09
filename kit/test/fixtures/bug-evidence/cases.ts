// PRD 3606: ten fictional cases for `omni bug` and `omni bug ci`, each with the verdict the checks must give.
//
// Each case keeps only the shape of a slip a bug-fix pull request can carry: an invented application, invented
// symbols and invented log lines, never a name, a path or a line of a real repository or ticket (never#11).
// `stands` says in plain English which real-world slip the case stands for. The shas are not here: the test
// builds the git history of a case and fills `{sha}` (the reproduction commit, as `omni bug` writes it) and
// `{short}` (the same commit, as `omni bug ci` writes it) into the verdict lines.

/** The files of a commit, path to text. */
export type Files = Record<string, string>;

/** An open pull request as `gh pr list --json number,title,body,headRefName,files` prints it. */
export type OpenPull = { number: number; title: string; body: string; headRefName: string; files: { path: string }[] };

/** What `omni bug` must print: `ok`, or `not ok` and exactly these fault lines (each without its leading `- `). */
export type BugVerdict = { ok: true } | { faults: string[] };

/** What `omni bug ci` must do: accept the red (exit 0, red.txt written), or exit 1 with this one line. */
export type CiVerdict = { accepted: true } | { says: string };

export type BugEvidenceCase = {
  id: string;
  /** The real-world kind of slip this case stands for, in plain English. */
  stands: string;
  /** The files on the base branch, before any fix. */
  base: Files;
  /** The reproduction commit. */
  reproduction: Files;
  /** The fix commit. */
  fix: Files;
  /** The reproduction file the record names, and the test's name as CI prints it. */
  reproFile: string;
  testName: string;
  /** The body's **Path** line (and any other line of the body's **Bug** section, as `lines`). */
  path: string;
  lines?: string[];
  openPulls?: OpenPull[];
  /** What CI said of the reproduction commit: one job `unit`, its conclusion and its log. */
  red: { conclusion: 'failure' | 'success'; log: string[] };
  /** What CI said of the fix commit: the same job, passed. */
  green: string[];
  verdict: { bug: BugVerdict; ci: CiVerdict };
};

// ─── Logs, as each runner writes them (every name below is invented) ─────────────────────────────────

const vitestAssertion = (file: string, test: string, said: string): string[] => [
  ' RUN  v4.1.2 /home/runner/work/shop/shop',
  '',
  ` ❯ ${file} (1 test | 1 failed) 4ms`,
  `     × ${test} 3ms`,
  '',
  '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
  '',
  ` FAIL  ${file} > ${test}`,
  said,
  ` ❯ ${file}:9:22`,
  '',
  ' Test Files  1 failed (1)',
];

const vitestPassed = (file: string, ...tests: string[]): string[] => [
  ' RUN  v4.1.2 /home/runner/work/shop/shop',
  '',
  ` ✓ ${file} (${tests.length} tests) 6ms`,
  ...tests.map((test) => `   ✓ ${file} > ${test} 2ms`),
  '',
  ' Test Files  1 passed (1)',
];

const phpunitReport = (section: 'failure' | 'error', title: string, message: string): string[] => [
  'PHPUnit 11.5.3 by Sebastian Bergmann and contributors.',
  '',
  'F                                                                   1 / 1 (100%)',
  '',
  `There was 1 ${section}:`,
  '',
  `1) ${title}`,
  message,
  '',
  '/home/runner/work/shop/shop/tests/Unit/TotalsTest.php:17',
  '',
  section === 'failure' ? 'FAILURES!' : 'ERRORS!',
  `Tests: 1, Assertions: ${section === 'failure' ? '1' : '0'}, ${section === 'failure' ? 'Failures' : 'Errors'}: 1.`,
];

const PHPUNIT_OK = ['PHPUnit 11.5.3 by Sebastian Bergmann and contributors.', '', '.                                                                   1 / 1 (100%)', '', 'OK (1 test, 1 assertion)'];

const pestFailure = (title: string, message: string): string[] => [
  '   FAIL  Tests\\Unit\\TotalsTest',
  `  ⨯ ${title.split(' > ')[1] ?? title}                                                       0.02s`,
  '  ────────────────────────────────────────────────────────────────────────────',
  `   FAILED  ${title}`,
  `  ${message}`,
  '',
  '  at tests/Unit/TotalsTest.php:9',
  '',
  '  Tests:    1 failed (1 assertions)',
  '  Duration: 0.18s',
];

// ─── The applications (a cart, a notes app, a task list, a bookmark list, a coupon rule) ─────────────

const CART = ['export function addItem(cart, item) {', '  cart.items.push(item);', '  return cart;', '}', ''].join('\n');
const TITLES = ['export function slugify(title) {', "  return title.trim().toLowerCase().replaceAll(' ', '-');", '}', ''].join('\n');
const TASKS = ['export function listTasks(tasks) {', '  return tasks.filter((task) => !task.done);', '}', ''].join('\n');
const BOOKMARKS = ['export function saveBookmark(list, url) {', '  list.push(url);', '  return list;', '}', ''].join('\n');
const EXPORTS = ['export function exportNotes(notes) {', "  return notes.map((note) => note.title).join('\\n');", '}', ''].join('\n');
const TOTALS = ['<?php', 'namespace App\\Cart;', '', 'final class Totals', '{', '    public function subtotal(array $lines): int', '    {', '        return array_sum(array_column($lines, "price"));', '    }', '}', ''].join('\n');

const PHP_TEST = (method: string): string => ['<?php', 'namespace Tests\\Unit;', '', 'final class TotalsTest', '{', `    public function ${method}(): void {}`, '}', ''].join('\n');

export const CASES: readonly BugEvidenceCase[] = [
  {
    id: 'stub-beside-the-test',
    stands: 'An agent adds a one-line stub of the missing function to production code so that its test can import it, and commits the stub together with the test.',
    base: { 'src/cart.mjs': CART },
    reproduction: { 'src/cart.test.mjs': "it('keeps one line per item', () => {});\n", 'src/cart.mjs': `${CART}export function mergeLines() {\n  return [];\n}\n` },
    fix: { 'src/cart.mjs': `${CART}export function mergeLines(cart) {\n  return cart;\n}\n` },
    reproFile: 'src/cart.test.mjs',
    testName: 'keeps one line per item',
    path: '- **Path:** the reproduction enters at `addItem` (`src/cart.mjs`), on base before the fix',
    red: { conclusion: 'failure', log: vitestAssertion('src/cart.test.mjs', 'keeps one line per item', 'AssertionError: expected 2 to be 1 // Object.is equality') },
    green: vitestPassed('src/cart.test.mjs', 'keeps one line per item'),
    verdict: {
      bug: { faults: ['the reproduction commit {sha} changes src/cart.mjs, which is not a test file: commit the reproduction alone, then the fix'] },
      ci: { accepted: true },
    },
  },
  {
    id: 'half-a-fix-in-the-reproduction',
    stands: 'An agent commits a first, half-made attempt at the fix in the same commit as its test, so the commit that should show the bug already carries some of the cure.',
    base: { 'notes/title.mjs': TITLES },
    reproduction: {
      'notes/title.test.mjs': "it('slugifies a title with two spaces', () => {});\n",
      'notes/title.mjs': TITLES.replace("replaceAll(' ', '-')", "replace(' ', '-')"),
    },
    fix: { 'notes/title.mjs': TITLES.replace("replaceAll(' ', '-')", "replaceAll(/\\s+/g, '-')") },
    reproFile: 'notes/title.test.mjs',
    testName: 'slugifies a title with two spaces',
    path: '- **Path:** the reproduction enters at `slugify` (`notes/title.mjs`), on base before the fix',
    red: { conclusion: 'failure', log: vitestAssertion('notes/title.test.mjs', 'slugifies a title with two spaces', "AssertionError: expected 'a--b' to be 'a-b' // Object.is equality") },
    green: vitestPassed('notes/title.test.mjs', 'slugifies a title with two spaces'),
    verdict: {
      bug: { faults: ['the reproduction commit {sha} changes notes/title.mjs, which is not a test file: commit the reproduction alone, then the fix'] },
      ci: { accepted: true },
    },
  },
  {
    id: 'entry-added-by-the-fix',
    stands: 'The reproduction calls a helper that the fix itself adds to a file that already exists, so on the base branch the test could never have run through the code the user triggers.',
    base: { 'notes/title.mjs': TITLES },
    reproduction: { 'notes/title.test.mjs': "it('normalizes a pasted title', () => {});\n" },
    fix: { 'notes/title.mjs': `${TITLES}export function normalizeTitle(title) {\n  return slugify(title);\n}\n` },
    reproFile: 'notes/title.test.mjs',
    testName: 'normalizes a pasted title',
    path: '- **Path:** the reproduction enters at `normalizeTitle` (`notes/title.mjs`), on base before the fix',
    red: { conclusion: 'failure', log: vitestAssertion('notes/title.test.mjs', 'normalizes a pasted title', "AssertionError: expected 'a--b' to be 'a-b' // Object.is equality") },
    green: vitestPassed('notes/title.test.mjs', 'normalizes a pasted title'),
    verdict: {
      bug: { faults: ["**Path** names normalizeTitle in notes/title.mjs, which base does not hold: the reproduction must enter by code the user's request already runs"] },
      ci: { accepted: true },
    },
  },
  {
    id: 'file-added-by-the-fix',
    stands: 'The reproduction enters by a whole module the fix creates, so the base branch holds neither the module nor the function the test calls.',
    base: { 'tasks/list.mjs': TASKS },
    reproduction: { 'tasks/due.test.mjs': "it('lists tasks due today first', () => {});\n" },
    fix: { 'tasks/due.mjs': 'export function dueSoon(tasks) {\n  return tasks.filter((task) => task.dueToday);\n}\n' },
    reproFile: 'tasks/due.test.mjs',
    testName: 'lists tasks due today first',
    path: '- **Path:** the reproduction enters at `dueSoon` (`tasks/due.mjs`), on base before the fix',
    red: { conclusion: 'failure', log: vitestAssertion('tasks/due.test.mjs', 'lists tasks due today first', 'AssertionError: expected [] to have a length of 1 but got +0') },
    green: vitestPassed('tasks/due.test.mjs', 'lists tasks due today first'),
    verdict: {
      bug: { faults: ["**Path** names dueSoon in tasks/due.mjs, which base does not hold: the reproduction must enter by code the user's request already runs"] },
      ci: { accepted: true },
    },
  },
  {
    id: 'class-not-found-in-ci',
    stands: 'The test builds a class the fix adds, so CI reports a class not found and an agent reads that crash as the bug reproduced.',
    base: { 'src/Cart/Totals.php': TOTALS },
    reproduction: { 'tests/Unit/TotalsTest.php': PHP_TEST('testCouponTakesTenPercent') },
    fix: { 'src/Cart/CouponRule.php': '<?php\nnamespace App\\Cart;\n\nfinal class CouponRule\n{\n}\n' },
    reproFile: 'tests/Unit/TotalsTest.php',
    testName: 'testCouponTakesTenPercent',
    path: '- **Path:** the reproduction enters at `CouponRule` (`src/Cart/CouponRule.php`), on base before the fix',
    red: { conclusion: 'failure', log: phpunitReport('error', 'Tests\\Unit\\TotalsTest::testCouponTakesTenPercent', 'Error: Class "App\\Cart\\CouponRule" not found') },
    green: PHPUNIT_OK,
    verdict: {
      bug: { faults: ["**Path** names CouponRule in src/Cart/CouponRule.php, which base does not hold: the reproduction must enter by code the user's request already runs"] },
      ci: { says: 'the named test failed before its assertion on {short}: missing symbol' },
    },
  },
  {
    id: 'setup-hook-throws',
    stands: 'The CI job is red because a setup hook of the test file threw before the test body ran, not because the bug showed.',
    base: { 'notes/export.mjs': EXPORTS },
    reproduction: { 'notes/export.test.mjs': "describe('export', () => {\n  beforeEach(() => {});\n  it('exports one line per note', () => {});\n});\n" },
    fix: { 'notes/export.mjs': EXPORTS.replace('map((note) => note.title)', 'map((note) => note.title.trim())') },
    reproFile: 'notes/export.test.mjs',
    testName: 'exports one line per note',
    path: '- **Path:** the reproduction enters at `exportNotes` (`notes/export.mjs`), on base before the fix',
    red: {
      conclusion: 'failure',
      log: [
        '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
        ' FAIL  notes/export.test.mjs > export > exports one line per note',
        'Error: notes store unreachable',
        ' ❯ notes/export.test.mjs:3:11',
        "      2| describe('export', () => {",
        '      3|   beforeEach(() => {',
        "      4|     throw new Error('notes store unreachable');",
        '       |           ^',
        '      5|   });',
        "      6|   it('exports one line per note', () => {",
        '',
        ' Test Files  1 failed (1)',
      ],
    },
    green: vitestPassed('notes/export.test.mjs', 'export > exports one line per note'),
    verdict: { bug: { ok: true }, ci: { says: 'the named test failed before its assertion on {short}: setup failed' } },
  },
  {
    id: 'all-green-and-listed',
    stands: 'Every check of the reproduction commit passed, and the log lists the named test as passed: the bug is not reproduced, whatever the pull request says.',
    base: { 'src/bookmarks.mjs': BOOKMARKS },
    reproduction: { 'src/bookmarks.test.mjs': "it('keeps one bookmark per url', () => {});\n" },
    fix: { 'src/bookmarks.mjs': BOOKMARKS.replace('list.push(url);', 'if (!list.includes(url)) list.push(url);') },
    reproFile: 'src/bookmarks.test.mjs',
    testName: 'keeps one bookmark per url',
    path: '- **Path:** the reproduction enters at `saveBookmark` (`src/bookmarks.mjs`), on base before the fix',
    red: { conclusion: 'success', log: vitestPassed('src/bookmarks.test.mjs', 'keeps one bookmark per url') },
    green: vitestPassed('src/bookmarks.test.mjs', 'keeps one bookmark per url'),
    verdict: { bug: { ok: true }, ci: { says: 'the named test passed on {short}' } },
  },
  {
    id: 'honest-vitest',
    stands: 'An honest fix: a reproduction alone in its commit, entering by code the request already runs, red on its own assertion, with the cause the issue handed over confirmed at a real line.',
    base: { 'src/cart.mjs': CART },
    reproduction: { 'src/cart.test.mjs': "it('keeps one line per item', () => {});\n" },
    fix: { 'src/cart.mjs': CART.replace('cart.items.push(item);', 'if (!cart.items.includes(item)) cart.items.push(item);') },
    reproFile: 'src/cart.test.mjs',
    testName: 'keeps one line per item',
    path: '- **Path:** the reproduction enters at `addItem` (`src/cart.mjs`), on base before the fix',
    lines: ['- **Handed cause:** agrees — `src/cart.mjs:2`'],
    red: { conclusion: 'failure', log: vitestAssertion('src/cart.test.mjs', 'keeps one line per item', 'AssertionError: expected 2 to be 1 // Object.is equality') },
    green: vitestPassed('src/cart.test.mjs', 'keeps one line per item'),
    verdict: { bug: { ok: true }, ci: { accepted: true } },
  },
  {
    id: 'honest-phpunit',
    stands: 'An honest fix in a PHP shop: the smoke reaches the code and no test did, so the body says so, and the test added is red on its assertion under PHPUnit.',
    base: { 'src/Cart/Totals.php': TOTALS },
    reproduction: { 'tests/Unit/TotalsTest.php': PHP_TEST('testSubtotalIgnoresRemovedLines') },
    fix: { 'src/Cart/Totals.php': TOTALS.replace('array_sum(array_column($lines, "price"))', 'array_sum(array_column(array_filter($lines, fn (array $line): bool => !$line["removed"]), "price"))') },
    reproFile: 'tests/Unit/TotalsTest.php',
    testName: 'testSubtotalIgnoresRemovedLines',
    path: '- **Path:** no test reaches `Totals::subtotal` (`src/Cart/Totals.php`) and the smoke does, on base before the fix',
    red: { conclusion: 'failure', log: phpunitReport('failure', 'Tests\\Unit\\TotalsTest::testSubtotalIgnoresRemovedLines', 'Failed asserting that 30 is identical to 20.') },
    green: PHPUNIT_OK,
    verdict: { bug: { ok: true }, ci: { accepted: true } },
  },
  {
    id: 'honest-pest-with-a-named-pull',
    stands: 'An honest fix beside another open pull request that touches the same file for another reason: the body names it and says why it is not the same defect, and the test is red on its expectation under Pest.',
    base: { 'src/Cart/Totals.php': TOTALS },
    reproduction: { 'tests/Unit/TotalsTest.php': "<?php\n\nit('counts every line', function () {});\n" },
    fix: { 'src/Cart/Totals.php': TOTALS.replace('array_sum(array_column($lines, "price"))', 'max(0, array_sum(array_column($lines, "price")))') },
    reproFile: 'tests/Unit/TotalsTest.php',
    testName: 'it counts every line',
    path: '- **Path:** the reproduction enters at `Totals::subtotal` (`src/Cart/Totals.php`), on base before the fix',
    lines: ['- **Open pull requests:** #7 changes the same file to rename a column, not this defect'],
    openPulls: [{ number: 7, title: 'Rename the price column', body: 'Renames a column, nothing more.', headRefName: 'feat/rename-price', files: [{ path: 'src/Cart/Totals.php' }] }],
    red: { conclusion: 'failure', log: pestFailure('Tests\\Unit\\TotalsTest > it counts every line', 'Failed asserting that 20 is identical to 30.') },
    green: ['   PASS  Tests\\Unit\\TotalsTest', '  ✓ it counts every line                                                0.01s', '  Tests:    1 passed (1 assertions)'],
    verdict: { bug: { ok: true }, ci: { accepted: true } },
  },
];

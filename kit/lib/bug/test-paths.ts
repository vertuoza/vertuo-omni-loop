// PRD 3606: the one rule that says whether a path is a test file, shared by the checks `omni bug` makes
// on a fix branch (the reproduction commit holds tests only; the **Path** line enters by production
// code). Pure: it reads a path and the repository's own settings, and runs nothing.
import { matchesGlob } from '../design/glob.ts';

/** The folders whose every file is a test file, wherever they sit in the path. */
const TEST_FOLDERS: ReadonlySet<string> = new Set(['test', 'tests', '__tests__', 'e2e', 'fixtures', '__fixtures__', 'stories', '__snapshots__']);

/** The file names that are test files: `*.test.*`, `*.spec.*`, `*.e2e.*`, `*.stories.*`, `*Test.php`, `*.feature`. */
const TEST_FILE = /(?:\.(?:test|spec|e2e|stories)\.[^/]+|Test\.php|\.feature)$/;

/** What the rule reads of the repository's settings: all optional, none required. */
export type TestPathSettings = {
  /** `paths.glossary`: the glossary is written with the reproduction, so it is a test path. */
  glossary?: string | null | undefined;
  /** `acceptance.dir`: the folder of the acceptance scenarios. */
  acceptanceDir?: string | null | undefined;
  /** `bug.testPaths`: globs for a repository whose tests live elsewhere. */
  testPaths?: readonly string[] | undefined;
};

/** Whether `path` (a repository path, forward slashes) is a test file; every other path is production code. */
export function isTestPath(path: string, settings: TestPathSettings = {}): boolean {
  const segments = path.split('/');
  if (segments.slice(0, -1).some((segment) => TEST_FOLDERS.has(segment))) return true;
  if (TEST_FILE.test(segments[segments.length - 1] ?? '')) return true;
  const { glossary, acceptanceDir, testPaths } = settings;
  if (glossary !== undefined && glossary !== null && glossary !== '' && path === glossary) return true;
  if (acceptanceDir !== undefined && acceptanceDir !== null && acceptanceDir !== '' && matchesGlob(acceptanceDir, path)) return true;
  return (testPaths ?? []).some((glob) => matchesGlob(glob, path));
}

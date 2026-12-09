import { describe, expect, it } from 'vitest';
import { isTestPath } from './test-paths.ts';

describe('isTestPath (PRD 3606)', () => {
  it.each(['test', 'tests', '__tests__', 'e2e', 'fixtures', '__fixtures__', 'stories', '__snapshots__'])('is yes for a file under a folder named %s', (folder) => {
    expect(isTestPath(`app/${folder}/save.js`)).toBe(true);
  });

  it.each(['app/save.test.ts', 'app/save.spec.js', 'app/save.e2e.ts', 'ui/Button.stories.tsx', 'src/SaveTest.php', 'features/save.feature'])('is yes for the file %s', (path) => {
    expect(isTestPath(path)).toBe(true);
  });

  it.each(['app/save.ts', 'src/Save.php', 'app/latest.ts', 'app/contest/save.ts', 'docs/testing.md'])('is no for the production path %s', (path) => {
    expect(isTestPath(path)).toBe(false);
  });

  it('is yes for the glossary and for a path under acceptance.dir, when they are set', () => {
    const settings = { glossary: 'docs/glossary.md', acceptanceDir: 'scenarios/' };
    expect(isTestPath('docs/glossary.md', settings)).toBe(true);
    expect(isTestPath('scenarios/save.md', settings)).toBe(true);
    expect(isTestPath('docs/glossary.md')).toBe(false);
    expect(isTestPath('scenarios/save.md', { glossary: null, acceptanceDir: null })).toBe(false);
  });

  it('is yes for a glob of bug.testPaths, and no for the same path without it', () => {
    expect(isTestPath('checks/quote.sql', { testPaths: ['checks/**'] })).toBe(true);
    expect(isTestPath('checks/quote.sql', { testPaths: [] })).toBe(false);
    expect(isTestPath('checks/quote.sql')).toBe(false);
  });
});

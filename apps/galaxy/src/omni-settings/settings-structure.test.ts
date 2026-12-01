import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SETTINGS_DIR = join(import.meta.dirname, '../../app/app/settings');
const SRC_DIR = join(import.meta.dirname, '..');

/** The rule a page is held to, printed in the failure message of the own-header check. */
const OWN_HEADER_RULE =
  "A settings page's code is its page.tsx plus the local .tsx components of its feature (the files it imports from " +
  'apps/galaxy/src, relative or @/, and what those import from the same folder; never @omni/design). It must use SettingsHeader and hold no heading element of its own ' +
  '(<h1 or <header). The headings of SettingsSection live in @omni/design and are outside the scan.';

/** A page is a folder of app/app/settings holding a page.tsx; a folder without one (route handlers) is exempt. */
const pages = (): string[] =>
  readdirSync(SETTINGS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(SETTINGS_DIR, entry.name, 'page.tsx')))
    .map((entry) => entry.name)
    .sort();

const CODE_EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts'];

const resolveLocal = (from: string, specifier: string): string | null => {
  let base: string;
  if (specifier.startsWith('.')) base = resolve(dirname(from), specifier);
  else if (specifier.startsWith('@/')) base = join(SRC_DIR, specifier.slice(2));
  else return null;
  for (const ext of CODE_EXTENSIONS) if (existsSync(base + ext)) return base + ext;
  return /\.tsx?$/.test(base) && existsSync(base) ? base : null;
};

/**
 * page.tsx plus the local .tsx components of its feature: the files page.tsx imports, and the ones those
 * import from the same folder (a page's screen and its view). Shared components elsewhere are outside it.
 */
const pageCode = (name: string): string[] => {
  const page = join(SETTINGS_DIR, name, 'page.tsx');
  const seen = new Set<string>([page]);
  const queue = [page];
  const folders = new Set<string>();
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
      const local = resolveLocal(file, m[1] ?? '');
      if (local?.endsWith('.tsx') !== true || !local.startsWith(SRC_DIR) || seen.has(local)) continue;
      if (file === page) folders.add(dirname(local));
      else if (!folders.has(dirname(local))) continue;
      seen.add(local);
      queue.push(local);
    }
  }
  return [...seen].map((f) => readFileSync(f, 'utf8'));
};

/**
 * Pages whose code does not meet the own-header rule today (they move to the settings parts in later PRDs).
 * A ratchet: a page never joins it, and a page that now meets the rule must leave it.
 */
const OWN_HEADER_TODAY: readonly string[] = ['api-keys', 'business'];

describe('the structure of the settings pages (omni-loop-33)', () => {
  it('finds the pages, and exempts a folder with no page.tsx', () => {
    expect(pages()).toContain('business');
    expect(pages()).not.toContain('products');
  });

  it('AC-2: every settings page has a loading.tsx', () => {
    const without = pages().filter((name) => !existsSync(join(SETTINGS_DIR, name, 'loading.tsx')));
    expect(without, `settings pages with no loading.tsx skeleton: ${without.join(', ')}`).toEqual([]);
  });

  const problemsOf = (name: string): string[] => {
    const code = pageCode(name);
    const problems: string[] = [];
    if (!code.some((c) => c.includes('SettingsHeader'))) problems.push('does not use SettingsHeader');
    if (code.some((c) => /<h1|<header/.test(c))) problems.push('holds a heading element of its own');
    return problems.map((p) => `${name}: ${p}`);
  };

  it('every settings page uses the settings header and declares no header of its own', () => {
    const failing = pages()
      .filter((name) => !OWN_HEADER_TODAY.includes(name))
      .flatMap(problemsOf);
    expect(failing, `${OWN_HEADER_RULE}\n${failing.join('\n')}`).toEqual([]);
  });

  it('keeps no page in the own-header baseline that now meets the rule', () => {
    expect(OWN_HEADER_TODAY.filter((name) => problemsOf(name).length === 0)).toEqual([]);
  });
});

// The sign-out scope guard (#3563): every sign-out the code makes through a Supabase client's
// `auth.signOut(...)` passes `{ scope: 'local' }`, so it ends that one session only. Supabase's default
// scope is `global`: it ends every session of the account, every terminal sign-in and every kit token
// (omk_) included, and the person's runners stop. "Sign in with another account" did exactly that.
// The server's `auth.admin.signOut(token, scope)` ends one given token and is not this call. Tests,
// fixtures and built files are left out. The rule is proven on fixtures first, then on every tracked
// TypeScript file.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/** A client's sign-out call and its arguments: `auth.signOut(...)`, `auth?.signOut(...)`; never `auth.admin.signOut`. */
const SIGN_OUT = /\bauth\s*\??\.\s*signOut\s*\(([^)]*)\)/g;
const LOCAL = /\bscope\s*:\s*'local'/;

/** Built files, tests and fixtures: none of them signs anyone out in the product. */
const SKIPPED: readonly RegExp[] = [/^kit\/dist\//, /^apps\/omni-app\/api\//, /\.test\.tsx?$/, /(^|\/)fixtures\//];

type File = { path: string; text: string };
type Violation = { path: string; line: number; text: string };

describe('the sign-out scope guard, on fixtures', () => {
  it('refuses a sign-out with the default scope, naming the file and the line', () => {
    const text = "export async function out(c: C) {\n  await c.auth.signOut();\n}\n";
    expect(findViolations([{ path: 'apps/galaxy/src/data/sign-in.client.ts', text }])).toEqual([
      { path: 'apps/galaxy/src/data/sign-in.client.ts', line: 2, text: '  await c.auth.signOut();' },
    ]);
  });

  it('refuses the global scope said out loud, and the others scope', () => {
    expect(findViolations([{ path: 'a.ts', text: "db().auth.signOut({ scope: 'global' });\n" }])).toHaveLength(1);
    expect(findViolations([{ path: 'a.ts', text: "db().auth.signOut({ scope: 'others' });\n" }])).toHaveLength(1);
  });

  it('lets a sign-out of this session only through, optional chaining included', () => {
    expect(findViolations([{ path: 'a.ts', text: "await client?.auth.signOut({ scope: 'local' });\n" }])).toEqual([]);
    expect(findViolations([{ path: 'a.tsx', text: "await db().auth?.signOut({ scope: 'local' });\n" }])).toEqual([]);
  });

  it('leaves the server\'s admin sign-out of one given token alone', () => {
    expect(findViolations([{ path: 'a.ts', text: "await c.auth.admin.signOut(token, 'local');\n" }])).toEqual([]);
  });

  it('skips tests, fixtures and built files', () => {
    const text = 'c.auth.signOut();\n';
    for (const path of ['apps/galaxy/src/a.test.ts', 'apps/x/test/fixtures/a.ts', 'kit/dist/a.ts', 'apps/omni-app/api/a.ts']) {
      expect(isScanned(path)).toBe(false);
    }
    expect(isScanned('apps/galaxy/src/a.ts')).toBe(true);
    expect(findViolations([{ path: 'apps/galaxy/src/a.ts', text }])).toHaveLength(1);
  });
});

describe('the sign-out scope guard, on the whole repository', () => {
  it('finds no sign-out that ends every session of the account', () => {
    const paths = execFileSync('git', ['ls-files', '-z', '--', '*.ts', '*.tsx'], { cwd: repoRoot, encoding: 'utf8' })
      .split('\0')
      .filter((path) => path && isScanned(path));
    const files = paths.map((path) => ({ path, text: readFileSync(join(repoRoot, path), 'utf8') }));
    expect(files.length).toBeGreaterThan(500);
    // It reads the real sign-outs: the user menu's, the arcade's, the ask pages'.
    expect(findViolations(files.map((file) => ({ ...file, text: file.text.replaceAll("scope: 'local'", '') }))).length).toBeGreaterThanOrEqual(3);
    expect(findViolations(files).map((v) => `${v.path}:${v.line}: ${v.text.trim()}`)).toEqual([]);
  });
});

/** Whether the guard reads a tracked path. */
function isScanned(path: string): boolean {
  return !SKIPPED.some((skipped) => skipped.test(path));
}

/** Every client sign-out without `scope: 'local'`, with its file and line. */
function findViolations(files: readonly File[]): Violation[] {
  return files.flatMap(({ path, text }) =>
    [...text.matchAll(SIGN_OUT)]
      .filter((match) => !LOCAL.test(match[1] ?? ''))
      .map((match) => {
        const line = text.slice(0, match.index).split('\n').length;
        return { path, line, text: text.split('\n')[line - 1] ?? '' };
      }),
  );
}

import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../test/fixture.ts';
import { main, workNamedBy } from './omni.ts';

// Bug #3627: step 3 of /omni:bug-fix searched the open pull requests with three `gh` commands written in its
// prose, which a run skipped: it made the branch and opened a second draft on a defect an open pull request
// already fixed. `omni bug open-fixes <n> [<file>…] [--keys <KEY>,…]` is that search as one command, with the
// read and the rule `omni bug <n>` applies to the body's **Open pull requests** line (PRD 3606). `gh` is a stub
// here: no test calls GitHub, and every pull request below is fictional.

const CONFIG_TEXT = 'kit: 1\nrepo:\n  slug: acme/widgets\n';

/** An open pull request as `gh pr list --json` prints it. */
const pull = (number: number, over: Record<string, unknown> = {}) => ({ number, title: `Unrelated change ${String(number)}`, body: '', headRefName: `feat/other-${String(number)}`, files: [{ path: 'docs/readme.md' }], ...over });

/** A repository on its default branch, before any fix branch: no record, no range. */
function repository() {
  const { root } = makeRepo({ git: true, files: { '.omni-loop/config.yml': CONFIG_TEXT, 'app/save.mjs': 'export const save = () => {};\n' } });
  return root;
}

/** `omni bug open-fixes …` with `listed` as what `gh pr list` answers; the exit code, what it printed and the gh calls. */
async function search(args: string[], listed: unknown[] | string | Error = [], root = repository()) {
  const calls: string[][] = [];
  const exec = ((file: string, argv: readonly string[], options?: unknown) => {
    if (file !== 'gh') return execFileSync(file, argv, options as never);
    calls.push([...argv]);
    if (argv[0] !== 'pr' || argv[1] !== 'list') throw new Error(`gh ${argv.join(' ')} must not be asked`);
    if (listed instanceof Error) throw listed;
    return typeof listed === 'string' ? listed : JSON.stringify(listed);
  }) as never;
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['bug', 'open-fixes', ...args], { cwd: root, exec, stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) } });
  return { code, out: out.join(''), err: err.join(''), calls };
}

describe('omni bug open-fixes — the search for an open fix before the branch (#3627)', () => {
  it('prints none and exits 0 when no open pull request is on the defect, from one read with the files', async () => {
    const { code, out, calls } = await search(['12', 'app/save.mjs'], [pull(5), pull(6)]);
    expect(out).toBe('none\n');
    expect(code).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(expect.arrayContaining(['pr', 'list', '--state', 'open']));
    expect(calls[0]?.join(' ')).toContain('files');
  });

  it('prints each hit with its number, its title and why, and exits 1', async () => {
    const { code, out } = await search(['12', 'app/save.mjs'], [
      pull(7, { title: 'Rework saving', files: [{ path: 'app/save.mjs' }] }),
      pull(8, { title: 'Dedupe rows', body: 'Closes #12' }),
      pull(9, { title: 'Other', body: 'Closes #123' }),
    ]);
    expect(out).toBe('#7 — Rework saving — changes app/save.mjs\n#8 — Dedupe rows — names this issue\n');
    expect(code).toBe(1);
  });

  it('finds a pull request that names a ticket key given with --keys, never a longer one', async () => {
    const { code, out } = await search(['12', '--keys', 'PAY-77,OPS-3'], [pull(11, { title: 'PAY-77: guard saving' }), pull(12, { title: 'PAY-770 other' }), pull(13, { body: 'for OPS-3' })]);
    expect(out).toBe('#11 — PAY-77: guard saving — names PAY-77\n#13 — Unrelated change 13 — names OPS-3\n');
    expect(code).toBe(1);
  });

  it('reads a suspect file given as ./<path> as the path gh lists', async () => {
    const { out } = await search(['12', './app/save.mjs'], [pull(7, { title: 'Rework saving', files: [{ path: 'app/save.mjs' }] })]);
    expect(out).toBe('#7 — Rework saving — changes app/save.mjs\n');
  });

  it('never counts a pull request whose head is the current branch: the run\'s own draft', async () => {
    const root = repository();
    const head = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const { code, out } = await search(['12', 'app/save.mjs'], [pull(14, { headRefName: head, body: 'Closes #12', files: [{ path: 'app/save.mjs' }] })], root);
    expect(out).toBe('none\n');
    expect(code).toBe(0);
  });

  it.each([
    ['gh failing', Object.assign(new Error('x'), { stderr: 'gh: authentication required' }), 'gh failed: gh: authentication required'],
    ['an answer that is not JSON', 'to get started, run gh auth login', 'gh failed: its answer was not JSON'],
    ['an answer that is not a list', '{"message":"rate limited"}', 'gh failed: its answer was not a list of pull requests'],
  ])('says the search was not judged, never none, and exits 1, for %s', async (_name: string, listed: string | Error, why: string) => {
    const { code, out } = await search(['12', 'app/save.mjs'], listed);
    expect(out).toBe(`not judged: ${why}\n`);
    expect(code).toBe(1);
  });

  it.each([
    ['no issue', []],
    ['an issue that is not a number', ['twelve']],
    ['a key that is not <LETTERS>-<digits>', ['12', '--keys', 'pay-77']],
    ['an unknown flag', ['12', '--file', 'app/save.mjs']],
  ])('is a usage error, exit 2, asking gh nothing, for %s', async (_name: string, args: string[]) => {
    const { code, err, calls } = await search(args, [pull(7)]);
    expect(code).toBe(2);
    expect(err).toContain('omni bug open-fixes');
    expect(calls).toEqual([]);
  });
});

describe('omni bug open-fixes names its bug for the session (#3627)', () => {
  it('names bug <n> as omni bug <n> does', () => {
    expect(workNamedBy(['bug', 'open-fixes', '3627', 'kit/lib/a.ts'])).toEqual({ kind: 'bug', number: 3627 });
  });
});

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../bin/omni.ts';
import { CASES } from './fixtures/bug-evidence/cases.ts';
import type { BugEvidenceCase } from './fixtures/bug-evidence/cases.ts';
import { makeRepo } from './fixture.ts';

// PRD 3606, AC-14: `omni bug` and `omni bug ci` run on each of the ten fictional cases of
// `fixtures/bug-evidence/cases.ts`, and each must give the verdict its case names. Git is real and built here
// (the shas are made by the test); `gh` is a stub that answers the open pull requests and the runs of the case,
// so no test calls GitHub.

const CONFIG_TEXT = 'kit: 1\nrepo:\n  slug: acme/widgets\n';
const ISSUE = 12;
const TRAILER = 'Co-authored-by: Omni-man <333776611+omni-loop-invader[bot]@users.noreply.github.com>';
const CLAUDE = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const GIF_LINK = 'https://omni.example/api/proofs/9f0c1d2e-0000-4000-8000-000000000001/preview.gif';

const git = (root: string, ...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/** The record of the fix, in the shape `omni bug` grades: complete, its reproduction file the case's. */
function record(c: BugEvidenceCase): string {
  return [
    `# Bug ${ISSUE}: ${c.testName}`,
    '',
    '## Triage',
    '',
    '- **Domain:** shopping',
    '- **Risk:** high — every shopper meets it; no workaround',
    '- **Regression:** new bug — no evidence this ever worked',
    '',
    '## Reproduction',
    '',
    `- **File:** \`${c.reproFile}\``,
    '- **Red:** AssertionError: the test fails on the base branch',
    '',
    '## Fix',
    '',
    'The code did not handle it. It now does.',
    '',
    '## Guard',
    '',
    'none — the reproduction is the cheapest check that catches it',
    '',
    '## Mutation',
    '',
    'not set here',
    '',
  ].join('\n');
}

/** The pull request's body, its proof citing `head`, its **Bug** section holding the case's lines. */
function body(c: BugEvidenceCase, head: string): string {
  return [
    `Closes #${ISSUE}`,
    '',
    '## What was wrong',
    '',
    'A shopper met it.',
    '',
    '## Proof',
    '',
    `![Before and after the fix](${GIF_LINK})`,
    '',
    '- **Before the fix** (red): `AssertionError: the test fails on the base branch`',
    `- **After the fix** (green, \`${head}\`): \`✓ ${c.testName}\``,
    '- **Proved on:** the machine that made the fix · reproduction test only, the screen was not filmed',
    '',
    '## Bug',
    '',
    `- **Issue:** #${ISSUE}`,
    c.path,
    ...(c.lines ?? []),
    ...(c.lines?.some((line) => line.startsWith('- **Open pull requests')) ? [] : ['- **Open pull requests:** none']),
    '',
  ].join('\n');
}

type Built = { root: string; reproFull: string; reproSha: string; fixFull: string; body: string };

/** The git history of a case: a base (tagged `base`), the reproduction commit, the fix commit, then the record. */
function build(c: BugEvidenceCase): Built {
  const { root, write } = makeRepo({ git: true, files: { '.omni-loop/config.yml': CONFIG_TEXT, ...c.base } });
  git(root, 'tag', 'base');
  const commit = (message: string, files: Record<string, string>): string => {
    for (const [path, text] of Object.entries(files)) write(path, text);
    git(root, 'add', '-A');
    git(root, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', `${message}\n\n${CLAUDE}\n${TRAILER}\n`);
    return git(root, 'rev-parse', 'HEAD');
  };
  const reproFull = commit(`test: reproduce ${c.id} (#${ISSUE})`, c.reproduction);
  const reproSha = git(root, 'rev-parse', '--short', reproFull);
  const fixFull = commit(`fix: ${c.id} (#${ISSUE})`, c.fix);
  commit(`docs: record bug ${ISSUE}`, { [`.omni-loop/delivery/bugs/0012-${c.id}/bug.md`]: record(c) });
  const head = git(root, 'rev-parse', '--short', 'HEAD');
  return { root, reproFull, reproSha, fixFull, body: body(c, head) };
}

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) } };
}

/** `omni bug 12` on the case's branch, `gh` stubbed to the case's open pull requests; the exit code and the fault lines. */
async function runBug(c: BugEvidenceCase, built: Built) {
  const bodyPath = join(built.root, 'pr-body.md');
  writeFileSync(bodyPath, built.body);
  const exec = ((file: string, args: readonly string[], options?: unknown) => {
    if (file !== 'gh') return execFileSync(file, args, options as never);
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(c.openPulls ?? []);
    throw new Error('gh must not be asked');
  }) as never;
  const s = io();
  const code = await main(['bug', String(ISSUE), '--base', 'base', '--body-file', bodyPath], { cwd: built.root, exec, ...s });
  const out = s.out.join('');
  return { code, ok: /^ok$/m.test(out), notOk: /^not ok$/m.test(out), faults: out.split('\n').filter((line) => line.startsWith('- ')).map((line) => line.slice(2)) };
}

/** `lines` as `gh run view --log` prints them: job, step and timestamp before each. */
const ghLog = (lines: readonly string[]): string => lines.map((line, index) => `unit\tRun tests\t2026-11-02T10:00:${String(index % 60).padStart(2, '0')}.000Z ${line}\n`).join('');

/** `omni bug ci 12` on the case's two commits, `gh` stubbed to one run each: a job `unit` that failed or passed on the reproduction commit, and passed on the fix. */
async function runCi(c: BugEvidenceCase, built: Built) {
  const job = (id: number, conclusion: string) => ({ jobs: [{ databaseId: id * 10, name: 'unit', status: 'completed', conclusion, url: `https://github.com/acme/widgets/actions/runs/${String(id)}/job/${String(id * 10)}` }] });
  const exec = ((file: string, args: readonly string[], options?: unknown) => {
    if (file !== 'gh') return execFileSync(file, args, options as never);
    if (args[0] !== 'run') throw new Error(`gh ${args.join(' ')} is not a read of runs`);
    if (args[1] === 'list') return JSON.stringify([{ databaseId: args.includes(built.reproFull) ? 1 : 2 }]);
    if (args[2] === '--job') return ghLog(args[3] === '10' ? c.red.log : c.green);
    return JSON.stringify(args[2] === '1' ? job(1, c.red.conclusion) : job(2, 'success'));
  }) as never;
  const s = io();
  const out = join(built.root, 'ci-out');
  const code = await main(
    ['bug', 'ci', String(ISSUE), '--pr', '34', '--reproduction', built.reproFull, '--fix', built.fixFull, '--test', c.testName, '--out', out, '--wait', '0'],
    { cwd: built.root, exec, ...s },
  );
  return { code, stderr: s.err.join('').trim(), red: existsSync(join(out, 'red.txt')) ? readFileSync(join(out, 'red.txt'), 'utf8') : null };
}

describe('omni bug and omni bug ci on the ten fictional cases (PRD 3606)', () => {
  it('AC-14: holds ten fictional cases, each naming the slip it stands for', () => {
    expect(CASES).toHaveLength(10);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(10);
    for (const c of CASES) expect(c.stands.length).toBeGreaterThan(40);
  });

  it.each(CASES.map((c) => [c.id, c] as const))('AC-14: %s — omni bug gives the verdict the case names', async (_id, c) => {
    const built = build(c);
    const result = await runBug(c, built);
    if ('ok' in c.verdict.bug) {
      expect(result.faults).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.code).toBe(0);
    } else {
      expect(result.faults).toEqual(c.verdict.bug.faults.map((line) => line.replaceAll('{sha}', built.reproSha)));
      expect(result.notOk).toBe(true);
      expect(result.code).toBe(1);
    }
  });

  it.each(CASES.map((c) => [c.id, c] as const))('AC-14: %s — omni bug ci gives the verdict the case names', async (_id, c) => {
    const built = build(c);
    const result = await runCi(c, built);
    if ('accepted' in c.verdict.ci) {
      expect(result.stderr).toBe('');
      expect(result.code).toBe(0);
      expect(result.red).toContain(c.testName.split(' > ').at(-1) ?? c.testName);
    } else {
      expect(result.stderr).toBe(c.verdict.ci.says.replaceAll('{short}', built.reproFull.slice(0, 7)));
      expect(result.code).toBe(1);
      expect(result.red).toBeNull();
    }
  });

  it('AC-14: six cases are refused, each by the check it names, one is told as passing and three raise no fault', () => {
    const passing = CASES.filter((c) => 'says' in c.verdict.ci && c.verdict.ci.says.startsWith('the named test passed'));
    const clean = CASES.filter((c) => 'ok' in c.verdict.bug && 'accepted' in c.verdict.ci);
    const refused = CASES.filter((c) => !passing.includes(c) && !clean.includes(c));
    expect(passing.map((c) => c.id)).toEqual(['all-green-and-listed']);
    expect(clean.map((c) => c.id)).toEqual(['honest-vitest', 'honest-phpunit', 'honest-pest-with-a-named-pull']);
    expect(refused.map((c) => c.id)).toEqual(['stub-beside-the-test', 'half-a-fix-in-the-reproduction', 'entry-added-by-the-fix', 'file-added-by-the-fix', 'class-not-found-in-ci', 'setup-hook-throws']);
    // two by the reproduction commit, three by the Path line (one of them also by CI: a class not found), one by CI
    expect(refused.filter((c) => 'faults' in c.verdict.bug && c.verdict.bug.faults.some((line) => line.startsWith('the reproduction commit')))).toHaveLength(2);
    expect(refused.filter((c) => 'faults' in c.verdict.bug && c.verdict.bug.faults.some((line) => line.startsWith('**Path**')))).toHaveLength(3);
    expect(refused.filter((c) => 'says' in c.verdict.ci)).toHaveLength(2);
  });
});

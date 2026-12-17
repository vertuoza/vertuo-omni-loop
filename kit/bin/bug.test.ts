import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readRun } from '../lib/proof/run.ts';
import { makeRepo } from '../test/fixture.ts';
import { main } from './omni.ts';

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) } };
}

const CONFIG_TEXT = 'kit: 1\nrepo:\n  slug: acme/widgets\n';
const ISSUE = 12;
const DIR = '.omni-loop/delivery/bugs/0012-double-save';
const RECORD = `${DIR}/bug.md`;
const REPRO = 'app/save.test.mjs';
const TRAILER = 'Co-authored-by: Omni-man <333776611+omni-loop-invader[bot]@users.noreply.github.com>';
const CLAUDE = 'Co-Authored-By: Claude <noreply@anthropic.com>';

/** The production file the reproduction enters by: on the base branch, before any fix (PRD 3606). */
const SAVE_SOURCE = ['export function save(rows, row) {', '  rows.push(row);', '  return rows;', '}', ''].join('\n');
const PATH_LINE = '- **Path:** the reproduction enters at `save` (`app/save.mjs`), on origin/main before the fix';

const SECTIONS = {
  Triage: [
    '- **Domain:** saving',
    '- **Risk:** high — every user who saves twice gets a duplicate row; no workaround',
    '- **Regression:** new bug — no evidence this ever worked',
  ].join('\n'),
  Reproduction: [`- **File:** \`${REPRO}\``, '- **Red:** AssertionError: expected 2 to be 1'].join('\n'),
  Fix: 'The save handler did not check for an existing row. It now updates the row it finds.',
  Guard: 'none — the reproduction is the cheapest check that catches it',
  Mutation: 'not set here',
};

/** A `bug.md`, built from `SECTIONS` with any section replaced (a string) or left out (`null`). */
function record(overrides: Record<string, string | null> = {}) {
  const sections = { ...SECTIONS, ...overrides };
  const parts = ['# Bug 12: saving twice duplicates the row', ''];
  for (const [name, body] of Object.entries<string | null>(sections)) {
    if (body === null) continue;
    parts.push(`## ${name}`, '', body, '');
  }
  return parts.join('\n');
}

/** Commits everything, signed as a skill signs it unless `signed` is false. Returns the short sha. */
function commit(root: string, message: string, { signed = true } = {}) {
  const text = signed ? `${message}\n\n${CLAUDE}\n${TRAILER}\n` : message;
  execFileSync('git', ['add', '-A'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', text], { cwd: root, stdio: 'ignore' });
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
}

/** A repository whose config is already committed (`base`), standing in for the default branch. */
function setup(configText = CONFIG_TEXT, files = {}) {
  const { root, write } = makeRepo({ git: true, files: { '.omni-loop/config.yml': configText, 'app/save.mjs': SAVE_SOURCE, ...files } });
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return { root, write, base };
}

/** A fix branch: the reproduction added and a record, both committed. */
function fixBranch({ bug = record(), configText, signed }: { bug?: string; configText?: string; signed?: boolean } = {}) {
  const repo = setup(configText);
  repo.write(REPRO, "it('saves once', () => {});\n");
  repo.write(RECORD, bug);
  const sha = commit(repo.root, 'fix(app): saving twice keeps one row (#12)', { signed });
  return { ...repo, sha };
}

const GIF_LINK = 'https://omni.example/api/proofs/9f0c1d2e-0000-4000-8000-000000000001/preview.gif';
const PROOF = [
  `![Before and after the fix](${GIF_LINK})`,
  '',
  '- **Before the fix** (red): `AssertionError: expected 2 to be 1`',
  '- **After the fix** (green, `a1b2c3d`): `✓ saves once`',
  '- **Proved on:** the machine that made the fix · reproduction test only, the screen was not filmed',
].join('\n');
const NO_PATH = '- the body has no **Path** line';
const NOT_FILMED_LEVELS = 'A: no bug-fix.proof hook; B: job e2e skipped; C: red not proven here';

/** A pull request body in the skill's shape, its `## Proof` section replaced (a string) or left out (`null`). */
function prBody(proof: string | null = PROOF) {
  const proofSection = proof === null ? [] : ['## Proof', '', proof, ''];
  return ['Closes #12', '', '## What was wrong', '', 'Saving twice wrote two rows.', '', ...proofSection, '## Bug', '', '- **Issue:** #12', PATH_LINE, ''].join('\n');
}

const bodies = mkdtempSync(join(tmpdir(), 'omni-bug-body-'));
afterAll(() => {
  rmSync(bodies, { recursive: true, force: true });
});

/** A file holding `text`, outside every repository: what `--body-file` names. */
function bodyFile(text: string) {
  const path = join(bodies, `body-${readdirSync(bodies).length}.md`);
  writeFileSync(path, text);
  return path;
}

/** `text` with the commit its proof cites (`a1b2c3d`) made the head of `root` (and `HEAD_SHA` its full sha). */
function headed(text: string, root: string) {
  const full = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  return text.replaceAll('a1b2c3d', full.slice(0, 7)).replaceAll('HEAD_SHA', full);
}

/** The open pull requests `omni bug` lists again (PRD 3606): none, unless a test says otherwise. */
const isPullList = (file: string, args: readonly string[]) => file === 'gh' && args[0] === 'pr' && args[1] === 'list';

async function run(root: string, base: string, issue: number | string = ISSUE, given?: string[]) {
  // By default the body proven at the branch's head, so that tests grade the branch and not the proof.
  const extra = given ?? ['--body-file', bodyFile(headed(prBody(), root))];
  const s = io();
  // A `## Fixes` row's pull request (PRD 2741) is at the local HEAD; the open pull requests are none; any other gh call fails.
  const exec = ((file: string, args: readonly string[], options?: unknown) => {
    if (file !== 'gh') return execFileSync(file, args, options as never);
    if (isPullList(file, args)) return '[]';
    if (!args.includes('--repo')) throw new Error('gh must not be asked');
    return JSON.stringify({ headRefOid: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() });
  }) as never;
  const code = await main(['bug', String(issue), '--base', base, ...extra], { cwd: root, exec, ...s });
  return { code, out: s.out.join(''), err: s.err.join('') };
}

/** The lines after `not ok` that name a failed check. */
function failures(out: string) {
  return out.split('\n').filter((line: string) => line.startsWith('- '));
}

/** Runs `omni bug` and expects `not ok`, exit 1, with exactly one failure line; returns it. */
async function onlyFailure(root: string, base: string) {
  const { code, out } = await run(root, base);
  expect(code).toBe(1);
  expect(out).toMatch(/^not ok$/m);
  expect(failures(out)).toHaveLength(1);
  return failures(out)[0];
}

describe('omni bug', () => {
  it('is ok, exit 0, for one folder holding a complete bug.md whose reproduction the branch adds, every commit signed', async () => {
    const { root, base } = fixBranch();
    const { code, out } = await run(root, base);
    expect(code).toBe(0);
    expect(out).toMatch(/^ok$/m);
    expect(out).not.toMatch(/not ok/);
    expect(failures(out)).toEqual([]);
  });

  describe('## Still open (PRD 2739)', () => {
    const POINT = 'The retry loop never stops.';
    const FOLLOW_UP = (source: string, text: string) => `---\nsource: ${source}\ndate: 2026-11-12\n---\n\n${text}\n`;
    const FILE = '.omni-loop/delivery/follow-ups/2026-11-12-the-retry-loop-never-stops.md';

    it('is not ok, naming the bullet and the command, when a point has no follow-up file', async () => {
      const { root, base } = fixBranch({ bug: record({ 'Still open': `- ${POINT}` }) });
      const { code, out } = await run(root, base);
      expect(code).toBe(1);
      expect(failures(out)).toEqual([
        `- ${RECORD}: "${POINT}" is still open but has no follow-up: omni follow-up add --source 'bug #12' --text '${POINT}'`,
      ]);
    });

    it('is ok once the file of source bug #12 holds the same text, whitespace collapsed', async () => {
      const { root, base, write } = fixBranch({ bug: record({ 'Still open': `- The retry loop\n  never stops.` }) });
      write(FILE, FOLLOW_UP('bug #12', POINT));
      expect((await run(root, base)).code).toBe(0);
    });

    it('is not ok when the file is of another bug', async () => {
      const { root, base, write } = fixBranch({ bug: record({ 'Still open': `- ${POINT}` }) });
      write(FILE, FOLLOW_UP('bug #13', POINT));
      expect((await run(root, base)).code).toBe(1);
    });

    it('is ok with the one line none, or without the section', async () => {
      const none = fixBranch({ bug: record({ 'Still open': 'none' }) });
      expect((await run(none.root, none.base)).code).toBe(0);
      const absent = fixBranch();
      expect((await run(absent.root, absent.base)).code).toBe(0);
    });
  });

  it('passes the guard and mutation lines a repository without either writes', async () => {
    const { root, base } = fixBranch({ bug: record({ Guard: 'none — no cheaper check fits', Mutation: 'not set here' }) });
    expect((await run(root, base)).code).toBe(0);
  });

  it('passes a red line that says red was not proven here', async () => {
    const reproduction = `- **File:** \`${REPRO}\`\n- **Red:** Red not proven here — the test needs a database; CI is the proof`;
    const { root, base } = fixBranch({ bug: record({ Reproduction: reproduction }) });
    expect((await run(root, base)).code).toBe(0);
  });

  it('passes a reproduction the branch changes rather than adds', async () => {
    const { root, write, base } = setup(CONFIG_TEXT, { [REPRO]: "it('old', () => {});\n" });
    write(REPRO, "it('saves once', () => {});\n");
    write(RECORD, record());
    commit(root, 'fix(app): saving twice keeps one row (#12)');
    expect((await run(root, base)).code).toBe(0);
  });

  it('is not ok when no folder is there for the issue', async () => {
    const { root, write, base } = setup();
    write('.omni-loop/delivery/bugs/0013-other/bug.md', record());
    commit(root, 'fix(app): other');
    expect(await onlyFailure(root, base)).toMatch(/no folder .*\.omni-loop\/delivery\/bugs\/0012-/);
  });

  it('is not ok when two folders are there for the issue', async () => {
    const { root, write, base } = fixBranch();
    write('.omni-loop/delivery/bugs/0012-other/bug.md', record());
    commit(root, 'docs: another record (#12)');
    const line = await onlyFailure(root, base);
    expect(line).toMatch(/2 folders/);
    expect(line).toContain('0012-other');
    expect(line).toContain('0012-double-save');
  });

  it('is not ok when the folder holds no bug.md', async () => {
    const { root, write, base } = setup();
    write(REPRO, "it('saves once', () => {});\n");
    write(`${DIR}/notes.md`, 'notes\n');
    commit(root, 'fix(app): saving twice keeps one row (#12)');
    expect(await onlyFailure(root, base)).toBe(`- ${RECORD}: missing.`);
  });

  it.each(['Triage', 'Reproduction', 'Fix', 'Guard', 'Mutation'])('is not ok when the %s section is missing', async (name: string) => {
    const { root, base } = fixBranch({ bug: record({ [name]: null }) });
    expect(await onlyFailure(root, base)).toBe(`- ${RECORD}: no "## ${name}" section.`);
  });

  it.each(['Triage', 'Reproduction', 'Fix', 'Guard', 'Mutation'])('is not ok when the %s section is empty', async (name: string) => {
    const { root, base } = fixBranch({ bug: record({ [name]: '' }) });
    expect(await onlyFailure(root, base)).toBe(`- ${RECORD}: the "## ${name}" section is empty.`);
  });

  it('is not ok when the risk is not one of the four levels', async () => {
    const triage = SECTIONS.Triage.replace('**Risk:** high', '**Risk:** severe');
    const { root, base } = fixBranch({ bug: record({ Triage: triage }) });
    const line = await onlyFailure(root, base);
    expect(line).toMatch(/risk "severe"/);
    expect(line).toMatch(/critical, high, medium or low/);
  });

  it('is not ok when the triage names no risk', async () => {
    const triage = SECTIONS.Triage.split('\n').filter((l) => !l.includes('Risk')).join('\n');
    const { root, base } = fixBranch({ bug: record({ Triage: triage }) });
    expect(await onlyFailure(root, base)).toMatch(/no \*\*Risk:\*\* line/);
  });

  it('is not ok when the reproduction has no File: line', async () => {
    const { root, base } = fixBranch({ bug: record({ Reproduction: '- **Red:** AssertionError: expected 2 to be 1' }) });
    expect(await onlyFailure(root, base)).toMatch(/no \*\*File:\*\* line/);
  });

  it('is not ok when the reproduction file does not exist', async () => {
    const reproduction = SECTIONS.Reproduction.replace(REPRO, 'app/gone.test.mjs');
    const { root, base } = fixBranch({ bug: record({ Reproduction: reproduction }) });
    expect(await onlyFailure(root, base)).toBe(`- ${RECORD}: the reproduction app/gone.test.mjs does not exist.`);
  });

  it('is not ok when the branch does not change the reproduction file', async () => {
    const { root, write, base } = setup(CONFIG_TEXT, { [REPRO]: "it('saves once', () => {});\n" });
    write(RECORD, record());
    commit(root, 'fix(app): saving twice keeps one row (#12)');
    expect(await onlyFailure(root, base)).toMatch(new RegExp(`the reproduction ${REPRO} is not changed on this branch`));
  });

  it('is not ok when the Red: line is empty', async () => {
    const { root, base } = fixBranch({ bug: record({ Reproduction: `- **File:** \`${REPRO}\`\n- **Red:**` }) });
    expect(await onlyFailure(root, base)).toMatch(/empty \*\*Red:\*\* line/);
  });

  it('is not ok when the reproduction has no Red: line', async () => {
    const { root, base } = fixBranch({ bug: record({ Reproduction: `- **File:** \`${REPRO}\`` }) });
    expect(await onlyFailure(root, base)).toMatch(/no \*\*Red:\*\* line/);
  });

  it('is not ok, naming the unsigned commit', async () => {
    const { root, base, sha } = fixBranch({ signed: false });
    expect(await onlyFailure(root, base)).toBe(`- unsigned: ${sha} fix(app): saving twice keeps one row (#12) has no "${TRAILER}" line.`);
  });

  it('does not check the signature with signature: null', async () => {
    const { root, base } = fixBranch({ configText: `${CONFIG_TEXT}signature: null\n`, signed: false });
    expect((await run(root, base)).code).toBe(0);
  });

  it('reads the delivery folder the config names', async () => {
    const { root, write, base } = setup(`${CONFIG_TEXT}paths:\n  delivery: work\n`);
    write(REPRO, "it('saves once', () => {});\n");
    write('work/bugs/0012-double-save/bug.md', record());
    commit(root, 'fix(app): saving twice keeps one row (#12)');
    expect((await run(root, base)).code).toBe(0);
  });

  it('refuses a --base that does not resolve, exit 2', async () => {
    const { root } = setup();
    const { code, err } = await run(root, 'nope-ref');
    expect(code).toBe(2);
    expect(err).toMatch(/nope-ref/);
  });

  it('refuses an issue that is not a positive integer, exit 2', async () => {
    const { root, base } = setup();
    expect((await run(root, base, 'twelve')).code).toBe(2);
  });

  it('exits 2 outside an installed repository', async () => {
    const root = mkdtempSync(join(tmpdir(), 'omni-bare-'));
    const s = io();
    expect(await main(['bug', String(ISSUE)], { cwd: root, ...s })).toBe(2);
  });
});

const PLAN_CONFIG = [
  'kit: 1',
  'repo:',
  '  slug: acme/plan',
  'plan:',
  '  targets:',
  '    - repo: acme/backend',
  '      role: back-end',
  '      knowledge: own',
  '    - repo: acme/frontend',
  '      role: front-end',
  '      knowledge: none',
  '',
].join('\n');

const FIXES_HEADER = ['| order | repository | pull request | what changes |', '| --- | --- | --- | --- |'];
const BACKEND_ROW = '| 1 | backend | acme/backend#41 | restore the total field |';
const FRONTEND_ROW = '| 2 | frontend | https://github.com/acme/frontend/pull/7 | read the total again |';

/** A multi-target record (PRD 1118): `## Fixes` and one line per target, any section replaced or left out. */
function multiRecord(rows: string[] = [BACKEND_ROW, FRONTEND_ROW], overrides: Record<string, string | null> = {}) {
  return record({
    Reproduction: [
      '- **backend:** `tests/TotalTest.php` — red: Failed asserting that null is 120',
      '- **frontend:** CI run https://github.com/acme/frontend/actions/runs/9 — red: total is undefined',
    ].join('\n'),
    Guard: ['- **backend:** none — the reproduction is the guard', '- **frontend:** a contract test on the total'].join('\n'),
    Mutation: ['- **backend:** Mutation: not run in a target', '- **frontend:** Mutation: not run in a target'].join('\n'),
    Fixes: [...FIXES_HEADER, ...rows].join('\n'),
    ...overrides,
  });
}

/** A plan repository's record branch: only bug.md, committed, no reproduction file here. */
function recordBranch(bug = multiRecord(), configText = PLAN_CONFIG) {
  const repo = setup(configText);
  repo.write(RECORD, bug);
  commit(repo.root, 'docs(delivery): the record of bug #12 across the targets (#12)');
  return repo;
}

/** Runs `omni bug` and expects `not ok`, exit 1; returns every failure line. */
async function allFailures(root: string, base: string) {
  const { code, out } = await run(root, base);
  expect(code).toBe(1);
  expect(out).toMatch(/^not ok$/m);
  return failures(out);
}

describe('omni bug — the reproduction commit holds tests only (PRD 3606)', () => {
  /** A branch whose reproduction commit adds the reproduction and `extra`, then a commit holding the record. */
  function withReproduction(extra: Record<string, string>, configText = CONFIG_TEXT) {
    const repo = setup(configText);
    repo.write(REPRO, "it('saves once', () => {});\n");
    for (const [path, text] of Object.entries(extra)) repo.write(path, text);
    const sha = commit(repo.root, 'test(app): reproduce saving twice (#12)');
    repo.write(RECORD, record());
    commit(repo.root, 'fix(app): saving twice keeps one row (#12)');
    return { ...repo, sha };
  }

  it('AC-1: refuses a reproduction commit that also changes a production file', async () => {
    const { root, base, sha } = withReproduction({ 'app/save.mjs': 'export const save = () => {};\n' });
    const { code, out } = await run(root, base);
    expect(code).toBe(1);
    expect(out).toMatch(/^not ok$/m);
    expect(failures(out)).toEqual([`- the reproduction commit ${sha} changes app/save.mjs, which is not a test file: commit the reproduction alone, then the fix`]);
  });

  it('adds no fault for a reproduction commit of test paths only', async () => {
    const { root, base } = withReproduction({ 'app/fixtures/rows.json': '[]\n', 'features/save.feature': 'Feature: save\n' });
    const { code, out } = await run(root, base);
    expect(failures(out)).toEqual([]);
    expect(code).toBe(0);
  });

  it('AC-2: reads bug.testPaths as the repository\'s own test paths', async () => {
    const config = `${CONFIG_TEXT}bug:\n  testPaths:\n    - checks/**\n`;
    const { root, base } = withReproduction({ 'checks/quote.sql': 'select 1;\n' }, config);
    const { code, out } = await run(root, base);
    expect(failures(out)).toEqual([]);
    expect(code).toBe(0);
  });

  it('refuses a bug.testPaths that is not a list, naming the key', async () => {
    const { root, base } = withReproduction({}, `${CONFIG_TEXT}bug:\n  testPaths: checks/**\n`);
    const { code, err, out } = await run(root, base);
    expect(code).not.toBe(0);
    expect(err + out).toContain('testPaths');
  });
});

describe('omni bug, a record with ## Fixes (PRD 1118)', () => {
  it('is ok for rows in order 1..k naming plan.targets repositories and their PRs, one line per target, no reproduction on the branch', async () => {
    const { root, base } = recordBranch();
    const { code, out } = await run(root, base);
    expect(out).toMatch(/^ok$/m);
    expect(code).toBe(0);
  });

  it('reads a row naming the repository by its full slug and its PR as #n, and a line keyed by the slug', async () => {
    const bug = multiRecord(['| 1 | `acme/backend` | #41 | restore the total |'], {
      Reproduction: '- **acme/backend:** `tests/TotalTest.php` — red: null is 120',
      Guard: '- **acme/backend:** none',
    });
    const { root, base } = recordBranch(bug);
    expect((await run(root, base)).code).toBe(0);
  });

  it('is not ok, naming the row, for a repository not in plan.targets', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW, '| 2 | mobile | acme/mobile#3 | x |']));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2: mobile is not a repository of plan.targets.`]);
  });

  it('is not ok, naming the row, for a row without a pull request', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW, '| 2 | frontend | — | read the total |']));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2 (acme/frontend): no pull request.`]);
  });

  it('is not ok, naming the row, for a pull request in another repository', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW, '| 2 | frontend | acme/backend#42 | x |']));
    expect(await allFailures(root, base)).toEqual([
      `- ${RECORD}: Fixes row 2 (acme/frontend): the pull request acme/backend#42 is not in acme/frontend.`,
    ]);
  });

  it('is not ok, naming the row, for a gap in the order', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW, FRONTEND_ROW.replace('| 2 |', '| 3 |')]));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2 (acme/frontend): order 3, where 2 is next.`]);
  });

  it('is not ok, naming the row, for a repeat in the order', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW, FRONTEND_ROW.replace('| 2 |', '| 1 |')]));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2 (acme/frontend): order 1 repeats an earlier row; 2 is next.`]);
  });

  it('is not ok, naming the row, for an order that is not a number', async () => {
    const { root, base } = recordBranch(multiRecord([BACKEND_ROW.replace('| 1 |', '| first |'), FRONTEND_ROW]));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 1 (acme/backend): order "first", where 1 is next.`]);
  });

  it.each([
    ['Reproduction', '- **backend:** `tests/TotalTest.php` — red: null is 120'],
    ['Guard', '- **backend:** none'],
  ])('is not ok, naming the row, for a target missing its %s line', async (name: string, lines: string) => {
    const { root, base } = recordBranch(multiRecord(undefined, { [name]: lines }));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2 (acme/frontend): the ${name} has no **frontend:** line.`]);
  });

  it('is not ok for an empty per-target line', async () => {
    const { root, base } = recordBranch(multiRecord(undefined, { Guard: '- **backend:** none\n- **frontend:**' }));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: Fixes row 2 (acme/frontend): the Guard has no **frontend:** line.`]);
  });

  it('is not ok for a Fixes section with no rows', async () => {
    const { root, base } = recordBranch(multiRecord([]));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: the "## Fixes" table has no rows.`]);
  });

  it('is not ok, naming every row, in a repository without a plan section', async () => {
    const { root, base } = recordBranch(multiRecord(), CONFIG_TEXT);
    expect(await allFailures(root, base)).toEqual([
      `- ${RECORD}: Fixes row 1: backend is not a repository of plan.targets.`,
      `- ${RECORD}: Fixes row 2: frontend is not a repository of plan.targets.`,
    ]);
  });

  it('still grades the five sections of a multi-target record', async () => {
    const { root, base } = recordBranch(multiRecord(undefined, { Fix: null }));
    expect(await allFailures(root, base)).toEqual([`- ${RECORD}: no "## Fix" section.`]);
  });
});

describe('omni bug — a change to a law needs the fix\'s outbox (PRD 1342)', () => {
  const LAWS_CONFIG = `${CONFIG_TEXT}laws:\n  source: knowledge\n`;
  const PROOF = 'app/proof.test.mjs';
  const INVARIANTS = '.omni-loop/knowledge/product/invariants.md';
  const OUTBOX = `${DIR}/outbox`;
  const LAW = `# Product invariants\n\n## N-PRODUCT-1\n\nA save writes one row.\n\nEnforced by: ${PROOF}\n`;
  const ITEM = [
    '---', 'id: s1-01-proof', 'prd: 12', 'slice: s1', 'rank: high', 'bears-on: N-PRODUCT-1', 'raised: 2026-10-10', 'wave: 1', '---', '',
    '## The question, in plain words', '', 'The fix removes the old test of saving. Is that all right?', '',
    '## The decision, in plain words', '', 'Yes, the new reproduction covers it.', '',
    '## The options, in plain words', '', 'A. Remove it, as built.', 'B. Keep it.', '',
    '## What I had to decide', '', 'x', '', '## What I did meanwhile', '', 'Removed it.', '',
    '## What it costs to change later', '', 'One file.', '', '## What I could not know', '', '(author) w', '',
  ].join('\n');
  const ACCOUNT = ['---', 'prd: 12', 'slice: s1', 'graded: 2026-10-10', '---', '', '## Risky changes', '', `- \`${PROOF}\``, 'law-proof', 'item s1-01-proof', '', `- \`${PROOF}\``, 'test-removed', 'item s1-01-proof', ''].join('\n');

  /** A fix branch that removes the law's proof, with `extra` files written beside the record. */
  function removesProof(configText: string, extra: Record<string, string> = {}) {
    const repo = setup(configText, { [INVARIANTS]: LAW, [PROOF]: "it('writes one row', () => {});\n" });
    execFileSync('git', ['rm', '-q', PROOF], { cwd: repo.root });
    repo.write(REPRO, "it('saves once', () => {});\n");
    repo.write(RECORD, record());
    for (const [path, text] of Object.entries(extra)) repo.write(path, text);
    commit(repo.root, 'fix(app): saving twice keeps one row (#12)');
    return repo;
  }

  it('is not ok when the range removes a law\'s test and the folder holds no outbox, naming where it goes', async () => {
    const { root, base } = removesProof(LAWS_CONFIG);
    const { code, out } = await run(root, base);
    expect(code).toBe(1);
    const need = `a change to a law needs an item ranked high in ${OUTBOX}/ and an account naming it in ${OUTBOX}/accounts/.`;
    expect(failures(out)).toEqual([`- ${PROOF} (law-proof): ${need}`, `- ${PROOF} (test-removed): ${need}`]);
  });

  it('is ok once the outbox holds a high item and an account naming it, still open for a person', async () => {
    const { root, base } = removesProof(LAWS_CONFIG, { [`${OUTBOX}/s1-01-proof.md`]: ITEM, [`${OUTBOX}/accounts/s1.md`]: ACCOUNT });
    const { code, out } = await run(root, base);
    expect(failures(out)).toEqual([]);
    expect(code).toBe(0);
  });

  it('is not ok when the base\'s law loses its proof, even with the test kept (law-demoted)', async () => {
    const repo = setup(LAWS_CONFIG, { [INVARIANTS]: LAW, [PROOF]: "it('writes one row', () => {});\n" });
    repo.write(REPRO, "it('saves once', () => {});\n");
    repo.write(RECORD, record());
    commit(repo.root, 'test(app): reproduce saving twice (#12)');
    repo.write(INVARIANTS, LAW.replace(`Enforced by: ${PROOF}`, 'Enforced by: unenforced'));
    commit(repo.root, 'fix(app): saving twice keeps one row (#12)');
    const { out } = await run(repo.root, repo.base);
    expect(failures(out)).toEqual([
      expect.stringMatching(new RegExp(`^- ${INVARIANTS} \\(law-text\\): `)),
      expect.stringMatching(new RegExp(`^- ${INVARIANTS} \\(law-demoted\\): `)),
    ]);
  });

  it('asks nothing when laws.source is not knowledge', async () => {
    const { root, base } = removesProof(CONFIG_TEXT);
    const { code, out } = await run(root, base);
    expect(failures(out)).toEqual([]);
    expect(code).toBe(0);
  });
});

describe('omni bug — the pull request carries its proof (PRD 2100)', () => {
  const NO_PROOF = '- no ## Proof section';
  const NO_IMAGE = '- ## Proof has no image and no "GIF not produced - <reason>" line';
  const NO_LINES = '- ## Proof\'s image has no "Before the fix" or "After the fix" line';
  const HOW_TO_PROCEED =
    '- no pull request body to check: make the GIF (omni bug film 12 --before <red> --after <green>, then omni proof push --kind bug 12 <folder>), ' +
    'write the body with its ## Proof section to a file, and rerun omni bug 12 --body-file <file>; ' +
    'with no GIF, ## Proof is the line GIF not produced - <reason> and the pull request opens as a draft';
  const NOT_PRODUCED = prBody(`GIF not produced - ${NOT_FILMED_LEVELS}`);

  /** A fake process runner: git is real; `gh` answers as told, and its calls are recorded. */
  function withGh(given: string | Error | ((args: string[]) => string | Error), listed: string | Error = '[]') {
    const calls: { args: string[]; cwd: unknown }[] = [];
    const exec = ((file: string, args: readonly string[], options?: { cwd?: unknown }) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      if (isPullList(file, args)) {
        if (listed instanceof Error) throw listed;
        return listed;
      }
      calls.push({ args: [...args], cwd: options?.cwd });
      const answer = typeof given === 'function' ? given([...args]) : given;
      if (answer instanceof Error) throw answer;
      return answer;
    }) as never;
    return { exec, calls };
  }

  /** `omni bug 12` on a branch with `extra` arguments, `gh` answering as told (by default it must not be asked). */
  async function check(extra: string[], gh: string | Error | ((args: string[]) => string | Error) = new Error('gh must not be asked'), branch: { root: string; base: string } = fixBranch()) {
    const s = io();
    const fake = withGh(typeof gh === 'string' ? headed(gh, branch.root) : gh);
    const code = await main(['bug', String(ISSUE), '--base', branch.base, ...extra], { cwd: branch.root, exec: fake.exec, ...s });
    return { code, out: s.out.join(''), err: s.err.join(''), calls: fake.calls, root: branch.root };
  }

  const fromFile = (text: string, branch: { root: string; base: string } = fixBranch()) => check(['--body-file', bodyFile(headed(text, branch.root))], undefined, branch);
  const viewed = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ body: prBody(), isDraft: false, state: 'OPEN', number: 34, headRefOid: 'HEAD_SHA', commits: [{ oid: 'HEAD_SHA' }], ...over });
  const noPullRequest = () => Object.assign(new Error('no pull requests found for branch "fix/saving"'), { status: 1 });

  describe('with --body-file', () => {
    it('is ok for a ## Proof holding an https image and its Before and After lines, and asks gh nothing', async () => {
      const { code, out, calls } = await fromFile(prBody());
      expect(out).toBe('ok\n');
      expect(code).toBe(0);
      expect(calls).toEqual([]);
    });

    it('is ok for the line GIF not produced - <reason>', async () => {
      const { code, out } = await fromFile(NOT_PRODUCED);
      expect(out).toBe('ok\n');
      expect(code).toBe(0);
    });

    it('reads a relative path against the repository root', async () => {
      const branch = fixBranch();
      writeFileSync(join(branch.root, 'body.md'), headed(prBody(), branch.root));
      expect((await check(['--body-file', 'body.md'], undefined, branch)).code).toBe(0);
    });

    it.each([
      ['has no ## Proof section', prBody(null), NO_PROOF],
      ['has a ## Proof of prose only', prBody('The fix is in the handler.'), NO_IMAGE],
      ['has a not-produced line with no reason', prBody('GIF not produced -'), NO_IMAGE],
      ['has a not-produced line whose reason is blanks', prBody('GIF not produced -   '), NO_IMAGE],
      ['has a not-produced line with a colon for its dash', prBody('GIF not produced: ffmpeg not found'), NO_IMAGE],
      ['has an image that is not https', prBody(PROOF.replace('https://', 'http://')), NO_IMAGE],
      ['has a link that is not an image', prBody(PROOF.replace('![', '[')), NO_IMAGE],
      ['has an image and neither line', prBody(`![x](${GIF_LINK})`), NO_LINES],
      ['has an image without its Before line', prBody(PROOF.replace('- **Before the fix**', '- Before the fix')), NO_LINES],
      ['has an image without its After line', prBody(PROOF.replace('- **After the fix**', '- After the fix')), NO_LINES],
    ])('is not ok when the body %s, with that one line', async (_name: string, text: string, line: string) => {
      const { code, out } = await fromFile(text);
      expect(out).toBe(`not ok\n${line}\n`);
      expect(code).toBe(1);
    });

    it('reads only the ## Proof section: a not-produced line or an image under another heading does not count', async () => {
      const elsewhere = `${prBody('The fix is in the handler.')}\nGIF not produced - ffmpeg not found\n![x](${GIF_LINK})\n`;
      expect(failures((await fromFile(elsewhere)).out)).toEqual([NO_IMAGE]);
    });

    it('reads a ## Proof that runs to the end of the body, with CRLF line ends and a ### inside it', async () => {
      const crlf = ['Closes #12', '', '## Proof', '', '### The GIF', '', PROOF, '', PATH_LINE, ''].join('\r\n');
      expect((await fromFile(crlf)).code).toBe(0);
      expect((await fromFile(['## Proof', `GIF not produced - ${NOT_FILMED_LEVELS}`, '', PATH_LINE, ''].join('\r\n'))).code).toBe(0);
    });

    it('grades the first ## Proof when the body has two', async () => {
      const twice = `${prBody('The fix is in the handler.')}\n## Proof\n\n${PROOF}\n`;
      expect(failures((await fromFile(twice)).out)).toEqual([NO_IMAGE]);
    });

    it('adds the proof fault to the faults of the branch, one line each', async () => {
      const { code, out } = await fromFile(prBody(null), fixBranch({ signed: false }));
      expect(code).toBe(1);
      expect(failures(out)).toEqual([expect.stringMatching(/^- unsigned: /), NO_PROOF]);
    });

    it('is exit 2 for a file that cannot be read, and for a flag with no file', async () => {
      const missing = await check(['--body-file', join(bodies, 'nope.md')]);
      expect(missing.code).toBe(2);
      expect(missing.err).toMatch(/omni bug: cannot read .*nope\.md \(ENOENT\)/);
      expect(missing.out).toBe('');
      const bare = await check(['--body-file']);
      expect(bare.code).toBe(2);
      expect(bare.err).toMatch(/--body-file needs a value/);
    });

    it('names the flag in its usage, exit 2, for no number or two', async () => {
      const { root } = fixBranch();
      for (const args of [['bug'], ['bug', '12', '13']]) {
        const s = io();
        expect(await main(args, { cwd: root, ...s })).toBe(2);
        expect(s.err.join('')).toContain('usage: omni bug <n> [--base <ref>] [--body-file <file>]');
      }
    });
  });

  describe('with no flag, reading the open pull request of the branch', () => {
    it('asks gh for the branch\'s pull request, in the repository root, and checks its body', async () => {
      const { code, out, calls, root } = await check([], viewed());
      expect(calls).toEqual([{ args: ['pr', 'view', '--json', 'body,isDraft,state,number,headRefOid,commits'], cwd: realpathSync(root) }]);
      expect(out).toBe('ok\n');
      expect(code).toBe(0);
    });

    it('is not ok when the pull request\'s body has no proof, with the fault a file has', async () => {
      const { code, out } = await check([], viewed({ body: prBody(null) }));
      expect(out).toBe(`not ok\n${NO_PROOF}\n`);
      expect(code).toBe(1);
    });

    it('reads a pull request with no body as one with no ## Proof', async () => {
      expect(failures((await check([], viewed({ body: null }))).out)).toEqual([NO_PROOF, NO_PATH]);
      expect(failures((await check([], viewed({ body: '' }))).out)).toEqual([NO_PROOF, NO_PATH]);
    });

    it('is not ok, asking for a draft, for a proof not produced on a pull request that is not one', async () => {
      const { code, out } = await check([], viewed({ body: NOT_PRODUCED, isDraft: false, number: 34 }));
      expect(out).toBe('not ok\n- the proof was not produced but #34 is not a draft: gh pr ready 34 --undo\n');
      expect(code).toBe(1);
    });

    it('is ok for a proof not produced on a draft', async () => {
      const { code, out } = await check([], viewed({ body: NOT_PRODUCED, isDraft: true }));
      expect(out).toBe('ok\n');
      expect(code).toBe(0);
    });

    it('asks for no draft when the proof has a fault of its own: an empty reason is no not-produced proof', async () => {
      const { out } = await check([], viewed({ body: prBody('GIF not produced -'), isDraft: false }));
      expect(failures(out)).toEqual([NO_IMAGE]);
    });

    it('asks for no draft when the proof was produced', async () => {
      expect((await check([], viewed({ body: prBody(PROOF), isDraft: false }))).code).toBe(0);
    });

    it.each([
      ['no open pull request, gh failing', noPullRequest()],
      ['gh not installed', Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' })],
      ['a pull request that was closed', viewed({ state: 'CLOSED' })],
      ['a pull request that was merged', viewed({ state: 'MERGED' })],
      ['an answer that is not JSON', 'to get started with GitHub CLI, please run: gh auth login'],
      ['an answer that is no pull request', '{"body":"x"}'],
      ['a pull request whose number is not one', viewed({ number: 0 })],
    ])('prints the way to proceed, exit 1, for %s', async (_name: string, gh: string | Error) => {
      const { code, out } = await check([], gh);
      expect(out).toBe(`not ok\n${HOW_TO_PROCEED}\n`);
      expect(code).toBe(1);
    });

    it('prints the way to proceed beside the faults of the record', async () => {
      const { out } = await check([], noPullRequest(), fixBranch({ bug: record({ Fix: null }) }));
      expect(failures(out)).toEqual([`- ${RECORD}: no "## Fix" section.`, HOW_TO_PROCEED]);
    });

    it('prints the way to proceed beside a folder that is missing', async () => {
      const { out } = await check([], noPullRequest(), setup());
      expect(failures(out)).toEqual([expect.stringMatching(/^- no folder /), HOW_TO_PROCEED]);
    });

    it('is exit 2 for a --base that does not resolve, before gh is asked', async () => {
      const { code, calls } = await check(['--base', 'nope-ref'], viewed());
      expect(code).toBe(2);
      expect(calls).toEqual([]);
    });
  });


  describe('the proof is of the head that merges (PRD 2741)', () => {
    const sha = (root: string, ref: string) => execFileSync('git', ['rev-parse', ref], { cwd: root, encoding: 'utf8' }).trim();
    /** A fix branch, then a commit pushed after it: the head moves on from the commit the proof cites. */
    function movedOn() {
      const branch = fixBranch();
      const first = sha(branch.root, 'HEAD');
      branch.write('app/other.txt', 'later\n');
      commit(branch.root, 'a review fix');
      return { branch, first, head: sha(branch.root, 'HEAD') };
    }
    const oneLater = (cited: string, head: string) =>
      `- the proof cites green at ${cited}, but #34's head is ${head.slice(0, 7)} (1 commits later): run the reproduction again at the head and add a Re-proved line`;
    const pr = (body: string, head: string, commits: string[]) =>
      JSON.stringify({ body, isDraft: false, state: 'OPEN', number: 34, headRefOid: head, commits: commits.map((oid) => ({ oid })) });
    const citing = (cited: string, extra = '') => prBody(`${PROOF.replace('a1b2c3d', cited)}${extra}`);

    it('is not ok when the head is one commit after the commit the After line cites (the earlier-green cases)', async () => {
      const { branch, first, head } = movedOn();
      const { code, out } = await check([], pr(citing(first.slice(0, 7)), head, [first, head]), branch);
      expect(out).toBe(`not ok\n${oneLater(first.slice(0, 7), head)}\n`);
      expect(code).toBe(1);
    });

    it('is not ok when a review commit is pushed after the proof: the head moves and the proof is refused (the review-commit cases)', async () => {
      const { branch, first, head } = movedOn();
      const body = citing(first.slice(0, 7));
      expect((await check([], pr(body, first, [first]), branch)).out).toBe('ok\n');
      const pushed = await check([], pr(body, head, [first, head]), branch);
      expect(pushed.code).toBe(1);
      expect(failures(pushed.out)).toEqual([oneLater(first.slice(0, 7), head)]);
    });

    it('is ok for the head, by any prefix of 7 characters or more, and not for a shorter one', async () => {
      const branch = fixBranch();
      const head = sha(branch.root, 'HEAD');
      for (const length of [7, 12, 40]) {
        expect((await check([], pr(citing(head.slice(0, length)), head, [head]), branch)).out).toBe('ok\n');
      }
      expect(failures((await check([], pr(citing(head.slice(0, 6)), head, [head]), branch)).out)).toEqual([
        expect.stringMatching(/^- ## Proof's "After the fix" line cites no commit: /),
      ]);
    });

    it('says the commit is not one of the pull request when it is in none of its commits', async () => {
      const { branch, head } = movedOn();
      const { out } = await check([], pr(citing('deadbee'), head, [head]), branch);
      expect(failures(out)).toEqual([
        `- the proof cites green at deadbee, but #34's head is ${head.slice(0, 7)} (deadbee is not a commit of #34): run the reproduction again at the head and add a Re-proved line`,
      ]);
    });

    it('cites the last Re-proved line, and never faults the older line it sits under', async () => {
      const { branch, first, head } = movedOn();
      const reproved = (cited: string) => `\n- **Re-proved** (green, \`${cited}\`): \`✓ saves once\``;
      expect((await check([], pr(citing(first.slice(0, 7), reproved(head.slice(0, 7))), head, [first, head]), branch)).out).toBe('ok\n');
      const stale = await check([], pr(citing(first.slice(0, 7), reproved(first.slice(0, 7))), head, [first, head]), branch);
      expect(failures(stale.out)).toEqual([oneLater(first.slice(0, 7), head)]);
    });

    it('is not ok, with its own line, for a produced proof whose After line cites no commit', async () => {
      const { out } = await fromFile(prBody(PROOF.replace(' (green, `a1b2c3d`)', ' (green)')));
      expect(failures(out)).toEqual(['- ## Proof\'s "After the fix" line cites no commit: write (green, <short sha>) of the head']);
    });

    it('grades a proof that was not produced as before: it cites no commit', async () => {
      expect((await fromFile(NOT_PRODUCED)).out).toBe('ok\n');
      expect((await check([], viewed({ body: NOT_PRODUCED, isDraft: true }))).out).toBe('ok\n');
    });

    it('with --body-file and no pull request, compares with the local HEAD', async () => {
      const { branch, first, head } = movedOn();
      const stale = await check(['--body-file', bodyFile(citing(first.slice(0, 7)))], undefined, branch);
      expect(stale.out).toBe(
        `not ok\n- the proof cites green at ${first.slice(0, 7)}, but the local HEAD is ${head.slice(0, 7)} (1 commits later): run the reproduction again at the head and add a Re-proved line\n`,
      );
      expect((await check(['--body-file', bodyFile(citing(head.slice(0, 7)))], undefined, branch)).out).toBe('ok\n');
    });

    it('is one fault, not a pass, when gh gives no head', async () => {
      const { out } = await check([], JSON.stringify({ body: prBody(), isDraft: false, state: 'OPEN', number: 34 }));
      expect(failures(out)).toEqual(['- not judged: could not read the head of acme/widgets#34: gh gave no head commit']);
    });
  });

  describe('a record with ## Fixes (PRD 1118)', () => {
    const OTHER = 'f'.repeat(40);
    /** `gh pr view <n> --repo <slug>` answering the head of each row: the backend's at the local HEAD, the frontend's at `OTHER`. */
    const rowHeads = (root: string) => (args: string[]) => {
      const head = args.includes('acme/backend') ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() : OTHER;
      return JSON.stringify({ headRefOid: head, commits: [{ oid: head }] });
    };

    it('is graded for its proof as any other record (PRD 2578): ok with a ## Proof citing the head of a row (PRD 2741)', async () => {
      const branch = recordBranch();
      const flagged = await check(['--body-file', bodyFile(headed(prBody(), branch.root))], rowHeads(branch.root), branch);
      expect(flagged.out).toBe('ok\n');
      expect(flagged.code).toBe(0);
      expect(flagged.calls.map((call) => call.args)).toEqual([
        ['pr', 'view', '41', '--repo', 'acme/backend', '--json', 'headRefOid,commits'],
        ['pr', 'view', '7', '--repo', 'acme/frontend', '--json', 'headRefOid,commits'],
      ]);
    });

    it('is ok for the head of the other row too, by a prefix of 7 characters', async () => {
      const branch = recordBranch();
      const body = bodyFile(prBody(PROOF.replace('a1b2c3d', OTHER.slice(0, 7))));
      expect((await check(['--body-file', body], rowHeads(branch.root), branch)).out).toBe('ok\n');
    });

    it('is not ok, naming every row\'s head, when the proof cites the head of none (PRD 2741)', async () => {
      const branch = recordBranch();
      const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: branch.root, encoding: 'utf8' }).trim();
      const { code, out } = await check(['--body-file', bodyFile(prBody(PROOF))], rowHeads(branch.root), branch);
      expect(code).toBe(1);
      expect(failures(out)).toEqual([
        `- the proof cites green at a1b2c3d, the head of no Fixes row: acme/backend#41 is at ${head.slice(0, 7)}, acme/frontend#7 at fffffff`,
      ]);
    });

    it('is one fault, not a pass, when gh cannot read a row\'s head and none matches', async () => {
      const branch = recordBranch();
      const { out } = await check(['--body-file', bodyFile(prBody(PROOF))], new Error('gh: Could not resolve to a PullRequest'), branch);
      expect(failures(out)).toEqual([
        '- not judged: could not read the head of acme/backend#41: gh: Could not resolve to a PullRequest',
        '- not judged: could not read the head of acme/frontend#7: gh: Could not resolve to a PullRequest',
      ]);
    });

    it('asks gh nothing for a proof that was not produced', async () => {
      const { out, calls } = await fromFile(NOT_PRODUCED, recordBranch());
      expect(out).toBe('ok\n');
      expect(calls).toEqual([]);
    });

    it('is not ok for a body with no ## Proof section', async () => {
      const { code, out } = await fromFile(prBody(null), recordBranch());
      expect(code).toBe(1);
      expect(failures(out)).toEqual([NO_PROOF]);
    });

    it('is not ok for a GIF without its Proved on line', async () => {
      const noLine = PROOF.split('\n').filter((line: string) => !line.includes('Proved on')).join('\n');
      const branch = recordBranch();
      const { out } = await check(['--body-file', bodyFile(headed(prBody(noLine), branch.root))], rowHeads(branch.root), branch);
      expect(failures(out)).toEqual(['- ## Proof has no "Proved on" line']);
    });

    it('reads the open pull request through gh when it is given no body file', async () => {
      const { out } = await check([], viewed({ body: prBody(null) }), recordBranch());
      expect(failures(out)).toEqual([NO_PROOF]);
    });

    it('is still graded by its own rows', async () => {
      const { out } = await fromFile(prBody(), recordBranch(multiRecord([])));
      expect(failures(out)).toEqual([`- ${RECORD}: the "## Fixes" table has no rows.`]);
    });

    it('is no exemption for a folder with no bug.md', async () => {
      const branch = setup(PLAN_CONFIG);
      branch.write(`${DIR}/notes.md`, 'notes\n');
      commit(branch.root, 'docs(delivery): notes (#12)');
      expect(failures((await fromFile(prBody(null), branch)).out)).toEqual([`- ${RECORD}: missing.`, NO_PROOF]);
    });
  });
});

describe('omni bug film (PRD 1972, PRD 2100)', () => {
  const SLUG_CONFIG = 'kit: 1\nrepo:\n  slug: acme/widgets\n';
  type Mode = 'ok' | 'missing' | 'fails';

  /** A fake process runner: git is real; ffmpeg writes its last argument, or fails as told. */
  function fake(mode: Mode) {
    const calls: string[][] = [];
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'ffmpeg') return execFileSync(file, args, options as never);
      calls.push([...args]);
      if (mode === 'missing') throw new Error('spawn ffmpeg ENOENT');
      if (args[0] === '-version') return '';
      if (mode === 'fails') throw Object.assign(new Error('x'), { stderr: 'banner\nInvalid filtergraph\n' });
      writeFileSync(args.at(-1) ?? '', 'GIF89a');
      return '';
    }) as never;
    return { exec, calls };
  }

  async function film(root: string, args: string[], mode: Mode = 'ok') {
    const s = io();
    const { exec, calls } = fake(mode);
    const code = await main(['bug', 'film', ...args], { cwd: root, exec, ...s });
    return { code, out: s.out.join('').trim(), err: s.err.join('').trim(), calls };
  }

  function inputs(ext: 'txt' | 'webm' = 'txt') {
    const { root, write } = setup(SLUG_CONFIG);
    write(`red.${ext}`, 'run\nAssertionError: expected 2 to be 1\n');
    write(`green.${ext}`, 'run\n✓ saves once\n');
    return root;
  }

  it('writes the folder from two outputs: the gif, the inputs and a run.json readRun accepts, with no ffmpeg call', async () => {
    const root = inputs();
    const out = join(root, 'proof-out');
    const { code, out: printed, calls } = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', out]);
    expect(code).toBe(0);
    expect(printed).toBe(out);
    expect(calls).toEqual([]);
    for (const name of ['preview.gif', 'red.txt', 'green.txt', 'run.json']) expect(existsSync(join(out, name))).toBe(true);
    expect(readFileSync(join(out, 'red.txt'), 'utf8')).toBe('run\nAssertionError: expected 2 to be 1\n');
    const run = readRun(out);
    expect(run?.url).toBe('https://github.com/acme/widgets/issues/12');
    expect(run?.criteria.map((c) => c.verdict)).toEqual(['pass', 'pass']);
    expect(run?.criteria[0]?.note).toBe('AssertionError: expected 2 to be 1');
    expect(run?.criteria[1]?.note).toBe('✓ saves once');
  });

  it('draws a looping GIF of two 640x360 frames held 3 seconds each', async () => {
    const root = inputs();
    const out = join(root, 'proof-out');
    await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', out]);
    const bytes = readFileSync(join(out, 'preview.gif'));
    expect(bytes.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    expect([bytes.readUInt16LE(6), bytes.readUInt16LE(8)]).toEqual([640, 360]);
    const hex = bytes.toString('hex');
    expect(hex.includes(`${Buffer.from('NETSCAPE2.0').toString('hex')}0301000000`)).toBe(true);
    expect(hex.match(/21f904042c010000/g)).toHaveLength(2);
    expect(bytes.at(-1)).toBe(0x3b);
  });

  it('writes the same preview.gif, byte for byte, for the same two files', async () => {
    const root = inputs();
    const first = join(root, 'out-1');
    const second = join(root, 'out-2');
    await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', first]);
    await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', second]);
    expect(readFileSync(join(first, 'preview.gif')).equals(readFileSync(join(second, 'preview.gif')))).toBe(true);
    writeFileSync(join(root, 'green.txt'), 'run\n✓ saves once\n✓ and again\n');
    const third = join(root, 'out-3');
    await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', third]);
    expect(readFileSync(join(first, 'preview.gif')).equals(readFileSync(join(third, 'preview.gif')))).toBe(false);
  });

  it('draws the cards on a machine with no ffmpeg: exit 0, ffmpeg never asked for', async () => {
    const root = inputs();
    const out = join(root, 'proof-out');
    const { code, err, calls } = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', out], 'missing');
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(calls).toEqual([]);
    expect(existsSync(join(out, 'preview.gif'))).toBe(true);
    // and with an ffmpeg that would fail, a text pair still passes
    expect((await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', join(root, 'o2')], 'fails')).code).toBe(0);
  });

  it('stitches two clips as before.webm and after.webm, through ffmpeg', async () => {
    const root = inputs('webm');
    const out = join(root, 'proof-out');
    const { code, calls } = await film(root, ['12', '--before', 'red.webm', '--after', 'green.webm', '--out', out]);
    expect(code).toBe(0);
    expect(calls.some((c) => c.includes('-filter_complex'))).toBe(true);
    for (const name of ['preview.gif', 'before.webm', 'after.webm', 'run.json']) expect(existsSync(join(out, name))).toBe(true);
    expect(readRun(out)?.criteria.map((c) => c.video)).toEqual(['before.webm', 'after.webm']);
  });

  it('defaults the folder under <worktrees>/proof-bug-<n>/', async () => {
    const root = inputs();
    const { code, out } = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt']);
    expect(code).toBe(0);
    expect(out).toMatch(/\/\.claude\/worktrees\/proof-bug-12\/\d{8}-\d{6}$/);
    rmSync(join(root, '.claude'), { recursive: true, force: true });
  });

  it('is exit 1 with ffmpeg not found for two clips', async () => {
    const root = inputs('webm');
    const { code, err } = await film(root, ['12', '--before', 'red.webm', '--after', 'green.webm', '--out', join(root, 'o')], 'missing');
    expect(code).toBe(1);
    expect(err).toBe('ffmpeg not found');
    expect(existsSync(join(root, 'o'))).toBe(false);
  });

  it('is exit 1 with the last line of a failing ffmpeg for two clips', async () => {
    const root = inputs('webm');
    const { code, err } = await film(root, ['12', '--before', 'red.webm', '--after', 'green.webm', '--out', join(root, 'o')], 'fails');
    expect(code).toBe(1);
    expect(err).toBe('ffmpeg failed: Invalid filtergraph');
  });

  it('is exit 1 with could not write <path> for a folder it cannot write, and for nothing else of a text pair', async () => {
    const root = inputs();
    writeFileSync(join(root, 'a-file'), 'x');
    const blocked = join(root, 'a-file', 'proof-out');
    const folder = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', blocked]);
    expect(folder.code).toBe(1);
    expect(folder.err).toBe(`could not write ${blocked}`);
    expect(folder.out).toBe('');
    expect(folder.calls).toEqual([]);

    // the folder is there but its GIF cannot be written: a directory sits where the file goes
    const out = join(root, 'proof-out');
    mkdirSync(join(out, 'preview.gif'), { recursive: true });
    const gif = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', out]);
    expect(gif.code).toBe(1);
    expect(gif.err).toBe(`could not write ${join(out, 'preview.gif')}`);

    // and a folder whose copy of the input cannot be written
    const copy = join(root, 'proof-copy');
    mkdirSync(join(copy, 'red.txt'), { recursive: true });
    const copied = await film(root, ['12', '--before', 'red.txt', '--after', 'green.txt', '--out', copy]);
    expect(copied.code).toBe(1);
    expect(copied.err).toBe(`could not write ${join(copy, 'red.txt')}`);
  });

  it('is exit 2 for a missing file, a .txt beside a .webm, and a number that is not one', async () => {
    const root = inputs();
    writeFileSync(join(root, 'clip.webm'), 'x');
    expect((await film(root, ['12', '--before', 'red.txt', '--after', 'nope.txt'])).code).toBe(2);
    expect((await film(root, ['12', '--before', 'red.txt', '--after', 'clip.webm'])).code).toBe(2);
    expect((await film(root, ['twelve', '--before', 'red.txt', '--after', 'green.txt'])).code).toBe(2);
  });
});

describe('omni bug ci — level B reads the red and the green from CI (PRD 2578)', () => {
  const SLUG = 'kit: 1\nrepo:\n  slug: acme/widgets\n';
  const RED_SHA = 'aaaaaaa1111';
  const FIX_SHA = 'bbbbbbb2222';
  const TEST_NAME = 'saves once';
  /** Vitest's header of the named test's failure: a red is read through the runner that wrote the log (PRD 3606). */
  const FAIL_LINE = `FAIL  ${REPRO} > ${TEST_NAME}`;
  type Job = { databaseId: number; name: string; status: string; conclusion: string | null; url: string };
  type Commit = { runs: number[]; jobs: Record<number, Job[]> };
  const link = (id: number) => `https://github.com/acme/widgets/actions/runs/1/job/${id}`;
  const done = (id: number, name: string, conclusion: string): Job => ({ databaseId: id, name, status: 'completed', conclusion, url: link(id) });
  const LOGS: Record<number, string> = {
    10: `stories\tRun\t2026-11-02T10:00:00.000Z ${FAIL_LINE}\nstories\tRun\t2026-11-02T10:00:01.000Z token ${['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_')}\n`,
    20: `stories\tRun\t2026-11-02T10:05:00.000Z ok ${TEST_NAME}\n`,
    30: `unit\tRun\t2026-11-02T10:00:00.000Z RUN  v2.1.0 /work\nunit\tRun\t2026-11-02T10:00:01.000Z ✓ ${REPRO} > ${TEST_NAME} 2ms\n`,
    31: `unit\tRun\t2026-11-02T10:00:00.000Z RUN  v2.1.0 /work\nunit\tRun\t2026-11-02T10:00:01.000Z ✓ ${REPRO} > saves twice 2ms\n`,
  };
  /** A check run a workflow declares through the API: listed among the jobs, with no log for gh to find. */
  const NO_LOG = new Set([12]);
  const RED_COMMIT: Commit = { runs: [1], jobs: { 1: [done(10, 'stories', 'failure'), done(11, 'lint', 'success')] } };
  const FIX_COMMIT: Commit = { runs: [2], jobs: { 2: [done(20, 'stories', 'success'), done(21, 'lint', 'success')] } };
  type Answer = Commit | (() => Commit);
  const read = (answer: Answer | undefined): Commit | undefined => (typeof answer === 'function' ? answer() : answer);

  /** What `gh run view --job <id> --log` prints, or gh's error for a job with no log. */
  function jobLog(id: number): string {
    if (NO_LOG.has(id)) throw Object.assign(new Error('Command failed: gh'), { stderr: `log not found: ${String(id)}\n` });
    return LOGS[id] ?? '';
  }

  /** What `gh run …` answers for `args`, from `commits` (a function is asked on every read). */
  function runAnswer(commits: Record<string, Answer>, args: readonly string[]): string {
    if (args[1] === 'list') return JSON.stringify((read(commits[args[args.indexOf('--commit') + 1] ?? ''])?.runs ?? []).map((databaseId) => ({ databaseId })));
    if (args[2] === '--job') return jobLog(Number(args[3]));
    const owner = Object.values(commits).map(read).find((entry) => entry?.runs.includes(Number(args[2])));
    return JSON.stringify({ jobs: owner?.jobs[Number(args[2])] ?? [] });
  }

  /** A fake runner: git is real; `gh` answers reads of runs and `run rerun` only, and every call is recorded. */
  function fake(commits: Record<string, Answer>, rerun: (id: number) => void = () => undefined) {
    const calls: string[][] = [];
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      calls.push([...args]);
      if (args[0] !== 'run') throw new Error(`gh ${args.join(' ')} is not a read of runs`);
      if (args[1] === 'rerun') {
        rerun(Number(args[2]));
        return '';
      }
      return runAnswer(commits, args);
    }) as never;
    return { exec, calls };
  }

  async function ci(commits: Record<string, Answer>, extra: string[] = [], options: Record<string, unknown> = {}, rerun?: (id: number) => void) {
    const { root } = setup(SLUG);
    const s = io();
    const { exec, calls } = fake(commits, rerun);
    const out = join(root, 'ci-out');
    const code = await main(
      ['bug', 'ci', '12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', TEST_NAME, '--out', out, ...extra],
      { cwd: root, exec, ...s, ...options },
    );
    return { code, out, root, stdout: s.out.join('').trim(), stderr: s.err.join('').trim(), calls };
  }

  it('writes red.txt and green.txt with the masked lines around the test and each run link, and prints the folder', async () => {
    const { code, out, stdout, stderr } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: FIX_COMMIT });
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(stdout).toBe(out);
    expect(readFileSync(join(out, 'red.txt'), 'utf8')).toBe(`#34 · aaaaaaa · job stories\n${FAIL_LINE}\ntoken [masked]\nRun: ${link(10)}\n`);
    expect(readFileSync(join(out, 'green.txt'), 'utf8')).toBe(`#34 · bbbbbbb · job stories\nok ${TEST_NAME}\nRun: ${link(20)}\n`);
  });

  it('writes files omni bug film makes a gif of', async () => {
    const { root, out } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: FIX_COMMIT });
    const s = io();
    const code = await main(['bug', 'film', '12', '--before', join(out, 'red.txt'), '--after', join(out, 'green.txt'), '--out', join(root, 'film')], { cwd: root, ...s });
    expect(code).toBe(0);
    expect(readFileSync(join(root, 'film', 'preview.gif')).subarray(0, 6).toString()).toBe('GIF89a');
  });

  it('only reads runs: no call edits a CI file or the pull request', async () => {
    const { calls } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: FIX_COMMIT });
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) {
      expect(args[0]).toBe('run');
      expect(['list', 'view']).toContain(args[1]);
    }
  });

  it.each([
    ['a skipped job, by name', { runs: [1], jobs: { 1: [done(10, 'stories', 'skipped')] } }, 'job stories skipped'],
    ['no failed log naming the test', { runs: [1], jobs: { 1: [done(11, 'lint', 'failure')] } }, `no failed log names ${TEST_NAME}`],
    ['every check green and no log listing tests', { runs: [1], jobs: { 1: [done(11, 'lint', 'success')] } }, 'every check passed on aaaaaaa: the logs do not list the tests that passed'],
    ['every check green and the log listing the named test as passed', { runs: [1], jobs: { 1: [done(30, 'unit', 'success')] } }, 'the named test passed on aaaaaaa'],
    ['every check green and the log listing other tests only', { runs: [1], jobs: { 1: [done(31, 'unit', 'success')] } }, 'the named test did not run on aaaaaaa'],
  ])('prints one line on stderr and exits 1 for %s, writing nothing', async (_name: string, red: Commit, line: string) => {
    const { code, stderr, stdout, out } = await ci({ [RED_SHA]: red, [FIX_SHA]: FIX_COMMIT });
    expect(code).toBe(1);
    expect(stderr).toBe(line);
    expect(stdout).toBe('');
    expect(existsSync(out)).toBe(false);
  });

  it('reads a failed job with no log as an empty log, and finds the test in the others (#3600)', async () => {
    const red: Commit = { runs: [1], jobs: { 1: [done(12, 'Label: qualified', 'failure'), done(10, 'stories', 'failure')] } };
    const fix: Commit = { runs: [2], jobs: { 2: [done(12, 'Label: qualified', 'failure'), done(20, 'stories', 'success')] } };
    const { code, out, stderr } = await ci({ [RED_SHA]: red, [FIX_SHA]: fix });
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(readFileSync(join(out, 'red.txt'), 'utf8')).toContain(FAIL_LINE);
  });

  it('waits for runs still going, then reads them', async () => {
    let polls = 0;
    const running = (): Commit => {
      polls += 1;
      return polls < 3 ? { runs: [1], jobs: { 1: [{ ...done(10, 'stories', ''), status: 'in_progress', conclusion: null }] } } : RED_COMMIT;
    };
    let clock = 0;
    const slept: number[] = [];
    const sleep = (ms: number) => {
      slept.push(ms);
      clock += ms;
      return Promise.resolve();
    };
    const { code } = await ci({ [RED_SHA]: running, [FIX_SHA]: FIX_COMMIT }, [], { sleep, now: () => clock });
    expect(code).toBe(0);
    expect(slept).toEqual([30000]);
  });

  it('says the runs did not finish within the wait, and exits 1', async () => {
    let clock = 0;
    const sleep = (ms: number) => {
      clock += ms;
      return Promise.resolve();
    };
    const none: Commit = { runs: [], jobs: {} };
    const { code, stderr } = await ci({ [RED_SHA]: none, [FIX_SHA]: none }, ['--wait', '2'], { sleep, now: () => clock });
    expect(code).toBe(1);
    expect(stderr).toBe('the runs did not finish within 2 minutes');
  });

  // #3052: `gh run list --commit` matches a full sha only, so a short one found no run and waited out --wait.
  it('reads the runs of short commit ids as of the full ones they name', async () => {
    const { root, write } = setup(SLUG);
    write(REPRO, "it('saves once', () => {});\n");
    const red = commit(root, 'test(app): reproduce (#12)');
    write('src/save.ts', 'export const once = true;\n');
    const fix = commit(root, 'fix(app): saving twice keeps one row (#12)');
    const full = (sha: string) => execFileSync('git', ['rev-parse', sha], { cwd: root, encoding: 'utf8' }).trim();
    const s = io();
    const { exec } = fake({ [full(red)]: RED_COMMIT, [full(fix)]: FIX_COMMIT });
    const code = await main(
      ['bug', 'ci', '12', '--pr', '34', '--reproduction', red, '--fix', fix, '--test', TEST_NAME, '--out', join(root, 'o'), '--wait', '0'],
      { cwd: root, exec, ...s },
    );
    expect(s.err.join('').trim()).toBe('');
    expect(code).toBe(0);
  });

  describe('--once (PRD 3480)', () => {
    const RUNNING: Commit = { runs: [2], jobs: { 2: [{ ...done(20, 'stories', ''), status: 'in_progress', conclusion: null }] } };
    const noSleep = (): Promise<void> => {
      throw new Error('--once never sleeps');
    };

    it('AC-1: prints waiting: <the fix short sha> on stdout and exits 3, without sleeping', async () => {
      const { code, stdout, stderr, out } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: RUNNING }, ['--once'], { sleep: noSleep });
      expect(code).toBe(3);
      expect(stdout).toBe('waiting: bbbbbbb');
      expect(stderr).toBe('');
      expect(existsSync(out)).toBe(false);
    });

    it('names both sides when neither finished', async () => {
      const { code, stdout } = await ci({ [RED_SHA]: { runs: [], jobs: {} }, [FIX_SHA]: RUNNING }, ['--once'], { sleep: noSleep });
      expect(code).toBe(3);
      expect(stdout).toBe('waiting: aaaaaaa bbbbbbb');
    });

    it('exits 0 with the folder, or 1 with level B reason, as --wait does when both sides finished', async () => {
      const proven = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: FIX_COMMIT }, ['--once'], { sleep: noSleep });
      expect(proven.code).toBe(0);
      expect(proven.stdout).toBe(proven.out);
      expect(existsSync(join(proven.out, 'green.txt'))).toBe(true);
      const skipped = await ci({ [RED_SHA]: { runs: [1], jobs: { 1: [done(10, 'stories', 'skipped')] } }, [FIX_SHA]: FIX_COMMIT }, ['--once'], { sleep: noSleep });
      expect(skipped.code).toBe(1);
      expect(skipped.stderr).toBe('job stories skipped');
    });

    it('--fix none reads the reproduction alone: exit 0 writes red.txt only, and the fix is never asked', async () => {
      const { code, out, calls, stdout } = await ci({ [RED_SHA]: RED_COMMIT }, ['--once', '--fix', 'none'], { sleep: noSleep });
      expect(code).toBe(0);
      expect(stdout).toBe(out);
      expect(readFileSync(join(out, 'red.txt'), 'utf8')).toBe(`#34 · aaaaaaa · job stories\n${FAIL_LINE}\ntoken [masked]\nRun: ${link(10)}\n`);
      expect(existsSync(join(out, 'green.txt'))).toBe(false);
      expect(calls.some((args) => args.includes('none'))).toBe(false);
    });

    it('--fix none: exit 1 gives level B reason, exit 3 says the reproduction has not finished', async () => {
      const skipped = await ci({ [RED_SHA]: { runs: [1], jobs: { 1: [done(10, 'stories', 'skipped')] } } }, ['--once', '--fix', 'none'], { sleep: noSleep });
      expect(skipped.code).toBe(1);
      expect(skipped.stderr).toBe('job stories skipped');
      expect(existsSync(skipped.out)).toBe(false);
      const running: Commit = { runs: [1], jobs: { 1: [{ ...done(10, 'stories', ''), status: 'in_progress', conclusion: null }] } };
      const waiting = await ci({ [RED_SHA]: running }, ['--once', '--fix', 'none'], { sleep: noSleep });
      expect(waiting.code).toBe(3);
      expect(waiting.stdout).toBe('waiting: aaaaaaa');
    });

    it('AC-2: without --once, --wait still polls until the runs finish', async () => {
      let clock = 0;
      const slept: number[] = [];
      const later = (): Commit => (slept.length < 2 ? RUNNING : FIX_COMMIT);
      const sleep = (ms: number) => {
        slept.push(ms);
        clock += ms;
        return Promise.resolve();
      };
      const { code } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: later }, [], { sleep, now: () => clock });
      expect(code).toBe(0);
      expect(slept).toEqual([30000, 30000]);
    });
  });

  // A CI with `cancel-in-progress` cancels the reproduction commit's run when the fix is pushed.
  describe('a cancelled reproduction run', () => {
    const CANCELLED: Commit = { runs: [1], jobs: { 1: [done(10, 'stories', 'cancelled'), done(11, 'lint', 'success')] } };
    const noSleep = (): Promise<void> => Promise.resolve();

    it('is rerun with gh run rerun, then read as the red', async () => {
      let rerun = false;
      const answer = (): Commit => (rerun ? RED_COMMIT : CANCELLED);
      const { code, out, calls, stderr } = await ci({ [RED_SHA]: answer, [FIX_SHA]: FIX_COMMIT }, [], { sleep: noSleep }, () => {
        rerun = true;
      });
      expect(stderr).toBe('');
      expect(code).toBe(0);
      expect(calls.filter((args) => args[1] === 'rerun')).toEqual([['run', 'rerun', '1']]);
      expect(readFileSync(join(out, 'red.txt'), 'utf8')).toContain(FAIL_LINE);
    });

    it('waits for the rerun within the wait budget, and is rerun only once', async () => {
      let reruns = 0;
      let reads = 0;
      const answer = (): Commit => {
        reads += 1;
        if (reruns === 0) return CANCELLED;
        return reads < 5 ? { runs: [1], jobs: { 1: [{ ...done(10, 'stories', ''), status: 'in_progress', conclusion: null }] } } : RED_COMMIT;
      };
      let clock = 0;
      const sleep = (ms: number) => {
        clock += ms;
        return Promise.resolve();
      };
      const { code } = await ci({ [RED_SHA]: answer, [FIX_SHA]: FIX_COMMIT }, ['--wait', '5'], { sleep, now: () => clock }, () => {
        reruns += 1;
      });
      expect(code).toBe(0);
      expect(reruns).toBe(1);
    });

    it('says the reproduction run was cancelled, and exits 1, when the rerun is refused', async () => {
      const { root } = setup(SLUG);
      const s = io();
      const { exec } = fake({ [RED_SHA]: CANCELLED, [FIX_SHA]: FIX_COMMIT }, () => {
        throw Object.assign(new Error('x'), { stderr: 'HTTP 403: Resource not accessible\n' });
      });
      const code = await main(['bug', 'ci', '12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', TEST_NAME, '--out', join(root, 'o')], { cwd: root, exec, ...s, sleep: noSleep });
      expect(code).toBe(1);
      expect(s.err.join('').trim()).toBe('the reproduction run was cancelled');
      expect(existsSync(join(root, 'o'))).toBe(false);
    });

    it('says the reproduction run was cancelled when the rerun is cancelled again', async () => {
      const { code, stderr } = await ci({ [RED_SHA]: CANCELLED, [FIX_SHA]: FIX_COMMIT }, [], { sleep: noSleep });
      expect(code).toBe(1);
      expect(stderr).toBe('the reproduction run was cancelled');
    });

    it('--once parks on the reproduction after rerunning it, without sleeping', async () => {
      const { code, stdout, calls } = await ci({ [RED_SHA]: CANCELLED, [FIX_SHA]: FIX_COMMIT }, ['--once'], {
        sleep: () => {
          throw new Error('--once never sleeps');
        },
      });
      expect(code).toBe(3);
      expect(stdout).toBe('waiting: aaaaaaa');
      expect(calls.filter((args) => args[1] === 'rerun')).toEqual([['run', 'rerun', '1']]);
    });

    it('is not rerun when a failed check already names the test', async () => {
      const both: Commit = { runs: [1], jobs: { 1: [done(10, 'stories', 'failure'), done(11, 'lint', 'cancelled')] } };
      const { code, calls } = await ci({ [RED_SHA]: both, [FIX_SHA]: FIX_COMMIT }, [], { sleep: noSleep });
      expect(code).toBe(0);
      expect(calls.some((args) => args[1] === 'rerun')).toBe(false);
    });

    // A label gate that fails on every draft (a check run with no log) is no red, and must not keep the
    // cancelled test run from being rerun.
    describe('beside a failed check that names no test', () => {
      const GATED: Commit = { runs: [1, 3], jobs: { 1: [done(10, 'stories', 'cancelled')], 3: [done(12, 'label gate', 'failure')] } };
      const GATED_RED: Commit = { runs: [1, 3], jobs: { 1: [done(10, 'stories', 'failure')], 3: [done(12, 'label gate', 'failure')] } };

      it('is rerun with gh run rerun, then read as the red', async () => {
        let rerun = false;
        const answer = (): Commit => (rerun ? GATED_RED : GATED);
        const { code, out, calls, stderr } = await ci({ [RED_SHA]: answer, [FIX_SHA]: FIX_COMMIT }, [], { sleep: noSleep }, () => {
          rerun = true;
        });
        expect(stderr).toBe('');
        expect(code).toBe(0);
        expect(calls.filter((args) => args[1] === 'rerun')).toEqual([['run', 'rerun', '1']]);
        expect(readFileSync(join(out, 'red.txt'), 'utf8')).toContain(FAIL_LINE);
      });

      it('--once parks on the reproduction after rerunning it', async () => {
        const { code, stdout, calls } = await ci({ [RED_SHA]: GATED, [FIX_SHA]: FIX_COMMIT }, ['--once']);
        expect(code).toBe(3);
        expect(stdout).toBe('waiting: aaaaaaa');
        expect(calls.filter((args) => args[1] === 'rerun')).toEqual([['run', 'rerun', '1']]);
      });

      it('says the reproduction run was cancelled when the rerun is cancelled again, rerun once', async () => {
        const { code, stderr, calls } = await ci({ [RED_SHA]: GATED, [FIX_SHA]: FIX_COMMIT }, [], { sleep: noSleep });
        expect(code).toBe(1);
        expect(stderr).toBe('the reproduction run was cancelled');
        expect(calls.filter((args) => args[1] === 'rerun')).toEqual([['run', 'rerun', '1']]);
      });
    });

    it('reruns a cancelled fix run too, once the reproduction run has finished', async () => {
      const order: string[] = [];
      let fixRerun = false;
      const fixAnswer = (): Commit => (fixRerun ? FIX_COMMIT : { runs: [2], jobs: { 2: [done(20, 'stories', 'cancelled')] } });
      const { code } = await ci({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: fixAnswer }, [], { sleep: noSleep }, (id) => {
        order.push(`rerun ${id}`);
        if (id === 2) fixRerun = true;
      });
      expect(code).toBe(0);
      expect(order).toEqual(['rerun 2']);
    });
  });

  it('reads a job log larger than the 1 MB child-process buffer Node gives by default (#3587)', async () => {
    // A real child process prints the log, under the options bug ci passes to gh: Node itself refuses an
    // output over the buffer, as it did on a red job that logged 2.9 MB.
    const filler = JSON.stringify('stories\tRun\t2026-11-02T10:00:00.000Z step output\n');
    const tail = JSON.stringify(`stories\tRun\t2026-11-02T10:00:01.000Z ${FAIL_LINE}\n`);
    const print = `const log = ${filler}.repeat(64000) + ${tail}; if (log.length < 2.9 * 1024 * 1024) throw new Error('short'); process.stdout.write(log);`;
    const { root } = setup(SLUG);
    const s = io();
    const runs = fake({ [RED_SHA]: RED_COMMIT, [FIX_SHA]: FIX_COMMIT }).exec as (file: string, args: readonly string[], options?: unknown) => string;
    const exec = ((file: string, args: readonly string[], options?: unknown) =>
      file === 'gh' && args[2] === '--job' && args[3] === '10'
        ? execFileSync(process.execPath, ['-e', print], options as never)
        : runs(file, args, options)) as never;
    const out = join(root, 'ci-out');
    const code = await main(
      ['bug', 'ci', '12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', TEST_NAME, '--out', out],
      { cwd: root, exec, ...s },
    );
    expect(s.err.join('').trim()).toBe('');
    expect(code).toBe(0);
    expect(readFileSync(join(out, 'red.txt'), 'utf8')).toContain(FAIL_LINE);
  });

  it('names ENOBUFS when gh prints more than the buffer holds, never "no output" (#3587)', async () => {
    const { root } = setup(SLUG);
    const s = io();
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      throw Object.assign(new Error('spawnSync gh ENOBUFS'), { code: 'ENOBUFS', stderr: '' });
    }) as never;
    const code = await main(['bug', 'ci', '12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', TEST_NAME, '--out', join(root, 'o')], { cwd: root, exec, ...s });
    expect(code).toBe(1);
    expect(s.err.join('').trim()).toBe('gh failed: its output passed the 64 MB buffer (ENOBUFS)');
  });

  it('says gh failed, with its last line, and exits 1', async () => {
    const { root } = setup(SLUG);
    const s = io();
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      throw Object.assign(new Error('x'), { stderr: 'banner\ngh: not logged in\n' });
    }) as never;
    const code = await main(['bug', 'ci', '12', '--pr', '34', '--reproduction', RED_SHA, '--fix', FIX_SHA, '--test', TEST_NAME, '--out', join(root, 'o')], { cwd: root, exec, ...s });
    expect(code).toBe(1);
    expect(s.err.join('').trim()).toBe('gh failed: gh: not logged in');
  });

  it.each([
    ['no issue number', ['bug', 'ci', '--pr', '34', '--reproduction', 'a', '--fix', 'b', '--test', 't', '--out', 'o']],
    ['a pull request that is not a number', ['bug', 'ci', '12', '--pr', 'x', '--reproduction', 'a', '--fix', 'b', '--test', 't', '--out', 'o']],
    ['a missing --fix', ['bug', 'ci', '12', '--pr', '34', '--reproduction', 'a', '--test', 't', '--out', 'o']],
    ['a wait that is not a number', ['bug', 'ci', '12', '--pr', '34', '--reproduction', 'a', '--fix', 'b', '--test', 't', '--out', 'o', '--wait', 'soon']],
  ])('is exit 2 for %s, before gh is asked', async (_name: string, argv: string[]) => {
    const { root } = setup(SLUG);
    const s = io();
    const { exec, calls } = fake({});
    expect(await main(argv, { cwd: root, exec, ...s })).toBe(2);
    expect(calls).toEqual([]);
  });
});

describe('omni bug — the body\'s Path and Handed cause lines are read again on the merge-base (PRD 3606)', () => {
  /** `bug` run on a fix branch with `lines` as the body's **Bug** lines; the failure lines. */
  async function graded(lines: string[], configText = CONFIG_TEXT) {
    const { root, base } = fixBranch({ configText });
    const body = prBody().replace(PATH_LINE, lines.join('\n'));
    const { code, out } = await run(root, base, ISSUE, ['--body-file', bodyFile(headed(body, root))]);
    return { code, faults: failures(out), base };
  }

  it('AC-3: refuses a Path symbol the base does not hold in the named file', async () => {
    const { code, faults, base } = await graded(['- **Path:** the reproduction enters at `saveOnce` (`app/save.mjs`), on origin/main before the fix']);
    expect(code).toBe(1);
    expect(faults).toEqual([`- **Path** names saveOnce in app/save.mjs, which ${base} does not hold: the reproduction must enter by code the user's request already runs`]);
  });

  it('refuses a Path file the base does not hold, and a test file given as the entry', async () => {
    expect(
      (await graded(['- **Path:** the reproduction enters at `save` (`app/new.mjs`), on origin/main before the fix'])).faults,
    ).toHaveLength(1);
    expect(
      (await graded(['- **Path:** the reproduction enters at `it` (`app/save.test.mjs`), on origin/main before the fix'])).faults,
    ).toHaveLength(1);
  });

  it('reads the symbol by its last name, as a whole word', async () => {
    expect((await graded(['- **Path:** the reproduction enters at `Rows::save` (`app/save.mjs`), on origin/main before the fix'])).faults).toEqual([]);
    expect((await graded(['- **Path:** the reproduction enters at `Rows#sav` (`app/save.mjs`), on origin/main before the fix'])).faults).toHaveLength(1);
  });

  it('reads the other form of the line, when no test reaches the symbol', async () => {
    const line = '- **Path:** no test reaches `save` (`app/save.mjs`); the smoke does, on origin/main before the fix';
    expect((await graded([line])).faults).toEqual([]);
  });

  it('AC-4: refuses a body without a Path line', async () => {
    const { code, faults } = await graded([]);
    expect(code).toBe(1);
    expect(faults).toEqual(['- the body has no **Path** line']);
  });

  it('AC-5: passes the lines that hold', async () => {
    const { code, faults } = await graded([PATH_LINE, '- **Handed cause:** agrees — app/save.mjs:2']);
    expect(faults).toEqual([]);
    expect(code).toBe(0);
  });

  it('refuses an agrees cause whose file is missing or shorter than its line', async () => {
    const gone = await graded([PATH_LINE, '- **Handed cause:** agrees — app/gone.mjs:3']);
    expect(gone.faults).toEqual([`- **Handed cause** agrees at app/gone.mjs:3, but ${gone.base} does not hold app/gone.mjs`]);
    const short = await graded([PATH_LINE, '- **Handed cause:** agrees — `app/save.mjs:40`']);
    expect(short.faults).toEqual([`- **Handed cause** agrees at app/save.mjs:40, but app/save.mjs on ${short.base} has 4 lines`]);
  });

  it.each(['differs — the code shows another handler', 'not checked — the issue gave no cause', 'none offered'])('adds no fault for a Handed cause that reads "%s"', async (cause) => {
    expect((await graded([PATH_LINE, `- **Handed cause:** ${cause}`])).faults).toEqual([]);
  });

  it('grades nothing of the lines when no body is read', async () => {
    const { root, base } = fixBranch();
    const { out } = await run(root, base, ISSUE, ['--body-file', bodyFile(headed(prBody(null).replace(PATH_LINE, ''), root))]);
    expect(failures(out)).toEqual(['- no ## Proof section', NO_PATH]);
  });
});

describe('omni bug — the open pull requests are searched again (PRD 3606)', () => {
  /** An open pull request as `gh pr list --json` prints it; every one here is fictional. */
  const pull = (number: number, over: Record<string, unknown> = {}) => ({ number, title: `Unrelated change ${number}`, body: '', headRefName: `feat/other-${number}`, files: [{ path: 'docs/readme.md' }], ...over });

  /** A fix branch whose reproduction is one commit of tests and whose fix changes `app/save.mjs`. */
  function fixed(title = 'saving twice duplicates the row') {
    const { root, write, base } = setup();
    write(REPRO, "it('saves once', () => {});\n");
    write(RECORD, record().replace('saving twice duplicates the row', title));
    commit(root, 'test(app): saving twice keeps one row (#12)');
    write('app/save.mjs', `${SAVE_SOURCE}// fixed\n`);
    commit(root, 'fix(app): saving twice keeps one row (#12)');
    return { root, base };
  }

  /** `omni bug 12` with `listed` as what `gh pr list` answers (and `viewed` for any other gh call); the faults and the gh calls. */
  async function searched({ listed, line = '- **Open pull requests:** none', title, viewed }: { listed: unknown[] | string | Error; line?: string; title?: string; viewed?: string }) {
    const { root, base } = fixed(title);
    const body = headed(prBody().replace(PATH_LINE, `${PATH_LINE}\n${line}`), root);
    const calls: string[][] = [];
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      if (!isPullList(file, args)) return headed(viewed ?? 'gh must not be asked', root);
      calls.push([...args]);
      if (listed instanceof Error) throw listed;
      return typeof listed === 'string' ? listed : JSON.stringify(listed);
    }) as never;
    const s = io();
    const code = await main(['bug', String(ISSUE), '--base', base, ...(viewed === undefined ? ['--body-file', bodyFile(body)] : [])], { cwd: root, exec, ...s });
    return { code, faults: failures(s.out.join('')), calls, root };
  }
  const own = (faults: string[]) => faults.filter((fault) => fault.includes('Open pull requests'));

  it('lists the open pull requests once, with their files, and passes when none is on this defect', async () => {
    const { code, faults, calls } = await searched({ listed: [pull(5), pull(6)] });
    expect(faults).toEqual([]);
    expect(code).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(expect.arrayContaining(['pr', 'list', '--state', 'open']));
    expect(calls[0]?.join(' ')).toContain('files');
  });

  it('AC-6: finds an open pull request that changes a production file of the fix and is not named', async () => {
    const { code, faults } = await searched({ listed: [pull(7, { title: 'Rework saving', files: [{ path: 'app/save.mjs' }] })] });
    expect(code).toBe(1);
    expect(faults).toEqual(['- **Open pull requests** does not name #7 (Rework saving), an open pull request that changes app/save.mjs: read it, then stop on stop rule 9 or say on the line why it is not the same defect']);
  });

  it('passes the same pull request once the line names it as #<m>', async () => {
    const { faults } = await searched({ listed: [pull(7, { files: [{ path: 'app/save.mjs' }] })], line: '- **Open pull requests:** #7 changes the same file, for the export, not this defect' });
    expect(faults).toEqual([]);
  });

  it('does not count a test file, or the fix\'s own record, as a file the fix changes', async () => {
    const { faults } = await searched({ listed: [pull(15, { files: [{ path: REPRO }, { path: RECORD }] })] });
    expect(faults).toEqual([]);
  });

  it('finds a pull request that names this issue, by its title or its body', async () => {
    const { faults } = await searched({ listed: [pull(8, { body: 'Closes #12' }), pull(9, { title: 'Dedupe rows (#12)' }), pull(10, { body: 'Closes #123' })] });
    expect(faults.map((fault) => /#\d+ /.exec(fault)?.[0])).toEqual(['#8 ', '#9 ']);
    expect(faults[0]).toContain('names this issue');
  });

  it('finds a pull request that names the ticket key of the record\'s title', async () => {
    const { faults } = await searched({ title: 'PAY-77 saving twice duplicates the row', listed: [pull(11, { title: 'PAY-77: guard saving' }), pull(12, { title: 'PAY-770 other' })] });
    expect(faults).toEqual(['- **Open pull requests** does not name #11 (PAY-77: guard saving), an open pull request that names PAY-77: read it, then stop on stop rule 9 or say on the line why it is not the same defect']);
  });

  it('searches no key when the title and the Ref line hold none', async () => {
    const { faults } = await searched({ listed: [pull(13, { title: 'PAY-77: guard saving' })] });
    expect(faults).toEqual([]);
  });

  it('never counts a pull request whose head is the current branch', async () => {
    const { root, base } = fixed();
    const head = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const exec = ((file: string, args: readonly string[], options?: unknown) =>
      file === 'gh' ? JSON.stringify([pull(14, { headRefName: head, body: 'Closes #12', files: [{ path: 'app/save.mjs' }] })]) : execFileSync(file, args, options as never)) as never;
    const s = io();
    await main(['bug', String(ISSUE), '--base', base, '--body-file', bodyFile(headed(prBody(), root))], { cwd: root, exec, ...s });
    expect(own(failures(s.out.join('')))).toEqual([]);
  });

  it('never counts the pull request being graded', async () => {
    const { root, base } = fixed();
    const full = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const viewed = JSON.stringify({ body: headed(prBody(), root), isDraft: false, state: 'OPEN', number: 34, headRefOid: full, commits: [{ oid: full }] });
    const exec = ((file: string, args: readonly string[], options?: unknown) => {
      if (file !== 'gh') return execFileSync(file, args, options as never);
      return isPullList(file, args) ? JSON.stringify([pull(34, { headRefName: 'elsewhere', body: 'Closes #12' })]) : viewed;
    }) as never;
    const s = io();
    await main(['bug', String(ISSUE), '--base', base], { cwd: root, exec, ...s });
    expect(own(failures(s.out.join('')))).toEqual([]);
  });

  it.each([
    ['gh failing', new Error('gh: authentication required'), 'gh failed: gh: authentication required'],
    ['an answer that is not JSON', 'to get started, run gh auth login', 'gh failed: its answer was not JSON'],
    ['an answer that is not a list', '{"message":"rate limited"}', 'gh failed: its answer was not a list of pull requests'],
  ])('AC-7: is not judged, exit 1, for %s', async (_name: string, listed: string | Error, why: string) => {
    const { code, faults } = await searched({ listed });
    expect(code).toBe(1);
    expect(faults).toEqual([`- **Open pull requests** was not judged: ${why}`]);
  });

  it('is not judged when one read returns as many pull requests as it can', async () => {
    const { faults } = await searched({ listed: Array.from({ length: 1000 }, (_unused, index) => pull(index + 100)) });
    expect(faults).toEqual(['- **Open pull requests** was not judged: more than 999 open pull requests: one read returns at most 1000']);
  });
});

// A bug fix that says `pr-opened` while `omni bug <issue>` refuses its pull request: the skill ended before its
// proof ladder, so its pull request has no proof and stays a draft. The job resumes the same session once with the
// lines the check refused, and leaves the end to the runner's own check (./runner.ts), which reports it Blocked when
// it still refuses. A fake `claude` on the PATH stands in for the real one; each of its runs is recorded.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IssueNumber } from '../ids.ts';
import { runJobProcess } from './job.ts';
import { bugFixReading } from './log.ts';
import type { BugCheck } from './runner.ts';
import { partsPath, readParts } from './turnover.ts';

const SESSION = 'c3a9e7f1-3449-4000-8000-000000000001';
const REFUSED: BugCheck = { ok: false, lines: ['no folder .omni-loop/delivery/bugs/41-<slug>/', '## Proof has no "Proved on" line'] };
const RESUMED = /^↻ omni bug 41 refuses the pull request: resumed once to finish its proof$/gm;

const init = { type: 'system', subtype: 'init', session_id: SESSION, model: 'claude-opus-5-5' };

/** A run that ends on `text`; with no `session`, it names none to resume. */
const ends = (text: string, session = true): object[] =>
  session
    ? [init, { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 1, total_cost_usd: 0.1, duration_ms: 1_000, result: text }]
    : [{ type: 'result', subtype: 'success', is_error: false, num_turns: 1, total_cost_usd: 0.1, duration_ms: 1_000, result: text }];

const OPENED = ends('PR #42 closes #41.\n\nOutcome: pr-opened');
const NO_OUTCOME = ends('PR #42 is ready for review.');
const ONLY_THE_LINE = ends('Outcome: pr-opened');

/** A resume whose turn ended waiting on a command it left in the background. */
const WAITING = [
  init,
  { type: 'system', subtype: 'task_started', session_id: SESSION, task_id: 'b7k2x9', is_backgrounded: true, description: 'Wait for CI' },
  { type: 'assistant', session_id: SESSION, message: { content: [{ type: 'text', text: "Waiting on the background CI watch; I'll continue when it notifies." }] } },
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 3, total_cost_usd: 0.1, duration_ms: 1_000, result: "Waiting on the background CI watch; I'll continue when it notifies." },
];

const jsonl = (events: readonly object[]): string => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`;

/** A job of `line` whose fake `claude` prints `prints[n]` on its run n (the last one again past them) and exits `exits[n]`, or 0. */
function fixture(line: string, prints: readonly (readonly object[])[], exits: readonly number[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'omni-job-bug-check-'));
  const bin = join(root, 'bin');
  const cwd = join(root, 'wt');
  mkdirSync(bin);
  mkdirSync(cwd);
  prints.forEach((events, n) => { writeFileSync(join(root, `print-${String(n + 1)}.jsonl`), jsonl(events)); });
  const cases = prints.map((_, n) => `${n === prints.length - 1 ? '*' : String(n + 1)}) cat "${root}/print-${String(n + 1)}.jsonl"; exit ${String(exits[n] ?? 0)};;`);
  writeFileSync(
    join(bin, 'claude'),
    [
      '#!/bin/sh',
      `n=$(ls "${root}" | grep -c '^run-.*\\.args$')`,
      'n=$((n + 1))',
      `printf '%s\\n' "$@" > "${root}/run-$n.args"`,
      `cat > "${root}/run-$n.stdin"`,
      'case "$n" in',
      ...cases,
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(join(bin, 'claude'), 0o755);
  const files = { line: join(root, 'job-1.line'), log: join(root, 'job-1.log'), exit: join(root, 'job-1.exit') };
  writeFileSync(files.line, `${line}\n`);
  writeFileSync(files.log, '');
  const env = { PATH: `${bin}:${String(process.env.PATH)}` };
  const text = (name: string): string => readFileSync(join(root, name), 'utf8');
  const runs = (): number => {
    let n = 0;
    while (existsSync(join(root, `run-${String(n + 1)}.args`))) n += 1;
    return n;
  };
  const checked: { issue: IssueNumber; cwd: string }[] = [];
  /** Runs the job, its bug check answering `check`. */
  const run = (check: () => Promise<BugCheck>): Promise<number> =>
    runJobProcess({ cwd, files, out: { write: () => undefined }, env, bugCheck: (issue, where) => { checked.push({ issue, cwd: where }); return check(); } });
  return { cwd, run, runs, checked, args: (n: number) => text(`run-${String(n)}.args`).trim().split('\n'), stdin: (n: number) => text(`run-${String(n)}.stdin`), log: () => readFileSync(files.log, 'utf8'), exit: () => readFileSync(files.exit, 'utf8'), reason: () => readParts(partsPath(files.log))?.reason };
}

const refuses = (): Promise<BugCheck> => Promise.resolve(REFUSED);

describe('runJobProcess, a bug fix whose pull request omni bug refuses', () => {
  it('resumes the same session once with the refused lines, and reports the end that resume wrote', async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, ends('Blocked: CI never ran the test\n\nOutcome: blocked')]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.checked).toEqual([{ issue: 41, cwd: f.cwd }]);
    expect(f.runs()).toBe(2);
    expect(f.args(2)).toEqual(expect.arrayContaining(['--resume', SESSION]));
    for (const line of ['no folder .omni-loop/delivery/bugs/41-<slug>/', '## Proof has no "Proved on" line', 'omni bug 41', 'Outcome:', 'waiting-ci']) expect(f.stdin(2)).toContain(line);
    expect(f.log().match(RESUMED)).toHaveLength(1);
    expect(bugFixReading(f.log()).outcome).toBe('blocked');
  });

  it("tells the resumed job to run a repository's proof hook whole, with nothing it publishes forbidden to a sub-agent", async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, OPENED]);
    await f.run(refuses);
    for (const line of ['read its whole file', 'never forbid a sub-agent', 'only once it has published']) expect(f.stdin(2)).toContain(line);
  });

  it('resumes it once only, whatever the check would still say', async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, OPENED]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(2);
    expect(bugFixReading(f.log()).outcome).toBe('pr-opened');
  });

  it('checks a bug fix whose Outcome: line came from the resume that asked for it', async () => {
    const f = fixture('/omni:bug-fix 41', [NO_OUTCOME, ONLY_THE_LINE, OPENED]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(3);
    expect(f.log().match(RESUMED)).toHaveLength(1);
  });

  it('keeps the job done when the resume itself fails: the runner checks the pull request after it', async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, ends('stopped')], [0, 1]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(2);
    expect(f.exit()).toBe('0\n');
    expect(bugFixReading(f.log()).outcome).toBe('pr-opened');
  });

  it('wakes a resume that ended waiting on its own background work, until it ends', async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, WAITING, ends('Blocked: no proof\n\nOutcome: blocked')]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(3);
    expect(f.log().match(RESUMED)).toHaveLength(1);
    expect(bugFixReading(f.log()).outcome).toBe('blocked');
  });

  it('keeps the job done, with no reason of its own, when the resume never stops waiting', async () => {
    const f = fixture('/omni:bug-fix 41', [OPENED, WAITING]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(5);
    expect(f.reason()).toBeNull();
  });

  it('never resumes when the check passes, could not run, or threw', async () => {
    for (const check of [() => Promise.resolve<BugCheck>({ ok: true }), () => Promise.resolve<BugCheck>(null), () => Promise.reject(new Error('no omni'))]) {
      const f = fixture('/omni:bug-fix 41', [OPENED]);
      expect(await f.run(check)).toBe(0);
      expect(f.checked).toHaveLength(1);
      expect(f.runs()).toBe(1);
      expect(f.log()).not.toContain('↻');
    }
  });

  it('never checks another end, another skill, a bug told in words, or a run that failed', async () => {
    const others: [string, object[], number][] = [
      ['/omni:bug-fix 41', ends('Outcome: need-human'), 0],
      ['/omni:bug-fix 41', ends('Outcome: waiting-ci'), 0],
      ['/omni:mega-bug-fix 41', OPENED, 0],
      ['/omni:bug-fix the basket is empty', OPENED, 0],
      ['/omni:bug-fix 41', OPENED, 1],
    ];
    for (const [line, prints, exit] of others) {
      const f = fixture(line, [prints], [exit]);
      expect(await f.run(refuses)).toBe(exit);
      expect(f.checked).toEqual([]);
      expect(f.runs()).toBe(1);
    }
  });

  it('never resumes a run that named no session', async () => {
    const f = fixture('/omni:bug-fix 41', [ends('Outcome: pr-opened', false)]);
    expect(await f.run(refuses)).toBe(0);
    expect(f.runs()).toBe(1);
    expect(f.log()).not.toContain('↻');
  });
});

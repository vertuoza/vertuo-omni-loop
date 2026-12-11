// A bug fix whose session ends without its hand-off's `Outcome:` line (bug 3630): the skill opened its pull
// request and marked it ready, then ended on a hand-off in its own words, with no `Outcome:` line. The runner
// reads how a bug fix ended from that line only (PRD 2425), so the job was reported done with no outcome, and
// whoever follows it read a stop. The runner resumes the same session once to ask for the line, and keeps the
// end as it is when the resume still writes none. A fake `claude` on the PATH stands in for the real one; each
// of its runs is recorded.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runJobProcess } from './job.ts';
import { bugFixReading } from './log.ts';

const SESSION = 'c3a9e7f1-3630-4000-8000-000000000001';
const PULL = 'https://github.com/acme/widgets/pull/42';

/** The start of a bug fix's run: it opens its pull request. */
const OPENS = [
  { type: 'system', subtype: 'init', session_id: SESSION, model: 'claude-opus-5-5' },
  { type: 'assistant', session_id: SESSION, message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'gh pr create --draft --base main --head fix/41-ligatures --label omni:bug', description: 'Open the draft pull request' } }] } },
  { type: 'user', session_id: SESSION, message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: PULL }] } },
];

/** A run that ends on a hand-off in its own words: the pull request is ready, and no `Outcome:` line follows. */
const NO_OUTCOME = [
  ...OPENS,
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 11, total_cost_usd: 1.58, duration_ms: 528_000, result: 'PR #42 is ready for review and closes #41. The reproduction failed before the fix and passes after it.\n\nA person still needs to review and merge the PR.' },
];

/** A run that ends on the skill's hand-off, its `Outcome:` line included. */
const WITH_OUTCOME = [
  ...OPENS,
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 12, total_cost_usd: 1.6, duration_ms: 530_000, result: 'PR #42 is ready for review and closes #41.\n\nOutcome: pr-opened\n\nReview the PR and merge it if it is right.' },
];

/** A run whose `Outcome:` line names no end the skill has. */
const UNKNOWN_OUTCOME = [
  ...OPENS,
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 12, total_cost_usd: 1.6, duration_ms: 530_000, result: 'PR #42 is ready for review.\n\nOutcome: merged' },
];

/** The resume's answer: the line it was asked for. */
const ANSWERED = [
  { type: 'system', subtype: 'init', session_id: SESSION, model: 'claude-opus-5-5' },
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 1, total_cost_usd: 0.02, duration_ms: 3_000, result: 'Outcome: pr-opened' },
];

/** A resume that still writes no `Outcome:` line. */
const STILL_NONE = [
  { type: 'system', subtype: 'init', session_id: SESSION, model: 'claude-opus-5-5' },
  { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, num_turns: 1, total_cost_usd: 0.02, duration_ms: 3_000, result: 'The pull request is open and ready for review.' },
];

const jsonl = (events: readonly object[]): string => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`;

/**
 * A job of `line` in its folder, and a fake `claude` that prints `first` on its first run and `then` on every
 * resume, exiting `thenExit` from a resume, recording each run's arguments and standard input as `run-<n>.args`
 * and `run-<n>.stdin`.
 */
function fixture(line: string, first: readonly object[], then: readonly object[], thenExit = 0) {
  const root = mkdtempSync(join(tmpdir(), 'omni-job-outcome-'));
  const bin = join(root, 'bin');
  const cwd = join(root, 'wt');
  mkdirSync(bin);
  mkdirSync(cwd);
  writeFileSync(join(root, 'first.jsonl'), jsonl(first));
  writeFileSync(join(root, 'then.jsonl'), jsonl(then));
  writeFileSync(
    join(bin, 'claude'),
    [
      '#!/bin/sh',
      `n=$(ls "${root}" | grep -c '^run-.*\\.args$')`,
      'n=$((n + 1))',
      `printf '%s\\n' "$@" > "${root}/run-$n.args"`,
      `cat > "${root}/run-$n.stdin"`,
      `if [ "$n" -eq 1 ]; then cat "${root}/first.jsonl"; exit 0; fi`,
      `cat "${root}/then.jsonl"`,
      `exit ${String(thenExit)}`,
      '',
    ].join('\n'),
  );
  chmodSync(join(bin, 'claude'), 0o755);
  const files = { line: join(root, 'job-3630.line'), log: join(root, 'job-3630.log'), exit: join(root, 'job-3630.exit') };
  writeFileSync(files.line, `${line}\n`);
  writeFileSync(files.log, '');
  const out = { write: () => undefined };
  const env = { PATH: `${bin}:${String(process.env.PATH)}` };
  const runs = (): string[][] => {
    const found: string[][] = [];
    for (let n = 1; existsSync(join(root, `run-${String(n)}.args`)); n += 1) found.push(readFileSync(join(root, `run-${String(n)}.args`), 'utf8').trim().split('\n'));
    return found;
  };
  const stdin = (n: number): string => readFileSync(join(root, `run-${String(n)}.stdin`), 'utf8');
  const log = (): string => readFileSync(files.log, 'utf8');
  return { cwd, files, out, env, runs, stdin, log };
}

const run = (f: ReturnType<typeof fixture>): Promise<number> => runJobProcess({ cwd: f.cwd, files: f.files, out: f.out, env: f.env });

describe('runJobProcess, a bug fix that ends without its Outcome: line (bug 3630)', () => {
  it('resumes the same session once to ask for the line, and the job reports the end it wrote', async () => {
    const f = fixture('/omni:bug-fix 41', NO_OUTCOME, ANSWERED);
    expect(await run(f)).toBe(0);
    const runs = f.runs();
    expect(runs).toHaveLength(2);
    expect(runs[1]).toEqual(expect.arrayContaining(['--resume', SESSION]));
    expect(f.stdin(2)).toContain('Outcome:');
    expect(f.log()).toMatch(/^↻ the session ended without its hand-off's Outcome: line: resumed once to ask for it$/m);
    expect(bugFixReading(f.log())).toMatchObject({ outcome: 'pr-opened', prs: [PULL] });
  });

  it('resumes it once only: a session that still writes none ends done with no outcome, its pull request kept', async () => {
    const f = fixture('/omni:bug-fix 41', NO_OUTCOME, STILL_NONE);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(2);
    expect(bugFixReading(f.log())).toMatchObject({ outcome: null, prs: [PULL] });
  });

  it('keeps the job done when the resume itself fails: the work it asks about is finished', async () => {
    const f = fixture('/omni:bug-fix 41', NO_OUTCOME, STILL_NONE, 1);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(2);
    expect(bugFixReading(f.log())).toMatchObject({ outcome: null, prs: [PULL] });
  });

  it('asks a mega bug fix the same way', async () => {
    const f = fixture('/omni:mega-bug-fix 41', NO_OUTCOME, ANSWERED);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(2);
    expect(bugFixReading(f.log()).outcome).toBe('pr-opened');
  });

  it('asks again when the line names no end the skill has', async () => {
    const f = fixture('/omni:bug-fix 41', UNKNOWN_OUTCOME, ANSWERED);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(2);
    expect(bugFixReading(f.log()).outcome).toBe('pr-opened');
  });

  it('never resumes a bug fix that wrote its Outcome: line', async () => {
    const f = fixture('/omni:bug-fix 41', WITH_OUTCOME, ANSWERED);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(1);
    expect(f.log()).not.toContain('↻');
  });

  it('never resumes a job whose skill has no Outcome: line to write', async () => {
    const f = fixture('/omni:pr-care 27', NO_OUTCOME, ANSWERED);
    expect(await run(f)).toBe(0);
    expect(f.runs()).toHaveLength(1);
    expect(f.log()).not.toContain('↻');
  });
});

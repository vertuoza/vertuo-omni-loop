// What `omni bug <issue>` says of a bug fix's pull request, run by the runner itself in the job's worktree once the
// job said `pr-opened`, so a job that skipped the skill's own check never reads Done.
import type { ExecText } from '../context.ts';
import type { IssueNumber } from '../ids.ts';
import { checkRunnerLine } from './line.ts';
import { fixIssueOf } from './log.ts';
import type { BugCheck } from './runner.ts';

/** The issue a `/omni:bug-fix` line names; `null` for any other skill, or a bug told in words. */
export function bugFixIssueOf(line: string): IssueNumber | null {
  const checked = checkRunnerLine(line);
  return checked.ok && checked.skill === 'bug-fix' ? fixIssueOf(checked.args) : null;
}

/** `omni bug` refuses a pull request with exit 1; any other failure means the check could not run. */
const NOT_OK_EXIT = 1;

/** The `not ok` lines of a refused check, without the bare `not ok` line and each line's `not ok ` prefix. */
function notOkLines(stdout: string): string[] {
  return stdout
    .split('\n')
    .map((line) => line.trim().replace(/^not ok\s*/, ''))
    .filter((line) => line !== '');
}

/** The exit status of a failed `exec`, `null` when it has none (a signal, a spawn error). */
const statusOf = (error: unknown): number | null => (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : null);

/** What a failed `exec` printed on stdout, empty when it printed nothing. */
function stdoutOf(error: unknown): string {
  if (typeof error !== 'object' || error === null || !('stdout' in error)) return '';
  const { stdout } = error;
  if (typeof stdout === 'string') return stdout;
  return Buffer.isBuffer(stdout) ? stdout.toString('utf8') : '';
}

/** The runner's bug check: `node <script> bug <issue>` in `cwd`; `null` when it could not run. */
export function bugCheckOf(exec: ExecText, node: string, script: string): (issue: IssueNumber, cwd: string) => Promise<BugCheck> {
  return (issue, cwd) => {
    try {
      exec(node, [script, 'bug', String(issue)], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return Promise.resolve({ ok: true });
    } catch (error) {
      if (statusOf(error) !== NOT_OK_EXIT) return Promise.resolve(null);
      return Promise.resolve({ ok: false, lines: notOkLines(stdoutOf(error)) });
    }
  };
}

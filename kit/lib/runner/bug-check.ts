// What `omni bug <issue>` says of a bug fix's pull request, run by the runner itself in the job's worktree once the
// job said `pr-opened`, so a job that skipped the skill's own check never reads Done.
import type { ExecText } from "../context.ts";
import type { IssueNumber } from "../ids.ts";
import type { BugCheck } from "./runner.ts";

/** `omni bug` refuses a pull request with exit 1; any other failure means the check could not run. */
const NOT_OK_EXIT = 1;

/** The `not ok` lines of a refused check, without the bare `not ok` line and each line's `not ok ` prefix. */
function notOkLines(stdout: string): string[] {
  return stdout
    .split("\n")
    .map((line) => line.trim().replace(/^not ok\s*/, ""))
    .filter((line) => line !== "");
}

/** The runner's bug check: `node <script> bug <issue>` in `cwd`; `null` when it could not run. */
export function bugCheckOf(
  exec: ExecText,
  node: string,
  script: string,
): (issue: IssueNumber, cwd: string) => Promise<BugCheck> {
  return (issue, cwd) => {
    try {
      exec(node, [script, "bug", String(issue)], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return Promise.resolve({ ok: true });
    } catch (error) {
      const { status, stdout } = error as {
        status?: number | null;
        stdout?: string | Buffer;
      };
      if (status !== NOT_OK_EXIT) return Promise.resolve(null);
      return Promise.resolve({
        ok: false,
        lines: notOkLines(String(stdout ?? "")),
      });
    }
  };
}

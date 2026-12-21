import { describe, expect, it } from "vitest";
import type { ExecText } from "../context.ts";
import { parseIssue } from "../ids.ts";
import { bugCheckOf } from "./bug-check.ts";

const issue = parseIssue("612");
const failing =
  (status: number | null, stdout: string): ExecText =>
  () => {
    throw Object.assign(new Error("exit"), { status, stdout });
  };

describe("the runner's bug check", () => {
  it("runs omni bug <issue> with the runner's script in the job's worktree, and reads ok on exit 0", async () => {
    const calls: [string, readonly string[], string | undefined][] = [];
    const exec: ExecText = (file, args, options) => {
      calls.push([file, args, String(options.cwd)]);
      return "ok\n";
    };
    expect(
      await bugCheckOf(
        exec,
        "/usr/bin/node",
        "/kit/omni.mjs",
      )(issue, "/w/job-7"),
    ).toEqual({ ok: true });
    expect(calls).toEqual([
      ["/usr/bin/node", ["/kit/omni.mjs", "bug", "612"], "/w/job-7"],
    ]);
  });

  it("reads the not ok lines on exit 1, without the bare not ok line or each prefix", async () => {
    const check = bugCheckOf(
      failing(
        1,
        'not ok\nnot ok no folder .omni-loop/delivery/bugs/612-<slug>/\n  ## Proof has no "Proved on" line\n\n',
      ),
      "node",
      "omni.mjs",
    );
    expect(await check(issue, "/w")).toEqual({
      ok: false,
      lines: [
        "no folder .omni-loop/delivery/bugs/612-<slug>/",
        '## Proof has no "Proved on" line',
      ],
    });
  });

  it("reads null when the check could not run: exit 2, a signal, or no exit at all", async () => {
    for (const status of [2, null])
      expect(
        await bugCheckOf(
          failing(status, "not ok\n"),
          "node",
          "omni.mjs",
        )(issue, "/w"),
      ).toBeNull();
  });
});

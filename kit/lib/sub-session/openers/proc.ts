// The processes a local opener starts (PRD omni-loop-36, s5): one small port, so that every opener's
// tests run against a fake and never start T3, Warp, tmux or Claude.
//
// - `run` runs a command to its end (`tmux new-window`, `open warp://…`, `t3 thread start`) and
//   answers its exit code and output, 127 when it could not be started.
// - `start` starts a long-lived process detached from the lead (a headless `claude -p`), its standard
//   input written once and its output appended to a log file, and answers its pid and `exited`,
//   which says whether it has ended. The lead never waits for it and never stops it: a sub-session
//   ends on its own.
import { execFile, spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Writable } from 'node:stream';

/** What one command came to: its exit code (127 when it could not be started) and its output. */
export type ProcResult = { code: number; stdout: string; stderr: string };

/** Where and how a command runs: its folder, its standard input, and variables added to the lead's. */
export type ProcOptions = { cwd: string; stdin?: string | undefined; env?: Readonly<Record<string, string>> | undefined };

/** The processes an opener starts. */
export interface Proc {
  run(file: string, args: readonly string[], options: ProcOptions): Promise<ProcResult>;
  start(file: string, args: readonly string[], options: ProcOptions & { log: string }): { pid: number; exited: () => boolean } | { refused: string };
}

/** The most a command may print before it is cut off: a thread's transcript can be long. */
const MAX_OUTPUT = 64 * 1024 * 1024;


/**
 * This machine's processes, each started with `base` (the lead's environment, read through the kit's
 * env module by the caller) and the variables its options add.
 */
export function realProc(base: Readonly<Record<string, string | undefined>>): Proc {
  const envWith = (env: ProcOptions['env']): Record<string, string | undefined> => ({ ...base, ...env });
  return {
    run: (file, args, { cwd, stdin, env }) => new Promise((resolve) => {
      const child = execFile(file, args, { cwd, env: envWith(env), encoding: 'utf8', maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
          return;
        }
        const code = typeof error.code === 'number' ? error.code : 127;
        resolve({ code, stdout, stderr: code === 127 ? `${file}: could not be started` : stderr });
      });
      const input: Writable | null = child.stdin;
      input?.on('error', () => {
        // A command that exits before reading its input leaves nothing to write it to.
      });
      input?.end(stdin ?? '');
    }),
    start(file, args, { cwd, stdin, env, log }) {
      mkdirSync(dirname(log), { recursive: true });
      const out = openSync(log, 'a');
      try {
        const child = spawn(file, args, { cwd, env: envWith(env), detached: true, stdio: ['pipe', out, out] });
        let exited = false;
        child.on('exit', () => {
          exited = true;
        });
        child.on('error', () => {
          // A program that is not installed: the pid below is already `undefined`, so the start says so.
        });
        const input: Writable | null = child.stdin;
        input?.on('error', () => {
          // A program that exits before reading its input.
        });
        input?.end(stdin ?? '');
        child.unref();
        return child.pid === undefined ? { refused: `${file}: could not be started` } : { pid: child.pid, exited: () => exited };
      } finally {
        closeSync(out);
      }
    },
  };
}

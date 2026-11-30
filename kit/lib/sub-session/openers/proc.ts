// The processes a local opener starts (PRD omni-loop-36, s5): one small port, so that every opener's
// tests run against a fake and never start T3, Warp, tmux or Claude.
//
// - `run` runs a command to its end (`tmux new-window`, `open warp://…`, `t3 thread start`) and
//   answers its exit code and output, 127 when it could not be started.
// - `start` starts a long-lived process detached from the lead (a headless `claude -p`), its standard
//   input written once and its output appended to a log file, and answers its pid. The lead never
//   waits for it and never stops it: a sub-session ends on its own.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';

/** What one command came to: its exit code (127 when it could not be started) and its output. */
export type ProcResult = { code: number; stdout: string; stderr: string };

/** Where and how a command runs: its folder, its standard input, and variables added to the lead's. */
export type ProcOptions = { cwd: string; stdin?: string | undefined; env?: Readonly<Record<string, string>> | undefined };

/** The processes an opener starts. */
export interface Proc {
  run(file: string, args: readonly string[], options: ProcOptions): Promise<ProcResult>;
  start(file: string, args: readonly string[], options: ProcOptions & { log: string }): { pid: number } | { refused: string };
}

const envWith = (env: ProcOptions['env']): NodeJS.ProcessEnv => (env === undefined ? process.env : { ...process.env, ...env });

/** This machine's processes. */
export function realProc(): Proc {
  return {
    run: (file, args, { cwd, stdin, env }) => new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      const child = spawn(file, args, { cwd, env: envWith(env), stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
      child.stdin.on('error', () => {
        // A command that exits before reading its input leaves nothing to write it to.
      });
      child.stdin.end(stdin ?? '');
      child.on('error', () => {
        resolve({ code: 127, stdout, stderr: `${file}: could not be started` });
      });
      child.on('close', (code) => {
        resolve({ code: code ?? 1, stdout, stderr });
      });
    }),
    start(file, args, { cwd, stdin, env, log }) {
      mkdirSync(dirname(log), { recursive: true });
      const out = openSync(log, 'a');
      try {
        const child = spawn(file, args, { cwd, env: envWith(env), detached: true, stdio: ['pipe', out, out] });
        child.on('error', () => {
          // A program that is not installed: the pid below is already `undefined`, so the start says so.
        });
        child.stdin.on('error', () => {
          // A program that exits before reading its input.
        });
        child.stdin.end(stdin ?? '');
        child.unref();
        return child.pid === undefined ? { refused: `${file}: could not be started` } : { pid: child.pid };
      } finally {
        closeSync(out);
      }
    },
  };
}

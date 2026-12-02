// The design server probe (PRD omni-loop-38): starts the tool server a design system declares in
// the repository's `.mcp.json`, for real, and asks it `initialize` then `tools/list` over stdio, one
// JSON message a line, as an agent's session would. A server that does not answer within
// `PROBE_TIMEOUT_MS` is stopped, and the probe says so; it never waits on a hung server. Whatever
// the outcome, the server is stopped (its whole process group, where the platform has them) before
// the probe returns. The design doctor (`doctor.ts`) grades what it returns.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { messageOf } from '../narrow.ts';

/** How long the server gets to answer both questions. */
export const PROBE_TIMEOUT_MS = 10_000;

/** How long a stopped server gets to go before the probe returns anyway. */
const STOP_GRACE_MS = 2000;

/** The most stderr kept, from its end, for the reason a server exited. */
const STDERR_TAIL = 2000;

const PROTOCOL_VERSION = '2025-06-18';

/** The server `.mcp.json` declares under a name: none, a server with no command (a remote one), or how to start it. */
export type McpEntryRead =
  | { readonly kind: 'no-file' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'no-command' }
  | { readonly kind: 'entry'; readonly command: string; readonly args: readonly string[]; readonly env?: Readonly<Record<string, string>> };

/** What the server did: answered both questions, hung past the timeout, exited first, or could not be started or asked. */
export type ProbeResult =
  | { readonly kind: 'answered'; readonly tools: number }
  | { readonly kind: 'timeout'; readonly ms: number }
  | { readonly kind: 'exited'; readonly code: number | null; readonly stderr: string }
  | { readonly kind: 'failed'; readonly error: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `${VAR}` and `${VAR:-default}` filled from `env`, as `.mcp.json` reads them; an unset one reads as empty. */
function expand(text: string, env: Readonly<Record<string, string | undefined>>): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_whole, name: string, fallback: string | undefined) => {
    const value = env[name];
    return value !== undefined && value !== '' ? value : (fallback ?? '');
  });
}

/**
 * The server `name` in `<root>/.mcp.json`, its `${…}` filled from `env` (`CLAUDE_PROJECT_DIR` reads
 * as `root` unless set). Throws when the file does not read: the doctor's `attempt` grades that red.
 */
export function readMcpEntry(root: string, name: string, env: Readonly<Record<string, string | undefined>> = process.env): McpEntryRead {
  const file = join(root, '.mcp.json');
  if (!existsSync(file)) return { kind: 'no-file' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`.mcp.json does not read: ${messageOf(error).split('\n')[0] ?? ''}`, { cause: error });
  }
  const servers = isRecord(parsed) ? parsed.mcpServers : undefined;
  const server = isRecord(servers) ? servers[name] : undefined;
  if (!isRecord(server)) return { kind: 'missing' };
  if (typeof server.command !== 'string' || server.command === '') return { kind: 'no-command' };
  const vars = { CLAUDE_PROJECT_DIR: root, ...env };
  const args = Array.isArray(server.args) ? server.args.filter((arg): arg is string => typeof arg === 'string').map((arg) => expand(arg, vars)) : [];
  const entry = { kind: 'entry' as const, command: expand(server.command, vars), args };
  if (!isRecord(server.env)) return entry;
  const declared = Object.entries(server.env).flatMap(([key, value]) => (typeof value === 'string' ? [[key, expand(value, vars)] as const] : []));
  return { ...entry, env: Object.fromEntries(declared) };
}

export interface ProbeOptions {
  /** The folder the server starts in: the repository's root. */
  readonly cwd: string;
  readonly timeoutMs?: number;
  /** The environment the server inherits, under the entry's own env; the process's by default. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** A JSON-RPC reply's id and its result or error, or null for a line that is no reply. */
function replyOf(line: string): { id: unknown; result: unknown; error: unknown } | null {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(message) || !('id' in message) || (!('result' in message) && !('error' in message))) return null;
  return { id: message.id, result: message.result, error: message.error };
}

/** A JSON-RPC error's message, in one line. */
function errorText(error: unknown): string {
  return isRecord(error) && typeof error.message === 'string' ? error.message : JSON.stringify(error);
}

/** Starts the server `entry` names, asks it `initialize` and `tools/list`, and stops it. Never throws. */
export function probeServer(entry: { readonly command: string; readonly args: readonly string[]; readonly env?: Readonly<Record<string, string>> }, options: ProbeOptions): Promise<ProbeResult> {
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const group = process.platform !== 'win32';
  return new Promise((resolve) => {
    let settled = false;
    let stderr = '';
    const child = spawn(entry.command, [...entry.args], { cwd: options.cwd, env: { ...(options.env ?? process.env), ...entry.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: group });
    const exited = new Promise<void>((done) => child.once('close', () => { done(); }));
    const stop = (): void => {
      if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
      try {
        if (group) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    const finish = (result: ProbeResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      const grace = new Promise<void>((done) => setTimeout(done, STOP_GRACE_MS).unref());
      void Promise.race([exited, grace]).then(() => { resolve(result); });
    };
    const send = (message: unknown): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`, (error) => {
        if (error) finish({ kind: 'failed', error: messageOf(error) });
      });
    };
    const timer = setTimeout(() => { finish({ kind: 'timeout', ms: timeoutMs }); }, timeoutMs);

    child.on('error', (error) => { finish({ kind: 'failed', error: messageOf(error) }); });
    child.stdin.on('error', () => undefined);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL);
    });
    child.on('exit', (code) => { finish({ kind: 'exited', code, stderr: stderr.trim() }); });

    createInterface({ input: child.stdout }).on('line', (line) => {
      const reply = replyOf(line);
      if (reply === null) return;
      if (reply.error !== undefined) {
        finish({ kind: 'failed', error: `${reply.id === 1 ? 'initialize' : 'tools/list'}: ${errorText(reply.error)}` });
      } else if (reply.id === 1) {
        send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      } else if (reply.id === 2) {
        const tools = isRecord(reply.result) && Array.isArray(reply.result.tools) ? reply.result.tools.length : null;
        finish(tools === null ? { kind: 'failed', error: 'tools/list: the reply holds no tools list' } : { kind: 'answered', tools });
      }
    });

    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'omni-design-doctor', version: '1' } } });
  });
}

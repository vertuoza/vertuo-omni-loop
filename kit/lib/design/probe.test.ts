import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROBE_TIMEOUT_MS, probeServer, readMcpEntry } from './probe.ts';

const SERVER = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'design-server', 'server.ts');
const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'omni-design-probe-'));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** True while a process with that id runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('the design server probe (PRD omni-loop-38)', () => {
  it('waits 10 seconds by default', () => {
    expect(PROBE_TIMEOUT_MS).toBe(10_000);
  });

  it('a server that answers initialize and tools/list is answered, with its tools counted, and stopped after', async () => {
    const dir = folder();
    const pidFile = join(dir, 'pid');
    const result = await probeServer({ command: process.execPath, args: [SERVER, 'answer', pidFile] }, { cwd: dir, env: process.env });
    expect(result).toEqual({ kind: 'answered', tools: 2 });
    expect(alive(Number(readFileSync(pidFile, 'utf8')))).toBe(false);
  });

  it('AC-5: a server that never answers tools/list times out, and is stopped', async () => {
    const dir = folder();
    const pidFile = join(dir, 'pid');
    const result = await probeServer({ command: process.execPath, args: [SERVER, 'hang', pidFile] }, { cwd: dir, env: process.env, timeoutMs: 1500 });
    expect(result).toEqual({ kind: 'timeout', ms: 1500 });
    expect(alive(Number(readFileSync(pidFile, 'utf8')))).toBe(false);
  });

  it('a server that exits before it answers says so, with its error', async () => {
    const result = await probeServer({ command: process.execPath, args: [SERVER, 'exit'] }, { cwd: folder(), env: process.env });
    expect(result).toMatchObject({ kind: 'exited', code: 3 });
    expect(result.kind === 'exited' ? result.stderr : '').toContain('cannot find the design tokens');
  });

  it('a command that does not exist fails to start', async () => {
    const result = await probeServer({ command: 'acme-ui-mcp-not-installed', args: [] }, { cwd: folder(), env: process.env });
    expect(result.kind).toBe('failed');
  });

  it('passes the entry env to the server', async () => {
    const result = await probeServer({ command: process.execPath, args: [SERVER, 'hang'], env: { ACME_UI_MODE: 'answer' } }, { cwd: folder(), env: process.env, timeoutMs: 5000 });
    expect(result).toEqual({ kind: 'answered', tools: 2 });
  });
});

describe('reading the declared server from .mcp.json', () => {
  const write = (dir: string, value: unknown) => {
    writeFileSync(join(dir, '.mcp.json'), typeof value === 'string' ? value : JSON.stringify(value));
  };

  it('says when there is no .mcp.json', () => {
    expect(readMcpEntry(folder(), 'acme-ui', {})).toEqual({ kind: 'no-file' });
  });

  it('says when the server is not in it', () => {
    const dir = folder();
    write(dir, { mcpServers: { other: { command: 'other-mcp' } } });
    expect(readMcpEntry(dir, 'acme-ui', {})).toEqual({ kind: 'missing' });
  });

  it('says when the server has no command to start', () => {
    const dir = folder();
    write(dir, { mcpServers: { 'acme-ui': { type: 'http', url: 'https://mcp.acme.example' } } });
    expect(readMcpEntry(dir, 'acme-ui', {})).toEqual({ kind: 'no-command' });
  });

  it('reads its command, arguments and env, expanding ${VAR}, ${VAR:-default} and the project folder', () => {
    const dir = folder();
    write(dir, {
      mcpServers: {
        other: { command: 'other-mcp' },
        'acme-ui': { command: 'node', args: ['${CLAUDE_PROJECT_DIR}/node_modules/@acme/ui-cli/mcp.mjs', '--theme=${ACME_THEME:-light}'], env: { ACME_HOME: '${ACME_HOME}' } },
      },
    });
    expect(readMcpEntry(dir, 'acme-ui', { ACME_HOME: '/srv/acme' })).toEqual({
      kind: 'entry',
      command: 'node',
      args: [`${dir}/node_modules/@acme/ui-cli/mcp.mjs`, '--theme=light'],
      env: { ACME_HOME: '/srv/acme' },
    });
  });

  it('throws on a .mcp.json that does not read, for the doctor to grade it a crashed read', () => {
    const dir = folder();
    write(dir, '{ not json');
    expect(() => readMcpEntry(dir, 'acme-ui', {})).toThrow(/\.mcp\.json/);
  });
});

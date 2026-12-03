// The four local openers (PRD omni-loop-36, s5), each against a fake: no test starts T3, Warp, tmux or
// Claude. Each opens with its folder inside the target's worktree and refuses one outside it before it
// starts anything, sends the first message word for word, reads the transcript, and leaves its thread,
// tab or window open: nothing it runs after the start closes anything.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../../ids.ts';
import { firstMessage } from '../opener.ts';
import type { Opener, SubSessionHandle, SubSessionStart } from '../opener.ts';
import { headlessArgs, headlessOpener } from './headless.ts';
import type { Proc, ProcOptions, ProcResult } from './proc.ts';
import { realProc } from './proc.ts';
import { claudeLines, claudeTranscriptFile, sessionKit, shellWord } from './session.ts';
import { t3Lines, t3Opener } from './t3.ts';
import { tmuxArgs, tmuxOpener } from './tmux.ts';
import { warpConfig, warpConfigName, warpOpener } from './warp.ts';

const PLAN = '/work/plan';
const CHECKOUT = '/work/targets/widgets@omni-loop-36';
const SESSION = '0b6f9c1e-7a52-4d4e-9d61-2f5f3c1a8e10';
const PROJECTS = '/home/dev/.claude/projects';
const THREAD = 'mcp:fabd03d6-4537-4cfb-9d39-cc065784f406';

const prd = parseProductPrdId('omni-loop-36');
const slices = [parseSliceId('s3'), parseSliceId('s4')];

const start = (over: Partial<SubSessionStart> = {}): SubSessionStart => ({ prd, wave: 2, repo: 'acme/widgets', slices, cap: 2, folder: CHECKOUT, checkout: CHECKOUT, kit: '/opt/omni/omni.mjs', ...over });

type Call = { file: string; args: readonly string[]; options: ProcOptions & { log?: string } };

/** A fake of this machine's processes: it records every call and answers `answer`'s. */
function fakeProc(answer: (file: string, args: readonly string[]) => ProcResult = () => ({ code: 0, stdout: '', stderr: '' })) {
  const calls: Call[] = [];
  let exited = false;
  const proc: Proc = {
    run(file, args, options) {
      calls.push({ file, args, options });
      return Promise.resolve(answer(file, args));
    },
    start(file, args, options) {
      calls.push({ file, args, options });
      const { code, stderr } = answer(file, args);
      return code === 0 ? { pid: 4242, exited: () => exited } : { refused: stderr };
    },
  };
  return { proc, calls, exit: () => { exited = true; } };
}

/** A Claude transcript: the lead's first message, the agent's words and a tool call, then a message a person typed. */
const claudeTranscript = (message: string): string => [
  { type: 'summary', summary: 'ignored' },
  { type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: ignored' }, timestamp: '2026-11-30T10:00:00.000Z' },
  { type: 'user', message: { role: 'user', content: message }, timestamp: '2026-11-30T10:00:01.000Z' },
  { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Reading the board.' }] }, timestamp: '2026-11-30T10:00:05.000Z' },
  { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: {} }] }, timestamp: '2026-11-30T10:00:06.000Z' },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] }, timestamp: '2026-11-30T10:00:07.000Z' },
  { type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'hold s4, I take it' }] }, timestamp: '2026-11-30T10:03:00.000Z' },
].map((line) => JSON.stringify(line)).join('\n');

/** A Claude opener's fake transcript file system: the session's file once it is written. */
function claudeFiles(message: string) {
  const file = claudeTranscriptFile(PROJECTS, CHECKOUT, SESSION);
  let written = false;
  return {
    write: () => { written = true; },
    read: (path: string): string => {
      if (!written || path !== file) throw new Error(`ENOENT: ${path}`);
      return claudeTranscript(message);
    },
  };
}

const claudeDeps = (proc: Proc, read: (path: string) => string) => ({ proc, person: 'dev-login', projects: PROJECTS, newId: () => SESSION, now: () => 0, read });

type Built = { opener: Opener; calls: Call[]; written: () => void; startCalls: number; sentMessage: (calls: Call[]) => string; folderOf: (calls: Call[]) => string };

const lastArg = (call: Call | undefined): string => call?.args.at(-1) ?? '';

function tmuxBuilt(): Built {
  const { proc, calls } = fakeProc();
  const files = claudeFiles(firstMessage(start()));
  return {
    opener: tmuxOpener(claudeDeps(proc, files.read)), calls, written: files.write, startCalls: 1,
    sentMessage: (made) => lastArg(made[0]),
    folderOf: (made) => made[0]?.args[(made[0].args.indexOf('-c')) + 1] ?? '',
  };
}

function warpBuilt(): Built & { configs: Map<string, string> } {
  const { proc, calls } = fakeProc();
  const files = claudeFiles(firstMessage(start()));
  const configs = new Map<string, string>();
  return {
    opener: warpOpener({ ...claudeDeps(proc, files.read), launchConfigurations: '/home/dev/.warp/launch_configurations', write: (path, text) => configs.set(path, text), opener: 'open' }),
    calls, written: files.write, configs, startCalls: 1,
    sentMessage: () => [...configs.values()].join(''),
    folderOf: () => {
      const cwd = /cwd: (".*")/.exec([...configs.values()].join(''))?.[1];
      return cwd === undefined ? '' : String(JSON.parse(cwd));
    },
  };
}

function headlessBuilt(): Built {
  const { proc, calls } = fakeProc();
  const files = claudeFiles(firstMessage(start()));
  return {
    opener: headlessOpener({ ...claudeDeps(proc, files.read), logs: '/tmp/omni-logs' }), calls, written: files.write, startCalls: 1,
    sentMessage: (made) => made[0]?.options.stdin ?? '',
    folderOf: (made) => made[0]?.options.cwd ?? '',
  };
}

/** A fake `t3`: the project added, the thread started, and the thread shown with the lead's message, the agent's reply and a person's. */
function fakeT3(message: string, over: Partial<Record<string, ProcResult>> = {}) {
  const shown = {
    thread: { threadId: THREAD, status: 'running', updatedAt: '2026-11-30T10:03:00.000Z' },
    messages: [{ role: 'user', text: message }, { role: 'assistant', text: 'Reading the board.' }, { role: 'user', text: 'hold s4, I take it' }],
  };
  return fakeProc((_file, args) => over[String(args[0]) + ' ' + String(args[1])] ?? ({
    'project add': { code: 0, stdout: '', stderr: '' },
    'thread start': { code: 0, stdout: JSON.stringify({ threadId: THREAD, projectId: 'p-1', runId: 'run-1' }), stderr: '' },
    'thread show': { code: 0, stdout: JSON.stringify(shown), stderr: '' },
  } as Record<string, ProcResult>)[String(args[0]) + ' ' + String(args[1])] ?? { code: 1, stdout: '', stderr: 'unknown' });
}

function t3Built(): Built {
  const { proc, calls } = fakeT3(firstMessage(start()));
  const cli = (args: readonly string[], options: { cwd: string; stdin?: string | undefined }) => proc.run('t3', args, options);
  return {
    opener: t3Opener({ cli, instance: 'claude-b', model: 'claude-opus-5-5', claude: true, person: 'dev-login', now: () => 0 }), calls, written: () => undefined, startCalls: 2,
    sentMessage: (made) => made.find((call) => call.args[1] === 'start')?.options.stdin ?? '',
    folderOf: (made) => made.find((call) => call.args[1] === 'start')?.args[2] ?? '',
  };
}

const BUILDS: ReadonlyArray<[string, () => Built]> = [['t3', t3Built], ['warp', warpBuilt], ['tmux', tmuxBuilt], ['headless', headlessBuilt]];

const handleOf = (opened: SubSessionHandle | { refused: string }): SubSessionHandle => {
  if ('refused' in opened) throw new Error(opened.refused);
  return opened;
};

describe.each(BUILDS)('the %s opener', (kind, build) => {
  it('AC-10: opens with its folder inside the target\'s worktree', async () => {
    const built = build();
    const inside = `${CHECKOUT}/packages/app`;
    const handle = handleOf(await built.opener.open(start({ folder: inside })));
    expect(handle).toMatchObject({ opener: kind, folder: inside });
    expect(built.opener.kind).toBe(kind);
    expect(built.folderOf(built.calls)).toBe(inside);
  });

  it('AC-10: refuses a folder outside the target\'s checkout, the plan repository or a parent folder, and starts nothing', async () => {
    for (const folder of [PLAN, '/work/targets', `${CHECKOUT}-other`]) {
      const built = build();
      expect(await built.opener.open(start({ folder }))).toEqual({ refused: `acme/widgets: not opened: ${folder} is not inside acme/widgets's checkout` });
      expect(built.calls).toEqual([]);
    }
  });

  it('refuses a kit that is not an absolute path, and starts nothing', async () => {
    const built = build();
    expect(await built.opener.open(start({ kit: '.omni-loop/bin/omni.mjs' }))).toEqual({ refused: 'acme/widgets: not opened: the kit .omni-loop/bin/omni.mjs is not an absolute path' });
    expect(built.calls).toEqual([]);
  });

  it('sends the first message word for word', async () => {
    const built = build();
    handleOf(await built.opener.open(start()));
    const message = firstMessage(start());
    expect(message).toContain('the lead waits for my result; type here to take over');
    const sent = built.sentMessage(built.calls);
    expect(kind === 'warp' || kind === 'tmux' ? sent.includes(JSON.stringify(shellWord(message)).slice(1, -1)) || sent.includes(shellWord(message)) : sent === message).toBe(true);
  });

  it('reads the transcript: the lead\'s first message, the agent, then a person who typed, and checks what the lead sent', async () => {
    const built = build();
    const handle = handleOf(await built.opener.open(start()));
    built.written();
    const lines = await built.opener.transcript(handle);
    expect(lines[0]).toMatchObject({ from: { lead: true }, text: firstMessage(start()) });
    expect(lines.some((line) => 'agent' in line.from && line.text === 'Reading the board.')).toBe(true);
    expect(lines.at(-1)).toMatchObject({ from: { person: 'dev-login' }, text: 'hold s4, I take it' });
    expect(await built.opener.sent(handle, firstMessage(start()))).toBe(true);
    expect(await built.opener.sent(handle, 'hold s4, I take it')).toBe(false);
  });

  it('AC-4: leaves its thread, tab or window open when it ends: nothing it runs after the start closes anything', async () => {
    const built = build();
    const handle = handleOf(await built.opener.open(start()));
    built.written();
    await built.opener.transcript(handle);
    await built.opener.sent(handle, firstMessage(start()));
    const after = built.calls.slice(built.startCalls).map((call) => [call.file, ...call.args].join(' '));
    expect(after.every((call) => / show /.test(call))).toBe(true);
    expect(built.calls.map((call) => call.args.join(' ')).join('\n')).not.toMatch(/kill|remove|stop|interrupt|close/);
    expect('close' in built.opener).toBe(false);
  });
});

describe('the Claude openers', () => {
  it('start an interactive claude with its own session id and the kit as OMNI_KIT, a window keeping its shell', () => {
    const args = tmuxArgs(start(), SESSION, 'hello');
    expect(args.slice(0, 6)).toEqual(['new-window', '-d', '-n', 'widgets w2', '-c', CHECKOUT]);
    expect(args[6]).toBe(`env OMNI_KIT='/opt/omni/omni.mjs' claude --session-id ${SESSION} 'hello'; exec "\${SHELL:-/bin/sh}"`);
  });

  it('quote the first message as one shell word, its quotes and new lines kept', () => {
    const message = `${firstMessage(start())}\nit's "quoted" $HOME \`x\``;
    expect(execFileSync('sh', ['-c', `printf %s ${shellWord(message)}`], { encoding: 'utf8' })).toBe(message);
  });

  it('write one Warp launch configuration per session, opened by its warp:// link', async () => {
    const built = warpBuilt();
    handleOf(await built.opener.open(start()));
    const path = `/home/dev/.warp/launch_configurations/${warpConfigName(SESSION)}`;
    expect([...built.configs.keys()]).toEqual([path]);
    expect(built.configs.get(path)).toBe(warpConfig(start(), SESSION, firstMessage(start())));
    expect(built.calls.map((call) => [call.file, ...call.args])).toEqual([['open', `warp://launch/${warpConfigName(SESSION)}`]]);
    expect(warpConfig(start(), SESSION, 'hi')).toContain(`cwd: ${JSON.stringify(CHECKOUT)}`);
  });

  it('start a headless claude -p as the runner does, its message on stdin and its log outside the repository', async () => {
    const built = headlessBuilt();
    handleOf(await built.opener.open(start()));
    expect(built.calls[0]).toMatchObject({ file: 'claude', args: headlessArgs(SESSION), options: { cwd: CHECKOUT, env: { OMNI_KIT: '/opt/omni/omni.mjs' }, log: `/tmp/omni-logs/${SESSION}.log` } });
    expect(headlessArgs(SESSION)).toEqual(['--dangerously-skip-permissions', '-p', '--output-format', 'stream-json', '--verbose', '--session-id', SESSION]);
  });

  it('tell the lead that a headless session ended once its process exited, and never for one it did not start', async () => {
    const { proc, exit } = fakeProc();
    const opener = headlessOpener(claudeDeps(proc, () => ''));
    const handle = handleOf(await opener.open(start()));
    expect(await opener.ended?.(handle)).toBe(false);
    exit();
    expect(await opener.ended?.(handle)).toBe(true);
    expect(await opener.ended?.({ ...handle, id: 'another-session' })).toBe(false);
  });

  it('say why a start failed, naming the opener', async () => {
    const { proc } = fakeProc(() => ({ code: 1, stdout: '', stderr: 'no server running on /tmp/tmux-501/default\n' }));
    expect(await tmuxOpener(claudeDeps(proc, () => '')).open(start())).toEqual({ refused: 'acme/widgets: not opened in tmux: no server running on /tmp/tmux-501/default' });
    expect(await headlessOpener(claudeDeps(proc, () => '')).open(start())).toEqual({ refused: 'acme/widgets: not opened in headless: no server running on /tmp/tmux-501/default\n' });
    const warp = warpOpener({ ...claudeDeps(fakeProc().proc, () => ''), write: () => { throw new Error('EACCES'); } });
    expect(await warp.open(start())).toEqual({ refused: 'acme/widgets: not opened in warp: the launch configuration could not be written: EACCES' });
  });

  it('read a transcript not yet written as no line', async () => {
    const opener = tmuxOpener(claudeDeps(fakeProc().proc, (path) => { throw new Error(`ENOENT: ${path}`); }));
    const handle = handleOf(await opener.open(start()));
    expect(await opener.transcript(handle)).toEqual([]);
    expect(await opener.sent(handle, firstMessage(start()))).toBe(false);
  });

  it('date each line from the transcript, and name tool calls as the agent\'s', () => {
    const lines = claudeLines(claudeTranscript('go'), 'dev-login', () => 7);
    expect(lines.map((line) => [line.at, Object.keys(line.from)[0], line.text])).toEqual([
      [Date.parse('2026-11-30T10:00:01.000Z'), 'lead', 'go'],
      [Date.parse('2026-11-30T10:00:05.000Z'), 'agent', 'Reading the board.'],
      [Date.parse('2026-11-30T10:00:06.000Z'), 'agent', 'tool: Bash'],
      [Date.parse('2026-11-30T10:00:07.000Z'), 'agent', ''],
      [Date.parse('2026-11-30T10:03:00.000Z'), 'person', 'hold s4, I take it'],
    ]);
    expect(claudeLines('not json\n{"type":"user","message":{"content":"x"}}', 'p', () => 7)).toEqual([{ at: 7, from: { lead: true }, text: 'x' }]);
  });
});

describe('the T3 opener', () => {
  it('registers the worktree as a project, then starts the thread on the lead\'s instance and model without waiting', async () => {
    const built = t3Built();
    expect(handleOf(await built.opener.open(start()))).toEqual({ id: THREAD, opener: 't3', folder: CHECKOUT });
    expect(built.calls.map((call) => call.args)).toEqual([
      ['project', 'add', CHECKOUT],
      ['thread', 'start', CHECKOUT, '-', '--provider', 'claude-b', '--model', 'claude-opus-5-5', '--json'],
    ]);
  });

  it('takes a worktree already a project, and gives an instance that is not Claude the skill line as words', async () => {
    const { proc, calls } = fakeT3('', { 'project add': { code: 1, stdout: '', stderr: 'Project already exists' } });
    const opener = t3Opener({ cli: (args, options) => proc.run('t3', args, options), instance: 'codex-1', model: null, claude: false, person: 'dev-login' });
    handleOf(await opener.open(start()));
    const sent = calls.find((call) => call.args[1] === 'start');
    expect(sent?.args).not.toContain('--model');
    expect(sent?.options.stdin?.split('\n')[1]).toBe('Use the omni-ultra-wave skill with these arguments: omni-loop-36 --only acme/widgets --cap 2');
  });

  it('says why T3 refused the project or the thread', async () => {
    const refusing = (key: string) => {
      const { proc } = fakeT3('', { [key]: { code: 1, stdout: '', stderr: 'T3 not running\n' } });
      return t3Opener({ cli: (args, options) => proc.run('t3', args, options), instance: 'claude-b', model: null, claude: true, person: 'p' });
    };
    expect(await refusing('project add').open(start())).toEqual({ refused: 'acme/widgets: not opened in t3: T3 not running' });
    expect(await refusing('thread start').open(start())).toEqual({ refused: 'acme/widgets: not opened in t3: T3 not running' });
  });

  it('dates every line with the thread\'s last update, and reads a thread it cannot show as no line', () => {
    expect(t3Lines({ thread: { updatedAt: 'never' }, messages: [{ role: 'user', text: 'go' }] }, 'p', () => 9)).toEqual([{ at: 9, from: { lead: true }, text: 'go' }]);
    expect(t3Lines(null, 'p', () => 9)).toEqual([]);
  });
});

describe('sessionKit', () => {
  it('runs the target\'s own installed kit, else the lead\'s by its absolute path', () => {
    const own = `${CHECKOUT}/.omni-loop/bin/omni.mjs`;
    expect(sessionKit(CHECKOUT, '/opt/omni/omni.mjs', (path) => path === own)).toBe(own);
    expect(sessionKit(CHECKOUT, '/opt/omni/omni.mjs', () => false)).toBe('/opt/omni/omni.mjs');
  });
});

describe('realProc', () => {
  it('runs a command to its end, its input given, and says when a program cannot be started', async () => {
    const proc = realProc(process.env);
    expect(await proc.run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { cwd: tmpdir(), stdin: 'hi', env: { X: '1' } })).toEqual({ code: 0, stdout: 'hi', stderr: '' });
    expect((await proc.run('omni-no-such-program', [], { cwd: tmpdir() })).code).toBe(127);
  });

  it('starts a detached process, its output appended to its log', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'omni-proc-')), 'logs', 'run.log');
    const started = realProc(process.env).start(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { cwd: tmpdir(), stdin: 'hello', env: { X: '1' }, log });
    expect('pid' in started).toBe(true);
    for (let tries = 0; tries < 50 && !readFileSync(log, 'utf8').includes('hello'); tries += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    expect(readFileSync(log, 'utf8')).toBe('hello');
    expect(realProc(process.env).start('omni-no-such-program', [], { cwd: tmpdir(), log })).toEqual({ refused: 'omni-no-such-program: could not be started' });
  });

  it('says that a process it started exited, and not while it still runs', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'omni-proc-')), 'run.log');
    const proc = realProc(process.env);
    const running = proc.start(process.execPath, ['-e', 'setTimeout(() => undefined, 60_000)'], { cwd: tmpdir(), log });
    const quick = proc.start(process.execPath, ['-e', 'process.exit(1)'], { cwd: tmpdir(), log });
    if (!('pid' in running) || !('pid' in quick)) throw new Error('not started');
    try {
      for (let tries = 0; tries < 100 && !quick.exited(); tries += 1) await new Promise((resolve) => setTimeout(resolve, 50));
      expect(quick.exited()).toBe(true);
      expect(running.exited()).toBe(false);
    } finally {
      process.kill(running.pid);
    }
  });
});

// Bug #3443: a runner job ran the Omni plugin installed for the runner's user, not the skills of the
// commit it checked out. On the box the plugin is installed from the runner's own kit checkout, which
// moves only when the runner restarts, while each job's worktree is cut from a fresh default branch:
// a job of the kit's own repository ran its new `omni` with old skill text (a `/omni:review` round 3
// that the installed review skill did not know). A checkout that carries the Omni plugin
// (`kit/plugin`) runs its own, for that session only, through `--plugin-dir`; any other repository
// keeps the installed plugin. Nothing here runs Claude.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentAccount } from './agent.ts';
import { claudeAgent } from './claude.ts';

const ACCOUNT: AgentAccount = { id: 'claude', model: null, secret: null };
const agent = claudeAgent({ projects: join(tmpdir(), 'omni-claude-no-projects') });

/** A job's worktree; with `plugin`, it carries a plugin of that name and version at `kit/plugin`, as the kit's own repository does. */
function checkout(plugin?: { name: string; version: string }): string {
  const dir = mkdtempSync(join(tmpdir(), 'omni-claude-plugin-'));
  if (plugin === undefined) return dir;
  mkdirSync(join(dir, 'kit', 'plugin', '.claude-plugin'), { recursive: true });
  writeFileSync(join(dir, 'kit', 'plugin', '.claude-plugin', 'plugin.json'), `${JSON.stringify(plugin)}\n`);
  return dir;
}

describe("a job's skills come from the commit it checked out (bug #3443)", () => {
  it('runs a checkout that carries the omni plugin with that plugin, not the one installed for the user', () => {
    const cwd = checkout({ name: 'omni', version: '0.0.752' });
    const { args } = agent.command({ line: '/omni:review omni-loop-32', cwd }, ACCOUNT);
    expect(args.slice(-2)).toEqual(['--plugin-dir', join(cwd, 'kit', 'plugin')]);
  });

  it('resumes such a job on the same plugin', () => {
    const cwd = checkout({ name: 'omni', version: '0.0.752' });
    const { args } = agent.resume({ line: '/omni:review omni-loop-32', cwd }, ACCOUNT, 'sess-1', 'Go on.');
    expect(args).toContain('--plugin-dir');
    expect(args[args.indexOf('--plugin-dir') + 1]).toBe(join(cwd, 'kit', 'plugin'));
  });

  it('keeps the installed plugin for a repository without the kit, or whose kit/plugin is another plugin', () => {
    expect(agent.command({ line: '/omni:yolo 7', cwd: checkout() }, ACCOUNT).args).not.toContain('--plugin-dir');
    expect(agent.command({ line: '/omni:yolo 7', cwd: checkout({ name: 'widgets', version: '1.0.0' }) }, ACCOUNT).args).not.toContain('--plugin-dir');
    expect(agent.resume({ line: '/omni:yolo 7', cwd: checkout() }, ACCOUNT, 'sess-1', 'Go on.').args).not.toContain('--plugin-dir');
  });
});

describe("a job runs the plugin of the omni its repository pins (bug #3620)", () => {
  it('runs and resumes with the plugin folder the runner gave it', () => {
    const job = { line: '/omni:bug-fix 12', cwd: checkout(), plugin: '/cache/v0.0.790/kit/plugin' };
    expect(agent.command(job, ACCOUNT).args.slice(-2)).toEqual(['--plugin-dir', '/cache/v0.0.790/kit/plugin']);
    const { args } = agent.resume(job, ACCOUNT, 'sess-1', 'Go on.');
    expect(args[args.indexOf('--plugin-dir') + 1]).toBe('/cache/v0.0.790/kit/plugin');
  });

  it("keeps the kit's own checkout on the plugin it carries", () => {
    const cwd = checkout({ name: 'omni', version: '0.0.752' });
    const { args } = agent.command({ line: '/omni:review omni-loop-32', cwd, plugin: '/cache/v0.0.750/kit/plugin' }, ACCOUNT);
    expect(args.filter((arg) => arg === '--plugin-dir')).toHaveLength(1);
    expect(args.slice(-2)).toEqual(['--plugin-dir', join(cwd, 'kit', 'plugin')]);
  });
});

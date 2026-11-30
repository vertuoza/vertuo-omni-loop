// The Warp opener (PRD omni-loop-36, s5): an interactive `claude` in a new Warp tab, its folder the
// target's worktree, opened through a launch configuration. The opener writes one configuration per
// sub-session in Warp's own folder (`~/.warp/launch_configurations`, never a repository), then asks
// the system to open `warp://launch/<file>`. The configuration is left in place, and the tab stays
// open when the session ends: the lead closes nothing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Opener, SubSessionStart } from '../opener.ts';
import { claudeOpener } from './claude.ts';
import type { ClaudeOpenerDeps } from './claude.ts';
import { firstLine, interactiveClaude } from './session.ts';

/** What the Warp opener is built with, besides a Claude opener's. */
export type WarpDeps = ClaudeOpenerDeps & {
  /** Warp's launch configurations folder (`~/.warp/launch_configurations`). */
  launchConfigurations?: string | undefined;
  /** Writes a launch configuration. */
  write?: ((path: string, text: string) => void) | undefined;
  /** The program that opens a URL: `open` on macOS, `xdg-open` elsewhere. */
  opener?: string | undefined;
};

/** Where Warp reads its launch configurations under `home`. */
export const warpLaunchConfigurations = (home: string = homedir()): string => join(home, '.warp', 'launch_configurations');

/** The file name of the launch configuration of the session `sessionId`. */
export const warpConfigName = (sessionId: string): string => `omni-sub-session-${sessionId}.yaml`;

/** The launch configuration that opens the session `sessionId` of `start` in one tab: YAML, each value a JSON string. */
export function warpConfig(start: SubSessionStart, sessionId: string, message: string): string {
  const title = `${start.repo} · wave ${String(start.wave)}`;
  return [
    '---',
    `name: ${JSON.stringify(`omni ${title}`)}`,
    'windows:',
    '  - tabs:',
    `      - title: ${JSON.stringify(title)}`,
    '        layout:',
    `          cwd: ${JSON.stringify(start.folder)}`,
    '          commands:',
    `            - exec: ${JSON.stringify(interactiveClaude(start, sessionId, message))}`,
    '',
  ].join('\n');
}

const writeFile = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};

/** The Warp opener. */
export function warpOpener(deps: WarpDeps): Opener {
  const folder = deps.launchConfigurations ?? warpLaunchConfigurations();
  const write = deps.write ?? writeFile;
  const open = deps.opener ?? (process.platform === 'darwin' ? 'open' : 'xdg-open');
  return claudeOpener('warp', async (start, id, message) => {
    const name = warpConfigName(id);
    try {
      write(join(folder, name), warpConfig(start, id, message));
    } catch (error) {
      return `the launch configuration could not be written: ${error instanceof Error ? error.message : String(error)}`;
    }
    const ran = await deps.proc.run(open, [`warp://launch/${name}`], { cwd: start.folder });
    return ran.code === 0 ? null : firstLine(ran.stderr, ran.stdout);
  }, deps);
}

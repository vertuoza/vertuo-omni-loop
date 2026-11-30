// The tmux opener (PRD omni-loop-36, s5): an interactive `claude` in a new window of the lead's tmux
// server, its folder the target's worktree, started without taking the person away from the window
// they are in (`-d`). When the session ends the window keeps a shell, so nothing a person may be
// reading closes.
import type { Opener, SubSessionStart } from '../opener.ts';
import { claudeOpener } from './claude.ts';
import type { ClaudeOpenerDeps } from './claude.ts';
import { firstLine, interactiveClaude } from './session.ts';

/** The window's name: the repository and the wave, as a person reads them in tmux's status line. */
export const tmuxWindowName = (start: SubSessionStart): string => `${start.repo.split('/').at(-1) ?? start.repo} w${String(start.wave)}`;

/** The `tmux` arguments that open the session `sessionId` of `start`. */
export function tmuxArgs(start: SubSessionStart, sessionId: string, message: string): string[] {
  const keep = 'exec "${SHELL:-/bin/sh}"';
  return ['new-window', '-d', '-n', tmuxWindowName(start), '-c', start.folder, `${interactiveClaude(start, sessionId, message)}; ${keep}`];
}

/** The tmux opener. */
export function tmuxOpener(deps: ClaudeOpenerDeps): Opener {
  return claudeOpener('tmux', async (start, id, message) => {
    const ran = await deps.proc.run('tmux', tmuxArgs(start, id, message), { cwd: start.folder });
    return ran.code === 0 ? null : firstLine(ran.stderr, ran.stdout);
  }, deps);
}
